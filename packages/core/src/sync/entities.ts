import {
  type EntityRecord,
  entitySchemas,
  SYNC_ENTITIES,
  type SyncEntity,
  syncEntitySchema,
} from "@saporb/contracts";
import { eq, inArray } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Orm, Transaction } from "../db/database";
import {
  accountDetails,
  accounts,
  agendaItems,
  billPayments,
  bills,
  budgets,
  categories,
  categoryLimits,
  chatMessages,
  chatSessions,
  focusSessions,
  learningModules,
  ledgerEntries,
  legacyImports,
  memories,
  missionSteps,
  missions,
  notes,
  profiles,
  subjects,
  templateActivities,
  xpEvents,
} from "../db/schema";
import { validateMovement } from "../finance/ledger";

type Db = Orm | Transaction;
type EntityTable = SQLiteTable & { id: SQLiteColumn };

export const entityTables = {
  profile: profiles,
  account: accounts,
  category: categories,
  ledger_entry: ledgerEntries,
  budget: budgets,
  category_limit: categoryLimits,
  account_detail: accountDetails,
  bill: bills,
  bill_payment: billPayments,
  legacy_import: legacyImports,
  chat_session: chatSessions,
  chat_message: chatMessages,
  memory: memories,
  subject: subjects,
  learning_module: learningModules,
  mission: missions,
  mission_step: missionSteps,
  agenda_item: agendaItems,
  template_activity: templateActivities,
  note: notes,
  focus_session: focusSessions,
  xp_event: xpEvents,
} satisfies Record<SyncEntity, SQLiteTable>;

const table = (entity: SyncEntity) => entityTables[entity] as unknown as EntityTable;

export function isSyncEntity(value: string): value is SyncEntity {
  return syncEntitySchema.safeParse(value).success;
}

export function parseEntity(entity: SyncEntity, value: unknown): EntityRecord {
  const record = entitySchemas[entity].parse(value) as EntityRecord;
  if (entity === "ledger_entry") {
    const entry = record as EntityRecord<"ledger_entry">;
    const problem = validateMovement(entry.kind, entry.fromAccountId, entry.toAccountId);
    if (problem) throw new Error(problem);
  }
  return record;
}

export async function readEntity(db: Db, entity: SyncEntity, id: string): Promise<EntityRecord | null> {
  const t = table(entity);
  const row = await db.select().from(t).where(eq(t.id, id)).get();
  return (row as EntityRecord | undefined) ?? null;
}

export async function readEntities(
  db: Db,
  entity: SyncEntity,
  ids: readonly string[],
): Promise<EntityRecord[]> {
  const t = table(entity);
  const rows: EntityRecord[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const found = await db
      .select()
      .from(t)
      .where(inArray(t.id, ids.slice(i, i + 90)));
    rows.push(...(found as EntityRecord[]));
  }
  return rows;
}

export async function readAllEntities(db: Db, entity: SyncEntity): Promise<EntityRecord[]> {
  return (await db.select().from(table(entity))) as EntityRecord[];
}

export async function writeEntity(db: Db, entity: SyncEntity, record: EntityRecord): Promise<void> {
  const t = table(entity);
  await db
    .insert(t)
    .values(record as never)
    .onConflictDoUpdate({ target: t.id, set: record as never });
}

export async function clearEntities(db: Db): Promise<void> {
  for (const entity of [...SYNC_ENTITIES].reverse()) await db.delete(table(entity));
}

export function byDependency<T extends { entity: SyncEntity }>(records: readonly T[]): T[] {
  return [...records].sort((a, b) => SYNC_ENTITIES.indexOf(a.entity) - SYNC_ENTITIES.indexOf(b.entity));
}

/** Whether an incoming record should replace the stored one. Ties keep the stored record. */
export function isNewer(incoming: { updatedAt: number }, stored: { updatedAt: number } | null): boolean {
  return stored === null || incoming.updatedAt > stored.updatedAt;
}
