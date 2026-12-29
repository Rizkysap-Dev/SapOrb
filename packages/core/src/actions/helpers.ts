import type { Profile, SyncFields } from "@saporb/contracts";
import { isNull, sql } from "drizzle-orm";
import type { Orm, Transaction } from "../db/database";
import { ledgerEntries, profiles } from "../db/schema";
import { ActionError, type Runtime } from "./registry";

export function newSyncFields(runtime: Runtime): SyncFields {
  const now = runtime.now();
  return { id: runtime.newId(), createdAt: now, updatedAt: now, deletedAt: null };
}

export async function findProfile(db: Orm | Transaction): Promise<Profile | null> {
  const row = await db.select().from(profiles).where(isNull(profiles.deletedAt)).get();
  return row ?? null;
}

export async function requireProfile(db: Orm | Transaction): Promise<Profile> {
  const profile = await findProfile(db);
  if (!profile) throw new ActionError("not_found", "Profile has not been created");
  return profile;
}

export async function loadBalances(db: Orm | Transaction): Promise<Map<string, number>> {
  const active = isNull(ledgerEntries.deletedAt);
  const incoming = await db
    .select({ id: ledgerEntries.toAccountId, total: sql<number>`sum(${ledgerEntries.amount})` })
    .from(ledgerEntries)
    .where(active)
    .groupBy(ledgerEntries.toAccountId);
  const outgoing = await db
    .select({ id: ledgerEntries.fromAccountId, total: sql<number>`sum(${ledgerEntries.amount})` })
    .from(ledgerEntries)
    .where(active)
    .groupBy(ledgerEntries.fromAccountId);

  const balances = new Map<string, number>();
  for (const { id, total } of incoming) if (id) balances.set(id, total);
  for (const { id, total } of outgoing) if (id) balances.set(id, (balances.get(id) ?? 0) - total);
  return balances;
}
