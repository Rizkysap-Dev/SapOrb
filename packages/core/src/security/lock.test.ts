import { describe, expect, test } from "bun:test";
import { createCryptoProvider } from "./crypto";
import { changePin, cooldownFor, createLock, lockConfigSchema, shouldLock, verifyPin } from "./lock";

const crypto = createCryptoProvider((length) => globalThis.crypto.getRandomValues(new Uint8Array(length)));
const lock = () => createLock(crypto, "123456", { iterations: 10 });

describe("app lock", () => {
  test("stores a salted hash instead of the PIN", async () => {
    const config = await lock();
    expect(JSON.stringify(config)).not.toContain("123456");
    expect(lockConfigSchema.parse(config)).toEqual(config);
    expect((await lock()).hash).not.toBe(config.hash);
    await expect(createLock(crypto, "12a456")).rejects.toThrow();
  });

  test("verifies and changes the PIN", async () => {
    const config = await lock();
    expect((await verifyPin(crypto, config, "123456", 0)).ok).toBe(true);
    const changed = await changePin(crypto, config, "654321");
    expect((await verifyPin(crypto, changed, "123456", 0)).ok).toBe(false);
    expect((await verifyPin(crypto, changed, "654321", 0)).ok).toBe(true);
  });

  test("limits repeated failures", async () => {
    let config = await lock();
    for (let i = 0; i < 5; i++) config = (await verifyPin(crypto, config, "000000", 1_000)).config;
    expect(config.lockedUntil).toBe(31_000);

    const blocked = await verifyPin(crypto, config, "123456", 2_000);
    expect(blocked).toMatchObject({ ok: false, cooldown: 29_000 });

    const again = await verifyPin(crypto, config, "000000", 31_000);
    expect(again).toMatchObject({ ok: false, cooldown: 60_000 });

    const success = await verifyPin(crypto, again.config, "123456", 91_000);
    expect(success).toMatchObject({ ok: true, config: { failures: 0, lockedUntil: 0 } });
    expect(cooldownFor(100)).toBe(3_600_000);
  });

  test("applies the lock delay", async () => {
    const config = await lock();
    expect(shouldLock(config, 0, 29_999)).toBe(false);
    expect(shouldLock(config, 0, 30_000)).toBe(true);
    expect(shouldLock(config, 10_000, 0)).toBe(true);
    expect(shouldLock({ ...config, delay: 0 }, 5, 5)).toBe(true);
  });
});
