import {
  categoryKindSchema,
  type EntryKind,
  entryKindSchema,
  idSchema,
  type LedgerEntry,
  minorAmountSchema,
  timestampSchema,
  walletTypeSchema,
} from "@saporb/contracts";
import { and, desc, eq, gte, isNull, like, lt, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Transaction } from "../db/database";
import { accounts, categories, categoryLimits, ledgerEntries } from "../db/schema";
import { summarize, validateMovement } from "../finance/ledger";
import { loadBalances, newSyncFields, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite, type WriteContext } from "./registry";

async function requireAccount(tx: Transaction, id: string) {
  const account = await tx
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), isNull(accounts.deletedAt)))
    .get();
  if (!account) throw new ActionError("not_found", `Account ${id} was not found`);
  return account;
}

async function requireWallet(tx: Transaction, id: string) {
  const account = await requireAccount(tx, id);
  if (account.kind !== "wallet") throw new ActionError("invalid_input", `Account ${id} is not a wallet`);
  return account;
}

async function requireCategory(tx: Transaction, id: string) {
  const category = await tx
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), isNull(categories.deletedAt)))
    .get();
  if (!category) throw new ActionError("not_found", `Category ${id} was not found`);
  return category;
}

async function insertAdjustment(
  ctx: WriteContext,
  account: { id: string; currency: string },
  delta: number,
  note = "",
) {
  const entry: LedgerEntry = {
    ...newSyncFields(ctx),
    kind: "adjustment",
    amount: Math.abs(delta),
    currency: account.currency,
    fromAccountId: delta < 0 ? account.id : null,
    toAccountId: delta > 0 ? account.id : null,
    categoryId: null,
    merchant: "",
    note,
    occurredAt: ctx.now(),
  };
  await ctx.tx.insert(ledgerEntries).values(entry);
  await ctx.track("ledger_entry", entry.id);
  return entry;
}

const walletName = z.string().trim().min(1).max(60);

export const listAccounts = defineRead({
  name: "finance.list_accounts",
  description: "List accounts with their current balances.",
  scope: "finance",
  input: z.object({ includeArchived: z.boolean().default(false) }),
  run: async (ctx, input) => {
    const rows = await ctx.db
      .select()
      .from(accounts)
      .where(isNull(accounts.deletedAt))
      .orderBy(accounts.createdAt);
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

export const createWallet = defineWrite({
  name: "finance.create_wallet",
  description: "Create a wallet, optionally with an opening balance.",
  scope: "finance",
  input: z.object({
    name: walletName,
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
    if (input.openingBalance !== 0) await insertAdjustment(ctx, wallet, input.openingBalance);
    return wallet;
  },
});

export const updateWallet = defineWrite({
  name: "finance.update_wallet",
  description: "Rename a wallet or change its type.",
  scope: "finance",
  input: z.object({ id: idSchema, name: walletName.optional(), type: walletTypeSchema.optional() }),
  run: async (ctx, input) => {
    const wallet = await requireWallet(ctx.tx, input.id);
    const next = {
      ...wallet,
      name: input.name ?? wallet.name,
      subtype: input.type ?? wallet.subtype,
      updatedAt: ctx.now(),
    };
    await ctx.tx.update(accounts).set(next).where(eq(accounts.id, wallet.id));
    await ctx.track("account", wallet.id);
    return next;
  },
});

export const adjustBalance = defineWrite({
  name: "finance.adjust_balance",
  description: "Set an account's balance by recording the difference as an adjustment.",
  scope: "finance",
  input: z.object({
    accountId: idSchema,
    balance: minorAmountSchema,
    note: z.string().trim().max(1000).default(""),
  }),
  run: async (ctx, input) => {
    const account = await requireAccount(ctx.tx, input.accountId);
    if (account.archived) throw new ActionError("conflict", `Account ${account.name} is archived`);
    const current = (await loadBalances(ctx.tx)).get(account.id) ?? 0;
    const delta = input.balance - current;
    if (delta === 0) return { entry: null };
    return { entry: await insertAdjustment(ctx, account, delta, input.note) };
  },
});

export const archiveWallet = defineWrite({
  name: "finance.archive_wallet",
  description: "Archive a wallet while keeping its history. Its balance must be zero.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const wallet = await requireWallet(ctx.tx, input.id);
    const balance = (await loadBalances(ctx.tx)).get(wallet.id) ?? 0;
    if (balance !== 0)
      throw new ActionError("conflict", "Move or clear the wallet balance before archiving it");
    await ctx.tx
      .update(accounts)
      .set({ archived: true, updatedAt: ctx.now() })
      .where(eq(accounts.id, wallet.id));
    await ctx.track("account", wallet.id);
    return { id: wallet.id };
  },
});

export const restoreWallet = defineWrite({
  name: "finance.restore_wallet",
  description: "Restore an archived wallet.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const wallet = await requireWallet(ctx.tx, input.id);
    await ctx.tx
      .update(accounts)
      .set({ archived: false, updatedAt: ctx.now() })
      .where(eq(accounts.id, wallet.id));
    await ctx.track("account", wallet.id);
    return { id: wallet.id };
  },
});

export const listCategories = defineRead({
  name: "finance.list_categories",
  description: "List income and expense categories.",
  scope: "finance",
  input: z.object({ includeDeleted: z.boolean().default(false) }),
  run: (ctx, input) =>
    ctx.db
      .select()
      .from(categories)
      .where(input.includeDeleted ? undefined : isNull(categories.deletedAt))
      .orderBy(categories.createdAt)
      .all(),
});

export const createCategory = defineWrite({
  name: "finance.create_category",
  description: "Create a custom income or expense category.",
  scope: "finance",
  input: z.object({
    kind: categoryKindSchema,
    name: z.string().trim().min(1).max(60),
    icon: z.string().max(40).default("tag"),
  }),
  run: async (ctx, input) => {
    const category = { ...newSyncFields(ctx), ...input, key: null };
    await ctx.tx.insert(categories).values(category);
    await ctx.track("category", category.id);
    return category;
  },
});

export const updateCategory = defineWrite({
  name: "finance.update_category",
  description: "Rename a category.",
  scope: "finance",
  input: z.object({ id: idSchema, name: z.string().trim().min(1).max(60) }),
  run: async (ctx, input) => {
    const category = await requireCategory(ctx.tx, input.id);
    const next = { ...category, name: input.name, updatedAt: ctx.now() };
    await ctx.tx.update(categories).set(next).where(eq(categories.id, category.id));
    await ctx.track("category", category.id);
    return next;
  },
});

export const deleteCategory = defineWrite({
  name: "finance.delete_category",
  description: "Remove a category. Past entries keep their reference to it.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const category = await requireCategory(ctx.tx, input.id);
    const now = ctx.now();
    await ctx.tx
      .update(categories)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(categories.id, category.id));
    await ctx.track("category", category.id);
    const limits = await ctx.tx
      .select()
      .from(categoryLimits)
      .where(and(eq(categoryLimits.categoryId, category.id), isNull(categoryLimits.deletedAt)));
    for (const limit of limits) {
      await ctx.tx
        .update(categoryLimits)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(categoryLimits.id, limit.id));
      await ctx.track("category_limit", limit.id);
    }
    return { id: category.id };
  },
});

const entryFields = z.object({
  kind: entryKindSchema,
  amount: minorAmountSchema.positive(),
  fromAccountId: idSchema.nullable().default(null),
  toAccountId: idSchema.nullable().default(null),
  categoryId: idSchema.nullable().default(null),
  merchant: z.string().trim().max(120).default(""),
  note: z.string().trim().max(1000).default(""),
  occurredAt: timestampSchema.optional(),
});

async function validateEntry(
  tx: Transaction,
  input: {
    kind: EntryKind;
    fromAccountId: string | null;
    toAccountId: string | null;
    categoryId: string | null;
  },
  previous?: LedgerEntry,
): Promise<string> {
  const problem = validateMovement(input.kind, input.fromAccountId, input.toAccountId);
  if (problem) throw new ActionError("invalid_input", problem);

  const linked = [];
  for (const id of [input.fromAccountId, input.toAccountId]) {
    if (!id) continue;
    const account = await requireAccount(tx, id);
    if (account.archived) throw new ActionError("conflict", `Account ${account.name} is archived`);
    linked.push(account);
  }
  const currency = linked[0]?.currency as string;
  if (linked.some((account) => account.currency !== currency)) {
    throw new ActionError("invalid_input", "Both accounts must use the same currency");
  }

  if (input.categoryId) {
    const keepsOldCategory = previous?.categoryId === input.categoryId && previous.kind === input.kind;
    if (!keepsOldCategory) {
      const category = await requireCategory(tx, input.categoryId);
      if (category.kind !== input.kind) {
        throw new ActionError("invalid_input", "The category does not match the entry kind");
      }
    }
  }
  return currency;
}

async function requireEntry(tx: Transaction, id: string) {
  const entry = await tx
    .select()
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.id, id), isNull(ledgerEntries.deletedAt)))
    .get();
  if (!entry) throw new ActionError("not_found", `Entry ${id} was not found`);
  return entry;
}

async function assertAccountsActive(tx: Transaction, entry: LedgerEntry) {
  for (const id of [entry.fromAccountId, entry.toAccountId]) {
    if (!id) continue;
    const account = await requireAccount(tx, id);
    if (account.archived) throw new ActionError("conflict", `Account ${account.name} is archived`);
  }
}

export const recordEntry = defineWrite({
  name: "finance.record_entry",
  description: "Record income, an expense, a transfer, or a balance adjustment.",
  scope: "finance",
  input: entryFields,
  run: async (ctx, input) => {
    const currency = await validateEntry(ctx.tx, input);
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

export const updateEntry = defineWrite({
  name: "finance.update_entry",
  description: "Replace the details of an existing ledger entry.",
  scope: "finance",
  input: entryFields.extend({ id: idSchema }),
  run: async (ctx, { id, ...input }) => {
    const previous = await requireEntry(ctx.tx, id);
    await assertAccountsActive(ctx.tx, previous);
    const currency = await validateEntry(ctx.tx, input, previous);
    const next: LedgerEntry = {
      ...previous,
      ...input,
      currency,
      occurredAt: input.occurredAt ?? previous.occurredAt,
      updatedAt: ctx.now(),
    };
    await ctx.tx.update(ledgerEntries).set(next).where(eq(ledgerEntries.id, id));
    await ctx.track("ledger_entry", id);
    return next;
  },
});

export const getEntry = defineRead({
  name: "finance.get_entry",
  description: "Get one ledger entry.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const entry = await ctx.db
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.id, input.id), isNull(ledgerEntries.deletedAt)))
      .get();
    if (!entry) throw new ActionError("not_found", `Entry ${input.id} was not found`);
    return entry;
  },
});

export const listEntries = defineRead({
  name: "finance.list_entries",
  description: "List ledger entries, newest first, with optional filters.",
  scope: "finance",
  input: z.object({
    limit: z.number().int().min(1).max(500).default(50),
    offset: z.number().int().min(0).default(0),
    kind: entryKindSchema.optional(),
    accountId: idSchema.optional(),
    categoryId: idSchema.optional(),
    from: timestampSchema.optional(),
    to: timestampSchema.optional(),
    search: z.string().trim().max(100).optional(),
  }),
  run: (ctx, input) => {
    const filters: (SQL | undefined)[] = [isNull(ledgerEntries.deletedAt)];
    if (input.kind) filters.push(eq(ledgerEntries.kind, input.kind));
    if (input.accountId) {
      filters.push(
        or(eq(ledgerEntries.fromAccountId, input.accountId), eq(ledgerEntries.toAccountId, input.accountId)),
      );
    }
    if (input.categoryId) filters.push(eq(ledgerEntries.categoryId, input.categoryId));
    if (input.from !== undefined) filters.push(gte(ledgerEntries.occurredAt, input.from));
    if (input.to !== undefined) filters.push(lt(ledgerEntries.occurredAt, input.to));
    if (input.search) {
      const pattern = `%${input.search.replace(/[%_]/g, "")}%`;
      filters.push(or(like(ledgerEntries.merchant, pattern), like(ledgerEntries.note, pattern)));
    }
    return ctx.db
      .select()
      .from(ledgerEntries)
      .where(and(...filters))
      .orderBy(desc(ledgerEntries.occurredAt), desc(ledgerEntries.createdAt))
      .limit(input.limit)
      .offset(input.offset)
      .all();
  },
});

export const deleteEntry = defineWrite({
  name: "finance.delete_entry",
  description: "Delete a ledger entry. It can be restored later.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const entry = await requireEntry(ctx.tx, input.id);
    await assertAccountsActive(ctx.tx, entry);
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
    await assertAccountsActive(ctx.tx, entry);
    await ctx.tx
      .update(ledgerEntries)
      .set({ deletedAt: null, updatedAt: ctx.now() })
      .where(eq(ledgerEntries.id, entry.id));
    await ctx.track("ledger_entry", entry.id);
    return { id: entry.id };
  },
});
