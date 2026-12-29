import type { EncryptionInfo, Pairing, ServerStatus } from "@saporb/contracts";
import {
  bytesToHex,
  createEncryption,
  encryptedCodec,
  getProfile,
  hexToBytes,
  pairDevice,
  plainCodec,
  readSyncState,
  SyncApi,
  SyncClient,
  SyncError,
  unlockEncryption,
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
import { AppState, Platform } from "react-native";
import { deviceCrypto } from "../data/crypto";
import { getConnection, runtime } from "../data/database";
import {
  clearSyncConnection,
  loadSyncConnection,
  type SyncConnection,
  saveSyncConnection,
} from "../data/sync";
import { useApp } from "./AppProvider";

const INTERVAL = 60_000;
const DEBOUNCE = 2_000;

interface Session {
  connection: SyncConnection;
  api: SyncApi;
  client: SyncClient;
}

export interface PendingPairing {
  connection: SyncConnection;
  api: SyncApi;
  status: ServerStatus;
}

interface SyncContextValue {
  connection: SyncConnection | null;
  api: SyncApi | null;
  syncing: boolean;
  lastSyncAt: number | null;
  error: SyncError["code"] | null;
  pendingApprovals: number;
  setPendingApprovals(count: number): void;
  syncNow(): Promise<void>;
  pair(pairing: Pairing): Promise<PendingPairing>;
  cancelPairing(pending: PendingPairing): Promise<void>;
  connect(
    pending: PendingPairing,
    options: { mode: "upload" | "download"; passphrase?: string },
  ): Promise<void>;
  disconnect(): Promise<void>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

async function openSession(connection: SyncConnection): Promise<Session> {
  const { db } = await getConnection();
  const api = new SyncApi(connection.url, connection.token);
  const codec = connection.key ? encryptedCodec(deviceCrypto, hexToBytes(connection.key)) : plainCodec;
  return { connection, api, client: new SyncClient(db, api, codec, runtime) };
}

const codeOf = (error: unknown): SyncError["code"] => (error instanceof SyncError ? error.code : "server");

export function SyncProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  const appRef = useRef(app);
  appRef.current = app;
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [error, setError] = useState<SyncError["code"] | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  const activate = useCallback((next: Session | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const connection = await loadSyncConnection();
      if (!connection) return;
      const { db } = await getConnection();
      const state = await db.read(readSyncState);
      if (!state) {
        await clearSyncConnection();
        return;
      }
      const next = await openSession(connection);
      if (!active) return;
      setLastSyncAt(state.lastSyncAt);
      activate(next);
    })().catch((cause) => console.error(cause));
    return () => {
      active = false;
    };
  }, [activate]);

  const syncNow = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    setSyncing(true);
    try {
      const status = await current.api.status();
      if ((status.encryption !== null) !== (current.connection.key !== null)) {
        throw new SyncError("incompatible", "The server's encryption setting changed");
      }
      const result = await current.client.sync();
      if (sessionRef.current !== current) return;
      setPendingApprovals(status.pendingApprovals);
      setLastSyncAt(Date.now());
      setError(null);
      if (result.replaced) {
        const profile = await appRef.current.run(getProfile, {});
        if (profile) await appRef.current.replaceProfile(profile);
      } else if (result.pulled > 0) {
        await appRef.current.refresh();
      }
    } catch (cause) {
      if (sessionRef.current === current) setError(codeOf(cause));
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    void syncNow();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void syncNow();
    }, INTERVAL);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncNow();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [session, syncNow]);

  const revision = app.revision;
  useEffect(() => {
    if (!session || revision === 0) return;
    const timer = setTimeout(() => void syncNow(), DEBOUNCE);
    return () => clearTimeout(timer);
  }, [session, revision, syncNow]);

  const value = useMemo<SyncContextValue>(
    () => ({
      connection: session?.connection ?? null,
      api: session?.api ?? null,
      syncing,
      lastSyncAt,
      error,
      pendingApprovals,
      setPendingApprovals,
      syncNow,
      pair: async (pairing) => {
        const name = Platform.OS === "ios" ? "iPhone" : "Android";
        const { deviceId, token } = await pairDevice(pairing, name);
        const connection: SyncConnection = { url: pairing.url, deviceId, token, key: null };
        const api = new SyncApi(pairing.url, token);
        return { connection, api, status: await api.status() };
      },
      cancelPairing: async (pending) => {
        await pending.api.revokeDevice(pending.connection.deviceId).catch(() => undefined);
      },
      connect: async (pending, { mode, passphrase }) => {
        let key: Uint8Array | null = null;
        let encryption: EncryptionInfo | null = null;
        if (mode === "upload" && passphrase) {
          ({ info: encryption, key } = await createEncryption(deviceCrypto, passphrase));
        } else if (mode === "download" && pending.status.encryption) {
          key = await unlockEncryption(deviceCrypto, pending.status.encryption, passphrase ?? "");
        }
        const connection = { ...pending.connection, key: key ? bytesToHex(key) : null };
        const next = await openSession(connection);
        if (mode === "upload") await next.client.upload(encryption);
        else await next.client.download();
        await saveSyncConnection(connection);
        setLastSyncAt(Date.now());
        setError(null);
        setPendingApprovals(mode === "download" ? pending.status.pendingApprovals : 0);
        const current = appRef.current;
        const profile = await current.run(getProfile, {});
        if (profile && mode === "download") await current.replaceProfile(profile);
        if (profile && profile.storageMode !== "sync") await current.updateProfile({ storageMode: "sync" });
        activate(next);
      },
      disconnect: async () => {
        const current = sessionRef.current;
        if (!current) return;
        activate(null);
        await current.api.revokeDevice(current.connection.deviceId).catch(() => undefined);
        await current.client.disconnect();
        await clearSyncConnection();
        setLastSyncAt(null);
        setError(null);
        setPendingApprovals(0);
        if (appRef.current.profile?.storageMode === "sync") {
          await appRef.current.updateProfile({ storageMode: "local" });
        }
      },
    }),
    [session, syncing, lastSyncAt, error, pendingApprovals, syncNow, activate],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error("useSync must be used inside SyncProvider");
  return value;
}
