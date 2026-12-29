import {
  entryKindSchema,
  idSchema,
  type LedgerEntry,
  minorAmountSchema,
  timestampSchema,
  walletTypeSchema,
} from "@saporb/contracts";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Orm, Transaction } from "../db/database";
import { accounts, categories, ledgerEntries } from "../db/schema";
import { summarize, validateMovement } from "../finance/ledger";
import { newSyncFields, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite } from "./registry";

async function loadBalances(db: Orm | Transaction): Promise<Map<string, number>> {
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

async function requireAccount(tx: Transaction, id: string) {
  const account = await tx
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
    .get();
  if (!account) throw new ActionError("not_found", `Account ${id} was not found`);
  return account;
}

export const listAccounts = defineRead({
  name: "finance.list_accounts",
  description: "List accounts with their current balances.",
  scope: "finance",
  input: z.object({ includeArchived: z.boolean().default(false) }),
  run: async (ctx, input) => {
    const rows = await ctx.db.select().from(accounts).where(isNull(accounts.deletedAt));
    const balances = await loadBalances(ctx.db);
    return rows
      .filter((row) => input.includeArchived || !row.archived)
      .map((row) => ({ ...row, balance: balances.get(row.id) ?? 0 }));
  },
});

export const getFinanceSummary = defineRead({
  name: "finance.summary",
  description: "Get net worth and liquid balance.",
  scope: "finance",
  input: z.object({}),
  run: async (ctx) => {
    const rows = await ctx.db.select().from(accounts).where(isNull(accounts.deletedAt));
    return summarize(rows, await loadBalances(ctx.db));
  },
});

export const listCategories = defineRead({
  name: "finance.list_categories",
  description: "List income and expense categories.",
  scope: "finance",
  input: z.object({}),
  run: (ctx) => ctx.db.select().from(categories).where(isNull(categories.deletedAt)).all(),
});

export const createWallet = defineWrite({
  name: "finance.create_wallet",
  description: "Create a wallet, optionally with an opening balance.",
  scope: "finance",
  input: z.object({
    name: z.string().trim().min(1).max(60),
    type: walletTypeSchema,
    openingBalance: minorAmountSchema.default(0),
  }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.tx);
    const wallet = {
      ...newSyncFields(ctx),
      kind: "wallet" as const,
      name: input.name,
      subtype: input.type,
      currency: profile.currency,
      archived: false,
    };
    await ctx.tx.insert(accounts).values(wallet);
    await ctx.track("account", wallet.id);

    if (input.openingBalance !== 0) {
      const positive = input.openingBalance > 0;
      const entry: LedgerEntry = {
        ...newSyncFields(ctx),
        kind: "adjustment",
        amount: Math.abs(input.openingBalance),
        currency: wallet.currency,
        fromAccountId: positive ? null : wallet.id,
        toAccountId: positive ? wallet.id : null,
        categoryId: null,
        merchant: "",
        note: "",
        occurredAt: ctx.now(),
      };
      await ctx.tx.insert(ledgerEntries).values(entry);
      await ctx.track("ledger_entry", entry.id);
    }
    return wallet;
  },
});

export const recordEntry = defineWrite({
  name: "finance.record_entry",
  description: "Record income, an expense, a transfer, or a balance adjustment.",
  scope: "finance",
  input: z.object({
    kind: entryKindSchema,
    amount: minorAmountSchema.positive(),
    fromAccountId: idSchema.nullable().default(null),
    toAccountId: idSchema.nullable().default(null),
    categoryId: idSchema.nullable().default(null),
    merchant: z.string().trim().max(120).default(""),
    note: z.string().trim().max(1000).default(""),
    occurredAt: timestampSchema.optional(),
  }),
  run: async (ctx, input) => {
    const problem = validateMovement(input.kind, input.fromAccountId, input.toAccountId);
    if (problem) throw new ActionError("invalid_input", problem);

    const linked = [];
    for (const id of [input.fromAccountId, input.toAccountId]) {
      if (!id) continue;
      const account = await requireAccount(ctx.tx, id);
      if (account.archived) throw new ActionError("conflict", `Account ${account.name} is archived`);
      linked.push(account);
    }
    const currency = linked[0]?.currency as string;
    if (linked.some((account) => account.currency !== currency)) {
      throw new ActionError("invalid_input", "Both accounts must use the same currency");
    }

    if (input.categoryId) {
      const category = await ctx.tx
        .select()
        .from(categories)
        .where(and(eq(categories.id, input.categoryId), isNull(categories.deletedAt)))
        .get();
      if (!category) throw new ActionError("not_found", `Category ${input.categoryId} was not found`);
      if (category.kind !== input.kind) {
        throw new ActionError("invalid_input", "The category does not match the entry kind");
      }
    }

    const entry: LedgerEntry = {
      ...newSyncFields(ctx),
      ...input,
      currency,
      occurredAt: input.occurredAt ?? ctx.now(),
    };
    await ctx.tx.insert(ledgerEntries).values(entry);
    await ctx.track("ledger_entry", entry.id);
    return entry;
  },
});

export const listEntries = defineRead({
  name: "finance.list_entries",
  description: "List the most recent ledger entries.",
  scope: "finance",
  input: z.object({ limit: z.number().int().min(1).max(500).default(50) }),
  run: (ctx, input) =>
    ctx.db
      .select()
      .from(ledgerEntries)
      .where(isNull(ledgerEntries.deletedAt))
      .orderBy(desc(ledgerEntries.occurredAt))
      .limit(input.limit)
      .all(),
});

export const deleteEntry = defineWrite({
  name: "finance.delete_entry",
  description: "Delete a ledger entry. It can be restored later.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const entry = await ctx.tx
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.id, input.id), isNull(ledgerEntries.deletedAt)))
      .get();
    if (!entry) throw new ActionError("not_found", `Entry ${input.id} was not found`);
    const now = ctx.now();
    await ctx.tx
      .update(ledgerEntries)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(ledgerEntries.id, entry.id));
    await ctx.track("ledger_entry", entry.id);
    return { id: entry.id };
  },
});

export const restoreEntry = defineWrite({
  name: "finance.restore_entry",
  description: "Restore a deleted ledger entry.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const entry = await ctx.tx.select().from(ledgerEntries).where(eq(ledgerEntries.id, input.id)).get();
    if (!entry || entry.deletedAt === null)
      throw new ActionError("not_found", `No deleted entry ${input.id}`);
    await ctx.tx
      .update(ledgerEntries)
      .set({ deletedAt: null, updatedAt: ctx.now() })
      .where(eq(ledgerEntries.id, entry.id));
    await ctx.track("ledger_entry", entry.id);
    return { id: entry.id };
  },
});
