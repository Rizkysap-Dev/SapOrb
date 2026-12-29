import { type EntityRecord, SYNC_ENTITIES, type SyncEntity, type UndoChange } from "@saporb/contracts";
import { getTableColumns, getTableName, sql } from "drizzle-orm";
import type { Transaction } from "../db/database";
import { changeLog } from "../db/schema";
import { entityTables, isSyncEntity, parseEntity, readEntity, writeEntity } from "../sync/entities";
import { ActionError, type ActionRunner, type AnyAction, type Caller } from "./registry";

const UNCAPTURED: SyncEntity[] = ["profile", "legacy_import", "chat_session", "chat_message"];
const CAPTURED = SYNC_ENTITIES.filter((entity) => !UNCAPTURED.includes(entity));

/** Tables whose live rows depend on an entity. */
export const DEPENDENTS: Partial<Record<SyncEntity, [table: string, column: string][]>> = {
  account: [
    ["ledger_entries", "from_account_id"],
    ["ledger_entries", "to_account_id"],
    ["account_details", "sweep_to_id"],
    ["bills", "account_id"],
  ],
  category: [
    ["ledger_entries", "category_id"],
    ["category_limits", "category_id"],
    ["bills", "category_id"],
  ],
  bill: [["bill_payments", "bill_id"]],
  subject: [
    ["learning_modules", "subject_id"],
    ["notes", "subject_id"],
    ["focus_sessions", "subject_id"],
  ],
  mission: [
    ["mission_steps", "mission_id"],
    ["focus_sessions", "mission_id"],
  ],
  agenda_item: [["focus_sessions", "agenda_item_id"]],
};

function fromColumns(entity: SyncEntity, row: Record<string, unknown>): EntityRecord {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(getTableColumns(entityTables[entity]))) {
    const value = row[column.name];
    out[key] = value === null || value === undefined ? null : column.mapFromDriverValue(value);
  }
  return out as EntityRecord;
}

async function startCapture(tx: Transaction) {
  await tx.run(
    sql.raw("CREATE TEMP TABLE undo_log (seq INTEGER PRIMARY KEY, entity TEXT, id TEXT, before TEXT)"),
  );
  for (const entity of CAPTURED) {
    const table = entityTables[entity];
    const name = getTableName(table);
    const columns = Object.values(getTableColumns(table))
      .map((column) => `'${column.name}', OLD."${column.name}"`)
      .join(", ");
    await tx.run(
      sql.raw(
        `CREATE TEMP TRIGGER undo_${name}_u BEFORE UPDATE ON main."${name}" BEGIN
         INSERT INTO undo_log (entity, id, before) VALUES ('${entity}', OLD.id, json_object(${columns})); END`,
      ),
    );
    await tx.run(
      sql.raw(
        `CREATE TEMP TRIGGER undo_${name}_i AFTER INSERT ON main."${name}" BEGIN
         INSERT INTO undo_log (entity, id, before) VALUES ('${entity}', NEW.id, NULL); END`,
      ),
    );
  }
}

async function finishCapture(tx: Transaction): Promise<UndoChange[]> {
  const rows = (
    await tx.values<[string, string, string | null]>(
      sql.raw("SELECT entity, id, before FROM undo_log ORDER BY seq"),
    )
  ).map(([entity, id, before]) => ({ entity, id, before }));
  for (const entity of CAPTURED) {
    const name = getTableName(entityTables[entity]);
    await tx.run(sql.raw(`DROP TRIGGER temp.undo_${name}_u`));
    await tx.run(sql.raw(`DROP TRIGGER temp.undo_${name}_i`));
  }
  await tx.run(sql.raw("DROP TABLE temp.undo_log"));

  const seen = new Set<string>();
  const changes: UndoChange[] = [];
  for (const row of rows) {
    if (!isSyncEntity(row.entity)) continue;
    const key = `${row.entity}:${row.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let after = await readEntity(tx, row.entity, row.id);
    if (!after) continue;
    const before = row.before === null ? null : fromColumns(row.entity, JSON.parse(row.before));
    if (before && after.updatedAt <= before.updatedAt) {
      after = { ...after, updatedAt: before.updatedAt + 1 };
      await writeEntity(tx, row.entity, after);
    }
    changes.push({ entity: row.entity, id: row.id, before, after: after.updatedAt });
  }
  return changes;
}

/** Runs a write and returns what is needed to undo it. */
export async function executeUndoable(
  runner: ActionRunner,
  action: AnyAction,
  input: unknown,
  options: { caller?: Caller; requestId?: string } = {},
): Promise<{ result: unknown; changes: UndoChange[] }> {
  let changes: UndoChange[] = [];
  const result = await runner.execute(action, input, {
    ...options,
    hooks: {
      before: startCapture,
      after: async (tx) => {
        changes = await finishCapture(tx);
      },
    },
  });
  return { result, changes };
}

/** Whether live records outside these changes depend on a created record. */
export async function isInUse(tx: Transaction, change: UndoChange, changes: UndoChange[]): Promise<boolean> {
  if (!isSyncEntity(change.entity)) return false;
  for (const [table, column] of DEPENDENTS[change.entity] ?? []) {
    const rows = await tx.values<[string]>(
      sql`SELECT id FROM ${sql.raw(table)} WHERE deleted_at IS NULL AND ${sql.raw(column)} = ${change.id}`,
    );
    if (rows.some(([id]) => !changes.some((other) => other.id === id && other.before === null))) return true;
  }
  return false;
}

/** Restores the records changed by an earlier write. */
export async function undoChanges(tx: Transaction, changes: UndoChange[], now: number): Promise<void> {
  for (const change of changes) {
    if (!isSyncEntity(change.entity)) throw new ActionError("invalid_input", "Unknown entity");
    const current = await readEntity(tx, change.entity, change.id);
    if (!current || current.updatedAt !== change.after) {
      throw new ActionError("conflict", "This data changed after the action");
    }
    if (change.before === null && (await isInUse(tx, change, changes))) {
      throw new ActionError("conflict", "Other data now depends on this change");
    }
    const updatedAt = Math.max(now, current.updatedAt + 1);
    const restored =
      change.before === null
        ? { ...current, updatedAt, deletedAt: updatedAt }
        : { ...parseEntity(change.entity, change.before), updatedAt };
    if (restored.id !== change.id) throw new ActionError("invalid_input", "Undo data does not match");
    await writeEntity(tx, change.entity, restored);
    await tx.insert(changeLog).values({ entity: change.entity, entityId: change.id, changedAt: updatedAt });
  }
}
