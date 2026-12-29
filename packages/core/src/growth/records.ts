import type { EntityRecord, SyncEntity, XpEvent, XpSource } from "@saporb/contracts";
import { and, eq, isNull } from "drizzle-orm";
import { newSyncFields, requireProfile } from "../actions/helpers";
import { ActionError, type WriteContext } from "../actions/registry";
import type { Orm, Transaction } from "../db/database";
import { xpEvents } from "../db/schema";
import { readEntity, writeEntity } from "../sync/entities";
import { dateKey } from "./calendar";

type Body<E extends SyncEntity> = Omit<EntityRecord<E>, "id" | "createdAt" | "updatedAt" | "deletedAt">;

export async function requireRecord<E extends SyncEntity>(
  db: Orm | Transaction,
  entity: E,
  id: string,
): Promise<EntityRecord<E>> {
  const record = (await readEntity(db, entity, id)) as EntityRecord<E> | null;
  if (!record || record.deletedAt !== null) {
    throw new ActionError("not_found", `${entity.replace(/_/g, " ")} ${id} was not found`);
  }
  return record;
}

export async function saveRecord<E extends SyncEntity>(
  ctx: WriteContext,
  entity: E,
  record: EntityRecord<E>,
): Promise<EntityRecord<E>> {
  await writeEntity(ctx.tx, entity, record);
  await ctx.track(entity, record.id);
  return record;
}

export function createRecord<E extends SyncEntity>(ctx: WriteContext, entity: E, body: Body<E>) {
  return saveRecord(ctx, entity, { ...newSyncFields(ctx), ...body } as EntityRecord<E>);
}

export function patchRecord<E extends SyncEntity>(
  ctx: WriteContext,
  entity: E,
  record: EntityRecord<E>,
  changes: Partial<Body<E>>,
): Promise<EntityRecord<E>> {
  const defined = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  return saveRecord(ctx, entity, { ...record, ...defined, updatedAt: ctx.now() });
}

export async function removeRecord<E extends SyncEntity>(
  ctx: WriteContext,
  entity: E,
  record: EntityRecord<E>,
): Promise<void> {
  const now = ctx.now();
  await saveRecord(ctx, entity, { ...record, updatedAt: now, deletedAt: now });
}

/** Awards or withdraws the XP tied to one record. */
export async function setXp(
  ctx: WriteContext,
  source: XpSource,
  sourceId: string,
  points: number | null,
): Promise<void> {
  const existing = await ctx.tx
    .select()
    .from(xpEvents)
    .where(and(eq(xpEvents.sourceId, sourceId), isNull(xpEvents.deletedAt)));
  if (points === null) {
    for (const event of existing) await removeRecord(ctx, "xp_event", event);
    return;
  }
  if (existing.length) return;
  const profile = await requireProfile(ctx.tx);
  const fields = newSyncFields(ctx);
  // A stable ID keeps two devices from awarding the same record twice.
  const stable = `xp-${sourceId}`;
  const id = stable.length <= 64 ? stable : fields.id;
  const previous = await ctx.tx.select().from(xpEvents).where(eq(xpEvents.id, id)).get();
  const event: XpEvent = {
    ...fields,
    id,
    createdAt: previous?.createdAt ?? fields.createdAt,
    updatedAt: Math.max(fields.updatedAt, (previous?.updatedAt ?? 0) + 1),
    source,
    sourceId,
    points,
    date: dateKey(ctx.now(), profile.timeZone),
  };
  await saveRecord(ctx, "xp_event", event);
}
