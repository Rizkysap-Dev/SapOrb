import {
  changePin,
  createLock,
  type LockConfig,
  type LockDelay,
  type PinResult,
  resetFailures,
  shouldLock,
  verifyPin,
} from "@saporb/core";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { deviceCrypto } from "../data/crypto";
import {
  authenticateBiometrics,
  availableBiometrics,
  type BiometricKind,
  clearLock,
  saveLock,
} from "../data/lock";

interface LockState {
  config: LockConfig | null;
  locked: boolean;
  covered: boolean;
  biometrics: BiometricKind | null;
  enable(pin: string): Promise<void>;
  updatePin(pin: string): Promise<void>;
  disable(): Promise<void>;
  check(pin: string): Promise<PinResult>;
  unlockWithBiometrics(prompt: string, cancel: string): Promise<boolean>;
  setBiometrics(enabled: boolean, prompt: string, cancel: string): Promise<boolean>;
  setDelay(delay: LockDelay): Promise<void>;
  lockNow(): void;
  /** Keeps the app unlocked while a system picker or share sheet is open. */
  withoutLocking<T>(task: () => Promise<T>): Promise<T>;
}

const SYSTEM_UI_GRACE = 2 * 60_000;

const LockContext = createContext<LockState | null>(null);

export function LockProvider({ initial, children }: { initial: LockConfig | null; children: ReactNode }) {
  const [config, setConfig] = useState(initial);
  const [locked, setLocked] = useState(initial !== null);
  const [covered, setCovered] = useState(false);
  const [biometrics, setBiometricKind] = useState<BiometricKind | null>(null);

  const current = useRef(initial);
  const backgroundedAt = useRef<number | null>(null);
  const suspended = useRef(0);
  const inSystemUi = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const refresh = () => void availableBiometrics().then(setBiometricKind);
    refresh();
    const subscription = AppState.addEventListener("change", (state) => {
      const value = current.current;
      if (state === "active") {
        refresh();
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        if (value && since !== null) {
          const now = Date.now();
          const allowed = inSystemUi.current && now - since >= 0 && now - since < SYSTEM_UI_GRACE;
          if (!allowed && shouldLock(value, since, now)) setLocked(true);
        }
        inSystemUi.current = false;
        setCovered(false);
        return;
      }
      if (!value) return;
      if (suspended.current > 0) {
        if (state === "background") {
          backgroundedAt.current ??= Date.now();
          inSystemUi.current = true;
        }
        return;
      }
      setCovered(true);
      if (state === "background") {
        backgroundedAt.current ??= Date.now();
        if (value.delay === 0) setLocked(true);
      }
    });
    return () => subscription.remove();
  }, []);

  const store = useCallback(async (next: LockConfig | null) => {
    if (next) await saveLock(next);
    else await clearLock();
    current.current = next;
    setConfig(next);
  }, []);

  /** Runs lock changes one at a time so attempt counts cannot be skipped. */
  const serial = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task);
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  const withoutLocking = useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
    suspended.current++;
    try {
      return await task();
    } finally {
      suspended.current--;
    }
  }, []);

  const value = useMemo<LockState>(() => {
    const required = () => {
      if (!current.current) throw new Error("App lock is off");
      return current.current;
    };
    return {
      config,
      locked,
      covered,
      biometrics,
      enable: (pin) =>
        serial(async () => {
          await store(await createLock(deviceCrypto, pin, { biometrics: biometrics !== null }));
          setLocked(false);
        }),
      updatePin: (pin) => serial(async () => store(await changePin(deviceCrypto, required(), pin))),
      disable: () =>
        serial(async () => {
          await store(null);
          setLocked(false);
        }),
      check: (pin) =>
        serial(async () => {
          const result = await verifyPin(deviceCrypto, required(), pin, Date.now());
          await store(result.config);
          if (result.ok) setLocked(false);
          return result;
        }),
      unlockWithBiometrics: async (prompt, cancel) => {
        if (!current.current?.biometrics) return false;
        const ok = await withoutLocking(() => authenticateBiometrics(prompt, cancel));
        if (!ok) return false;
        await serial(async () => {
          if (current.current && current.current.failures > 0) await store(resetFailures(current.current));
        });
        setLocked(false);
        return true;
      },
      setBiometrics: async (enabled, prompt, cancel) => {
        if (enabled && !(await withoutLocking(() => authenticateBiometrics(prompt, cancel)))) return false;
        await serial(() => store({ ...required(), biometrics: enabled }));
        return true;
      },
      setDelay: (delay) => serial(() => store({ ...required(), delay })),
      lockNow: () => {
        if (current.current) setLocked(true);
      },
      withoutLocking,
    };
  }, [config, locked, covered, biometrics, serial, store, withoutLocking]);

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useLock(): LockState {
  const value = useContext(LockContext);
  if (!value) throw new Error("useLock must be used inside LockProvider");
  return value;
}
