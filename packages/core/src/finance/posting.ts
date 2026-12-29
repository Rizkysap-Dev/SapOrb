import type { Account, AccountDetail, AccountKind, LedgerEntry } from "@saporb/contracts";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { newSyncFields } from "../actions/helpers";
import { ActionError, type WriteContext } from "../actions/registry";
import type { Orm, Transaction } from "../db/database";
import { accountDetails, accounts, ledgerEntries } from "../db/schema";
import { requireRecord, saveRecord } from "../growth/records";

export type DetailChanges = Partial<Omit<AccountDetail, "id" | "createdAt" | "updatedAt" | "deletedAt">>;

export async function findDetail(db: Orm | Transaction, id: string): Promise<AccountDetail | null> {
  const row = await db.select().from(accountDetails).where(eq(accountDetails.id, id)).get();
  return row ?? null;
}

export async function writeDetail(ctx: WriteContext, id: string, changes: DetailChanges) {
  const previous = await findDetail(ctx.tx, id);
  const now = ctx.now();
  const base: AccountDetail = previous ?? {
    id,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    targetAmount: null,
    deadline: null,
    note: "",
    sweepToId: null,
    sweepEvery: null,
    lastSweep: null,
    basis: null,
    basisAt: null,
  };
  const defined = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  return saveRecord(ctx, "account_detail", {
    ...base,
    ...defined,
    deletedAt: null,
    updatedAt: Math.max(now, (previous?.updatedAt ?? 0) + 1),
  });
}

export async function requireActive(tx: Transaction, id: string, kinds: readonly AccountKind[]) {
  const account = await requireRecord(tx, "account", id);
  if (!kinds.includes(account.kind)) {
    throw new ActionError("invalid_input", `${account.name} is not a ${kinds.join(" or ")}`);
  }
  if (account.archived) throw new ActionError("conflict", `${account.name} is archived`);
  return account;
}

export async function post(
  ctx: WriteContext,
  account: Pick<Account, "currency">,
  entry: Pick<LedgerEntry, "kind" | "amount" | "fromAccountId" | "toAccountId"> & Partial<LedgerEntry>,
): Promise<LedgerEntry> {
  const fields = newSyncFields(ctx);
  return saveRecord(ctx, "ledger_entry", {
    ...fields,
    currency: account.currency,
    categoryId: null,
    merchant: "",
    note: "",
    occurredAt: fields.createdAt,
    ...entry,
  });
}

export function adjust(ctx: WriteContext, account: Account, delta: number, extra: Partial<LedgerEntry> = {}) {
  return post(ctx, account, {
    kind: "adjustment",
    amount: Math.abs(delta),
    fromAccountId: delta < 0 ? account.id : null,
    toAccountId: delta > 0 ? account.id : null,
    ...extra,
  });
}

export function transfer(
  ctx: WriteContext,
  from: Account,
  to: Account,
  amount: number,
  extra: Partial<LedgerEntry> = {},
) {
  return post(ctx, from, { kind: "transfer", amount, fromAccountId: from.id, toAccountId: to.id, ...extra });
}

export async function entriesFor(db: Orm | Transaction, ids: readonly string[]): Promise<LedgerEntry[]> {
  const found = new Map<string, LedgerEntry>();
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const rows = await db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          isNull(ledgerEntries.deletedAt),
          or(inArray(ledgerEntries.fromAccountId, chunk), inArray(ledgerEntries.toAccountId, chunk)),
        ),
      );
    for (const row of rows) found.set(row.id, row);
  }
  return [...found.values()];
}

export function accountsOfKind(db: Orm | Transaction, kinds: AccountKind[]) {
  return db
    .select()
    .from(accounts)
    .where(and(inArray(accounts.kind, kinds), isNull(accounts.deletedAt), eq(accounts.archived, false)))
    .orderBy(accounts.createdAt)
    .all();
}
