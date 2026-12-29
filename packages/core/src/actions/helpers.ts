import type { Profile, SyncFields } from "@saporb/contracts";
import { isNull } from "drizzle-orm";
import type { Orm, Transaction } from "../db/database";
import { profiles } from "../db/schema";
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
