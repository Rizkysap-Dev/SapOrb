import {
  type EncryptionInfo,
  type EntityRecord,
  SYNC_BATCH,
  SYNC_ENTITIES,
  SYNC_PROTOCOL,
  type SyncEntity,
  type SyncRecord,
  type SyncRequest,
  type SyncResponse,
} from "@saporb/contracts";
import { asc, eq, inArray, lte } from "drizzle-orm";
import type { Database, Orm, Transaction } from "../db/database";
import { actionLog, changeLog, deviceSettings } from "../db/schema";
import { type SyncCodec, SyncError } from "./codec";
import {
  byDependency,
  clearEntities,
  isSyncEntity,
  readAllEntities,
  readEntities,
  readEntity,
  writeEntity,
} from "./entities";

export interface SyncTransport {
  sync(request: SyncRequest): Promise<SyncResponse>;
}

export interface SyncState {
  epoch: string;
  cursor: number;
  lastSyncAt: number;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  /** True when this device's data was replaced by the server's copy. */
  replaced: boolean;
}

const STATE_KEY = "sync_state";
const REPLACE_KEY = "sync_replace";

type Db = Orm | Transaction;
interface Item {
  entity: SyncEntity;
  record: EntityRecord;
}

async function getSetting(db: Db, key: string): Promise<string | null> {
  const row = await db.select().from(deviceSettings).where(eq(deviceSettings.key, key)).get();
  return row?.value ?? null;
}

async function setSetting(db: Db, key: string, value: string): Promise<void> {
  await db
    .insert(deviceSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: deviceSettings.key, set: { value } });
}

export async function readSyncState(db: Db): Promise<SyncState | null> {
  const raw = await getSetting(db, STATE_KEY);
  return raw ? (JSON.parse(raw) as SyncState) : null;
}

/** Makes the next sync upload this device's data over the server's copy. */
export async function markReplaced(db: Db): Promise<void> {
  if (await readSyncState(db)) await setSetting(db, REPLACE_KEY, "1");
}

export async function clearSyncState(db: Db): Promise<void> {
  await db.delete(deviceSettings).where(inArray(deviceSettings.key, [STATE_KEY, REPLACE_KEY]));
}

function same(a: EntityRecord, b: EntityRecord): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(right);
  return keys.every((key) => JSON.stringify(left[key]) === JSON.stringify(right[key]));
}

export class SyncClient {
  private queue: Promise<unknown> = Promise.resolve();
  private pendingSync: Promise<SyncResult> | null = null;

  constructor(
    private readonly db: Database,
    private readonly transport: SyncTransport,
    private readonly codec: SyncCodec,
    private readonly runtime: { now(): number; newId(): string },
  ) {}

  /** Uploads this device's data as the server's only copy. */
  upload(encryption: EncryptionInfo | null): Promise<SyncResult> {
    return this.enqueue(() => this.replaceServer(encryption));
  }

  /** Replaces this device's data with the server's copy. */
  download(): Promise<SyncResult> {
    return this.enqueue(() => this.replaceLocal());
  }

  disconnect(): Promise<void> {
    return this.enqueue(() => this.db.transaction((tx) => clearSyncState(tx)));
  }

  sync(): Promise<SyncResult> {
    this.pendingSync ??= this.enqueue(() => this.run()).finally(() => {
      this.pendingSync = null;
    });
    return this.pendingSync;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async run(): Promise<SyncResult> {
    const { state, replace } = await this.db.read(async (db) => ({
      state: await readSyncState(db),
      replace: (await getSetting(db, REPLACE_KEY)) === "1",
    }));
    if (!state) throw new SyncError("invalid", "Sync has not been set up");
    if (replace) return this.replaceServer(undefined);
    try {
      return await this.exchange(state);
    } catch (error) {
      if (error instanceof SyncError && error.code === "reset") return this.replaceLocal();
      throw error;
    }
  }

  private async encode(items: Item[]): Promise<SyncRecord[]> {
    const out: SyncRecord[] = [];
    for (const { entity, record } of byDependency(items)) {
      try {
        out.push(await this.codec.encode(entity, record));
      } catch (error) {
        // Oversized preserved imports stay on this device instead of blocking sync.
        if (entity === "legacy_import" && error instanceof SyncError && error.code === "too_large") continue;
        throw error;
      }
    }
    return out;
  }

  private async decode(records: SyncRecord[]): Promise<Item[]> {
    const out: Item[] = [];
    for (const record of records)
      out.push({ entity: record.entity, record: await this.codec.decode(record) });
    return out;
  }

  private saveState(db: Db, epoch: string, cursor: number): Promise<void> {
    const state: SyncState = { epoch, cursor, lastSyncAt: this.runtime.now() };
    return setSetting(db, STATE_KEY, JSON.stringify(state));
  }

  private async replaceServer(encryption: EncryptionInfo | null | undefined): Promise<SyncResult> {
    const { items, seq } = await this.db.read(async (db) => {
      const items: Item[] = [];
      for (const entity of SYNC_ENTITIES) {
        for (const record of await readAllEntities(db, entity)) items.push({ entity, record });
      }
      const log = await db.select({ seq: changeLog.seq }).from(changeLog);
      return { items, seq: log.reduce((max, row) => Math.max(max, row.seq), 0) };
    });
    const records = await this.encode(items);
    const id = this.runtime.newId();
    let response: SyncResponse | null = null;
    for (let i = 0; i === 0 || i < records.length; i += SYNC_BATCH) {
      const final = i + SYNC_BATCH >= records.length;
      response = await this.transport.sync({
        protocol: SYNC_PROTOCOL,
        epoch: null,
        cursor: 0,
        changes: records.slice(i, i + SYNC_BATCH),
        replace: { id, final, encryption },
      });
    }
    if (!response) throw new SyncError("server", "The server did not respond");
    const { epoch, cursor } = response;
    await this.db.transaction(async (tx) => {
      await tx.delete(changeLog).where(lte(changeLog.seq, seq));
      await tx.delete(deviceSettings).where(eq(deviceSettings.key, REPLACE_KEY));
      await this.saveState(tx, epoch, cursor);
    });
    return { pushed: records.length, pulled: 0, replaced: false };
  }

  private async replaceLocal(): Promise<SyncResult> {
    const items: Item[] = [];
    let epoch: string | null = null;
    let cursor = 0;
    for (;;) {
      const response: SyncResponse = await this.transport.sync({
        protocol: SYNC_PROTOCOL,
        epoch,
        cursor,
        changes: [],
      });
      epoch = response.epoch;
      cursor = response.cursor;
      items.push(...(await this.decode(response.changes)));
      if (!response.hasMore) break;
    }
    if (!items.some((item) => item.entity === "profile")) {
      throw new SyncError("invalid", "The server has no data yet");
    }
    const finalEpoch = epoch;
    await this.db.transaction(async (tx) => {
      await clearEntities(tx);
      await tx.delete(changeLog);
      await tx.delete(actionLog);
      for (const { entity, record } of byDependency(items)) await writeEntity(tx, entity, record);
      await clearSyncState(tx);
      await this.saveState(tx, finalEpoch, cursor);
    });
    return { pushed: 0, pulled: items.length, replaced: true };
  }

  private async exchange(initial: SyncState): Promise<SyncResult> {
    let cursor = initial.cursor;
    let pushed = 0;
    let pulled = 0;
    for (;;) {
      const { items, seq } = await this.db.read(async (db) => {
        const log = await db.select().from(changeLog).orderBy(asc(changeLog.seq)).limit(SYNC_BATCH);
        const ids = new Map<SyncEntity, Set<string>>();
        for (const row of log) {
          if (!isSyncEntity(row.entity)) continue;
          const set = ids.get(row.entity) ?? new Set<string>();
          set.add(row.entityId);
          ids.set(row.entity, set);
        }
        const items: Item[] = [];
        for (const [entity, set] of ids) {
          for (const record of await readEntities(db, entity, [...set])) items.push({ entity, record });
        }
        return { items, seq: log.at(-1)?.seq ?? 0 };
      });

      const changes = await this.encode(items);
      const incoming: Item[] = [];
      let response = await this.transport.sync({
        protocol: SYNC_PROTOCOL,
        epoch: initial.epoch,
        cursor,
        changes,
      });
      incoming.push(...(await this.decode(response.changes)));
      while (response.hasMore) {
        response = await this.transport.sync({
          protocol: SYNC_PROTOCOL,
          epoch: initial.epoch,
          cursor: response.cursor,
          changes: [],
        });
        incoming.push(...(await this.decode(response.changes)));
      }
      cursor = response.cursor;
      pushed += changes.length;

      const applied = await this.db.transaction(async (tx) => {
        if ((await getSetting(tx, REPLACE_KEY)) === "1") return null;
        if (seq > 0) await tx.delete(changeLog).where(lte(changeLog.seq, seq));
        const dirty = new Set(
          (await tx.select().from(changeLog)).map((row) => `${row.entity}:${row.entityId}`),
        );
        let count = 0;
        for (const { entity, record } of byDependency(incoming)) {
          const local = await readEntity(tx, entity, record.id);
          if (local && same(local, record)) continue;
          if (local && dirty.has(`${entity}:${record.id}`) && local.updatedAt > record.updatedAt) continue;
          await writeEntity(tx, entity, record);
          count++;
        }
        await this.saveState(tx, initial.epoch, cursor);
        return { count, more: dirty.size > 0 };
      });
      if (!applied) return { pushed, pulled, replaced: false };
      pulled += applied.count;
      if (!applied.more) return { pushed, pulled, replaced: false };
    }
  }
}
