import {
  type EncryptionInfo,
  encryptionInfoSchema,
  SYNC_BATCH,
  type SyncEntity,
  type SyncRecord,
  type SyncResponse,
  type syncRequestSchema,
} from "@saporb/contracts";
import {
  byDependency,
  clearEntities,
  isNewer,
  isSyncEntity,
  parseEntity,
  plainCodec,
  readEntities,
  readEntity,
  type Transaction,
  writeEntity,
} from "@saporb/core";
import type { z } from "zod";
import { HttpError } from "./http";
import type { Store } from "./store";

type Request = z.output<typeof syncRequestSchema>;

export class SyncService {
  constructor(
    private readonly store: Store,
    private readonly runtime: { now(): number; newId(): string },
  ) {}

  async epoch(): Promise<string> {
    let epoch = await this.store.meta("epoch");
    if (!epoch) {
      epoch = this.runtime.newId();
      await this.store.setMeta("epoch", epoch);
    }
    return epoch;
  }

  async encryption(): Promise<EncryptionInfo | null> {
    const raw = await this.store.meta("encryption");
    return raw ? encryptionInfoSchema.parse(JSON.parse(raw)) : null;
  }

  async initialized(): Promise<boolean> {
    return (await this.store.meta("initialized")) === "1";
  }

  async version(): Promise<number> {
    return Number((await this.store.meta("version")) ?? 0);
  }

  private async put(record: SyncRecord, encrypted: boolean): Promise<void> {
    const version = (await this.version()) + 1;
    await this.store.setMeta("version", String(version));
    await this.store.sql(
      `INSERT INTO sync_records (entity, id, updated_at, version, data) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(entity, id) DO UPDATE SET updated_at = excluded.updated_at, version = excluded.version, data = excluded.data`,
      record.entity,
      record.id,
      record.updatedAt,
      version,
      encrypted ? record.data : null,
    );
  }

  private decode(record: SyncRecord) {
    try {
      const value = parseEntity(record.entity, JSON.parse(record.data));
      if (value.id !== record.id || value.updatedAt !== record.updatedAt) throw new Error("Record mismatch");
      return value;
    } catch (error) {
      throw new HttpError(400, "invalid", error instanceof Error ? error.message : String(error));
    }
  }

  /** Gives every change made by an action a new sync version. */
  async publish(tx: Transaction): Promise<void> {
    const rows = await this.store.sql("SELECT DISTINCT entity, entity_id FROM change_log");
    const ids = new Map<SyncEntity, string[]>();
    for (const [entity, id] of rows) {
      if (typeof entity !== "string" || !isSyncEntity(entity)) continue;
      ids.set(entity, [...(ids.get(entity) ?? []), String(id)]);
    }
    for (const [entity, list] of ids) {
      for (const record of await readEntities(tx, entity, list)) {
        await this.put(await plainCodec.encode(entity, record), false);
      }
    }
    await this.store.sql("DELETE FROM change_log");
  }

  async sync(request: Request): Promise<SyncResponse> {
    if (request.replace) return this.replace(request, request.replace);
    const epoch = await this.epoch();
    if ((request.epoch !== null && request.epoch !== epoch) || request.cursor > (await this.version())) {
      throw new HttpError(409, "reset", "The server data was replaced");
    }
    if (request.changes.length > 0 && (request.epoch === null || !(await this.initialized()))) {
      throw new HttpError(409, "invalid", "Set up sync before sending changes");
    }
    const encrypted = (await this.encryption()) !== null;

    const rejected = await this.store.db.transaction(async (tx) => {
      const rejected: SyncRecord[] = [];
      for (const change of byDependency(request.changes)) {
        const [stored] = await this.store.sql(
          "SELECT updated_at, version, data FROM sync_records WHERE entity = ? AND id = ?",
          change.entity,
          change.id,
        );
        const current = stored ? { updatedAt: Number(stored[0]) } : null;
        if (!isNewer(change, current)) {
          if (stored && Number(stored[1]) <= request.cursor) {
            rejected.push(await this.load(tx, change.entity, change.id, Number(stored[0]), stored[2]));
          }
          continue;
        }
        if (!encrypted) {
          const value = this.decode(change);
          if (change.entity === "profile" && !current) {
            throw new HttpError(409, "invalid", "This server already has a profile");
          }
          try {
            await writeEntity(tx, change.entity, value);
          } catch {
            throw new HttpError(400, "invalid", `${change.entity} ${change.id} refers to missing data`);
          }
        }
        await this.put(change, encrypted);
      }
      return rejected;
    });

    return this.store.db.read(async (db) => {
      const rows = await this.store.sql(
        "SELECT entity, id, updated_at, version, data FROM sync_records WHERE version > ? ORDER BY version LIMIT ?",
        request.cursor,
        SYNC_BATCH + 1,
      );
      const page = rows.slice(0, SYNC_BATCH);
      const changes = [...rejected];
      for (const [entity, id, updatedAt, , data] of page) {
        changes.push(
          await this.load(
            db as unknown as Transaction,
            entity as SyncEntity,
            String(id),
            Number(updatedAt),
            data,
          ),
        );
      }
      const last = page.at(-1);
      return {
        epoch,
        cursor: last ? Number(last[3]) : request.cursor,
        changes,
        hasMore: rows.length > SYNC_BATCH,
      };
    });
  }

  private async load(
    db: Transaction,
    entity: SyncEntity,
    id: string,
    updatedAt: number,
    data: unknown,
  ): Promise<SyncRecord> {
    if (typeof data === "string") return { entity, id, updatedAt, data };
    const record = await readEntity(db, entity, id);
    if (!record) throw new HttpError(500, "server", `Missing ${entity} ${id}`);
    return plainCodec.encode(entity, record);
  }

  private async replace(request: Request, replace: NonNullable<Request["replace"]>): Promise<SyncResponse> {
    const now = this.runtime.now();
    return this.store.db.transaction(async (tx) => {
      await this.store.sql("DELETE FROM sync_staging WHERE created_at < ?", now - 60 * 60_000);
      for (const change of request.changes) {
        await this.store.sql(
          `INSERT OR REPLACE INTO sync_staging (upload_id, entity, id, updated_at, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          replace.id,
          change.entity,
          change.id,
          change.updatedAt,
          change.data,
          now,
        );
      }
      if (!replace.final) return { epoch: await this.epoch(), cursor: 0, changes: [], hasMore: false };

      const rows = await this.store.sql(
        "SELECT entity, id, updated_at, data FROM sync_staging WHERE upload_id = ?",
        replace.id,
      );
      const records = byDependency(
        rows.map(([entity, id, updatedAt, data]) => ({
          entity: entity as SyncEntity,
          id: String(id),
          updatedAt: Number(updatedAt),
          data: String(data),
        })),
      );
      if (records.filter((record) => record.entity === "profile").length !== 1) {
        throw new HttpError(400, "invalid", "A replacement needs exactly one profile");
      }
      const encryption = replace.encryption === undefined ? await this.encryption() : replace.encryption;

      await clearEntities(tx);
      await this.store.sql("DELETE FROM sync_records");
      await this.store.sql("DELETE FROM change_log");
      await this.store.sql("DELETE FROM action_log");
      await this.store.sql("DELETE FROM activity");
      if (encryption) await this.store.sql("DELETE FROM agents");
      for (const record of records) {
        if (!encryption) {
          try {
            await writeEntity(tx, record.entity, this.decode(record));
          } catch (error) {
            if (error instanceof HttpError) throw error;
            throw new HttpError(400, "invalid", `${record.entity} ${record.id} refers to missing data`);
          }
        }
        await this.put(record, encryption !== null);
      }
      await this.store.sql("DELETE FROM sync_staging");
      const epoch = this.runtime.newId();
      await this.store.setMeta("epoch", epoch);
      await this.store.setMeta("initialized", "1");
      await this.store.setMeta("encryption", encryption ? JSON.stringify(encryption) : null);
      return { epoch, cursor: await this.version(), changes: [], hasMore: false };
    });
  }
}
