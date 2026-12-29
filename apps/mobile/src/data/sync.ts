import * as SecureStore from "expo-secure-store";

export interface SyncConnection {
  url: string;
  deviceId: string;
  token: string;
  /** Hex-encoded end-to-end encryption key. */
  key: string | null;
}

const KEY = "saporb.sync-connection";

export async function loadSyncConnection(): Promise<SyncConnection | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SyncConnection;
  } catch {
    return null;
  }
}

export async function saveSyncConnection(connection: SyncConnection): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(connection), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearSyncConnection(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
