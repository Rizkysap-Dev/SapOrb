import type { Language, Profile } from "@saporb/contracts";
import {
  type ActionInput,
  type ActionOutput,
  type ActionRunner,
  type AnyAction,
  getDeviceSetting,
  getProfile,
  type LockConfig,
  migrateLegacyFinance,
  migrateLegacyGrowth,
  setDeviceSetting,
  updateProfile,
} from "@saporb/core";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getActions } from "../data/database";
import { clearExports } from "../data/files";
import { clearLock, loadLock } from "../data/lock";
import {
  type AiCredentials,
  clearAiCredentials,
  loadAiCredentials,
  saveAiCredentials,
} from "../data/secrets";
import { setLanguage } from "../i18n";
import { deviceDefaults } from "../lib/device";

interface AppState {
  status: "loading" | "ready" | "error";
  error: string | null;
  profile: Profile | null;
  ai: AiCredentials | null;
  initialLock: LockConfig | null;
  /** Changes whenever all data is replaced, so screens drop stale state. */
  generation: number;
  replaceProfile(profile: Profile): Promise<void>;
  /** Reloads the profile and screens after data changed outside the app. */
  refresh(): Promise<void>;
  revision: number;
  privacy: boolean;
  togglePrivacy(): Promise<void>;
  run<A extends AnyAction>(action: A, input: ActionInput<A>): Promise<ActionOutput<A>>;
  updateProfile(changes: ActionInput<typeof updateProfile>): Promise<void>;
  setProfile(profile: Profile): void;
  setAi(credentials: AiCredentials | null): Promise<void>;
  retry(): void;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({
  fallbackLanguage,
  children,
}: {
  fallbackLanguage: Language;
  children: ReactNode;
}) {
  const [runner, setRunner] = useState<ActionRunner | null>(null);
  const [status, setStatus] = useState<AppState["status"]>("loading");
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ai, setAiState] = useState<AiCredentials | null>(null);
  const [revision, setRevision] = useState(0);
  const [privacy, setPrivacy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [initialLock, setInitialLock] = useState<LockConfig | null>(null);
  const [generation, setGeneration] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt triggers a retry.
  useEffect(() => {
    let active = true;
    setStatus("loading");
    (async () => {
      try {
        const actions = await getActions();
        clearExports();
        const [loaded, credentials, privacyValue] = await Promise.all([
          actions.execute(getProfile, {}),
          loadAiCredentials(),
          actions.execute(getDeviceSetting, { key: "privacy_mode" }),
        ]);
        // The iOS keychain can outlive an uninstalled app.
        if (!loaded) await clearLock();
        const lock = loaded ? await loadLock() : null;
        const { timeZone } = deviceDefaults();
        const current =
          loaded && loaded.timeZone !== timeZone
            ? await actions.execute(updateProfile, { timeZone })
            : loaded;
        if (current) {
          await actions.execute(migrateLegacyFinance, {}).catch(console.error);
          await actions.execute(migrateLegacyGrowth, {}).catch(console.error);
        }
        if (!active) return;
        setLanguage(current?.language ?? fallbackLanguage);
        setRunner(actions);
        setProfile(current);
        setAiState(credentials);
        setInitialLock(lock);
        setPrivacy(privacyValue === "1");
        setStatus("ready");
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus("error");
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt, fallbackLanguage]);

  const run = useCallback(
    async <A extends AnyAction>(action: A, input: ActionInput<A>): Promise<ActionOutput<A>> => {
      if (!runner) throw new Error("Database is not ready");
      const result = await runner.execute(action, input);
      if (action.access === "write") setRevision((value) => value + 1);
      return result;
    },
    [runner],
  );

  const value = useMemo<AppState>(
    () => ({
      status,
      error,
      profile,
      ai,
      revision,
      privacy,
      togglePrivacy: async () => {
        if (!runner) return;
        const next = !privacy;
        setPrivacy(next);
        try {
          await runner.execute(setDeviceSetting, { key: "privacy_mode", value: next ? "1" : "0" });
        } catch (cause) {
          setPrivacy(!next);
          throw cause;
        }
      },
      run,
      setProfile,
      initialLock,
      generation,
      replaceProfile: async (next) => {
        const { timeZone } = deviceDefaults();
        const current = next.timeZone === timeZone ? next : await run(updateProfile, { timeZone });
        await run(migrateLegacyFinance, {}).catch(console.error);
        await run(migrateLegacyGrowth, {}).catch(console.error);
        setLanguage(current.language);
        setProfile(current);
        setGeneration((value) => value + 1);
      },
      refresh: async () => {
        if (!runner) return;
        const next = await runner.execute(getProfile, {});
        if (next) {
          setLanguage(next.language);
          setProfile(next);
        }
        setRevision((value) => value + 1);
      },
      updateProfile: async (changes) => {
        const next = await run(updateProfile, changes);
        setLanguage(next.language);
        setProfile(next);
      },
      setAi: async (credentials) => {
        if (credentials) await saveAiCredentials(credentials);
        else await clearAiCredentials();
        setAiState(credentials);
      },
      retry: () => setAttempt((value) => value + 1),
    }),
    [status, error, profile, ai, revision, privacy, runner, run, initialLock, generation],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

export function useProfile(): Profile {
  const { profile } = useApp();
  if (!profile) throw new Error("Profile is not available");
  return profile;
}

/** Loads data from a read action and reloads it after every write. */
export function useQuery<A extends AnyAction>(action: A, input: ActionInput<A>) {
  const { run, revision } = useApp();
  const [data, setData] = useState<ActionOutput<A> | null>(null);
  const key = JSON.stringify(input);

  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands in for input and revision triggers reloads.
  useEffect(() => {
    let active = true;
    run(action, JSON.parse(key)).then(
      (result) => active && setData(result),
      (cause) => console.error(cause),
    );
    return () => {
      active = false;
    };
  }, [run, action, key, revision]);

  return data;
}
