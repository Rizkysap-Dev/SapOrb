import { z } from "zod";
import { bytesToHex, type CryptoProvider, equalBytes, hexToBytes, utf8ToBytes } from "./crypto";

export const PIN_LENGTH = 6;
export const PIN_ITERATIONS = 100_000;
export const LOCK_DELAYS = [0, 15, 30, 60, 300] as const;
export type LockDelay = (typeof LOCK_DELAYS)[number];

const FREE_ATTEMPTS = 5;
const BASE_COOLDOWN = 30_000;
const MAX_COOLDOWN = 60 * 60_000;

const hex = (bytes: number) => z.string().regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`));

export const lockConfigSchema = z.object({
  version: z.literal(1),
  salt: hex(16),
  hash: hex(32),
  iterations: z.number().int().min(1).max(2_000_000),
  biometrics: z.boolean(),
  delay: z.union(LOCK_DELAYS.map((value) => z.literal(value))),
  failures: z.number().int().nonnegative(),
  lockedUntil: z.number().int().nonnegative(),
});
export type LockConfig = z.infer<typeof lockConfigSchema>;

export const isValidPin = (pin: string) => /^[0-9]{6}$/.test(pin);

async function hashPin(crypto: CryptoProvider, pin: string, iterations: number) {
  if (!isValidPin(pin)) throw new Error("PIN must be six digits");
  const salt = crypto.randomBytes(16);
  const hash = await crypto.pbkdf2(utf8ToBytes(pin), salt, iterations);
  return { salt: bytesToHex(salt), hash: bytesToHex(hash), iterations };
}

export async function createLock(
  crypto: CryptoProvider,
  pin: string,
  options: { biometrics?: boolean; delay?: LockDelay; iterations?: number } = {},
): Promise<LockConfig> {
  return {
    version: 1,
    ...(await hashPin(crypto, pin, options.iterations ?? PIN_ITERATIONS)),
    biometrics: options.biometrics ?? false,
    delay: options.delay ?? 30,
    failures: 0,
    lockedUntil: 0,
  };
}

export async function changePin(
  crypto: CryptoProvider,
  config: LockConfig,
  pin: string,
): Promise<LockConfig> {
  return { ...config, ...(await hashPin(crypto, pin, config.iterations)), failures: 0, lockedUntil: 0 };
}

/** Cooldown after a number of consecutive failures. Doubles with each failure past the free attempts. */
export function cooldownFor(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(MAX_COOLDOWN, BASE_COOLDOWN * 2 ** Math.min(failures - FREE_ATTEMPTS, 10));
}

export function remainingCooldown(config: LockConfig, now: number): number {
  // A clock moved backwards must not extend the wait beyond the longest cooldown.
  return Math.max(0, Math.min(MAX_COOLDOWN, config.lockedUntil - now));
}

export type PinResult =
  | { ok: true; config: LockConfig }
  | { ok: false; config: LockConfig; cooldown: number; attemptsLeft: number };

export async function verifyPin(
  crypto: CryptoProvider,
  config: LockConfig,
  pin: string,
  now: number,
): Promise<PinResult> {
  const waiting = remainingCooldown(config, now);
  if (waiting > 0) {
    return {
      ok: false,
      config: { ...config, lockedUntil: now + waiting },
      cooldown: waiting,
      attemptsLeft: 0,
    };
  }

  const matches =
    isValidPin(pin) &&
    equalBytes(
      await crypto.pbkdf2(utf8ToBytes(pin), hexToBytes(config.salt), config.iterations),
      hexToBytes(config.hash),
    );
  if (matches) return { ok: true, config: resetFailures(config) };

  const failures = config.failures + 1;
  const cooldown = cooldownFor(failures);
  return {
    ok: false,
    config: { ...config, failures, lockedUntil: cooldown > 0 ? now + cooldown : 0 },
    cooldown,
    attemptsLeft: Math.max(0, FREE_ATTEMPTS - failures),
  };
}

export const resetFailures = (config: LockConfig): LockConfig => ({ ...config, failures: 0, lockedUntil: 0 });

export function shouldLock(config: LockConfig, backgroundedAt: number, now: number): boolean {
  const elapsed = now - backgroundedAt;
  return elapsed < 0 || elapsed >= config.delay * 1000;
}
