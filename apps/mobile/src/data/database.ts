import { type ActionRunner, createActionRunner, Database, type SqlDriver, type SqlValue } from "@saporb/core";
import { getRandomBytes, randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";

const KEY_NAME = "saporb.database-key";

async function databaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_NAME);
  if (existing) return existing;
  const key = Array.from(getRandomBytes(32), (byte) => byte.toString(16).padStart(2, "0")).join("");
  await SecureStore.setItemAsync(KEY_NAME, key, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return key;
}

function expoDriver(db: SQLiteDatabase): SqlDriver {
  return {
    async query(sql, params) {
      const statement = await db.prepareAsync(sql);
      try {
        const result = await statement.executeForRawResultAsync<Record<string, SqlValue>>(params);
        return (await result.getAllAsync()) as SqlValue[][];
      } finally {
        await statement.finalizeAsync();
      }
    },
  };
}

export const runtime = { now: () => Date.now(), newId: () => randomUUID() };

interface Connection {
  db: Database;
  actions: ActionRunner;
}

let instance: Promise<Connection> | null = null;

async function open(): Promise<Connection> {
  const key = await databaseKey();
  const sqlite = await openDatabaseAsync("saporb.db");
  try {
    await sqlite.execAsync(`PRAGMA key = "x'${key}'"`);
    const cipher = await sqlite.getFirstAsync<Record<string, string>>("PRAGMA cipher_version");
    if (!cipher) throw new Error("SQLCipher is unavailable. Use a development build instead of Expo Go.");
    await sqlite.execAsync("PRAGMA journal_mode = WAL");

    const db = new Database(expoDriver(sqlite));
    await db.migrate();
    return { db, actions: createActionRunner(db, runtime) };
  } catch (error) {
    await sqlite.closeAsync();
    throw error;
  }
}

export function getConnection(): Promise<Connection> {
  instance ??= open().catch((error) => {
    instance = null;
    throw error;
  });
  return instance;
}

export async function getActions(): Promise<ActionRunner> {
  return (await getConnection()).actions;
}
