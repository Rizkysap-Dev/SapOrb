import type { BackupData, SyncEntity } from "@saporb/contracts";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import type { WriteContext } from "../actions/registry";
import {
  accountDetails,
  accounts,
  actionLog,
  billPayments,
  bills,
  budgets,
  categories,
  categoryLimits,
  changeLog,
  chatMessages,
  chatSessions,
  ledgerEntries,
  legacyImports,
  memories,
  profiles,
} from "../db/schema";
import { entityTables } from "../sync/entities";

// Keeps each statement well below SQLite's bound parameter limit.
const CHUNK = 50;

async function insertAll<T extends SQLiteTable>(ctx: WriteContext, table: T, rows: T["$inferInsert"][]) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    await ctx.tx.insert(table).values(rows.slice(i, i + CHUNK));
  }
}

async function trackAll(ctx: WriteContext, entity: string, rows: readonly { id: string }[]) {
  const changedAt = ctx.now();
  await insertAll(
    ctx,
    changeLog,
    rows.map((row) => ({ entity, entityId: row.id, changedAt })),
  );
}

/** Growth tables in dependency order, keyed by their place in a backup. */
export const GROWTH_TABLES = {
  subjects: "subject",
  learningModules: "learning_module",
  missions: "mission",
  missionSteps: "mission_step",
  agendaItems: "agenda_item",
  templateActivities: "template_activity",
  notes: "note",
  focusSessions: "focus_session",
  xpEvents: "xp_event",
} as const satisfies Partial<Record<keyof BackupData, SyncEntity>>;

type FinanceData = Pick<
  BackupData,
  | "accounts"
  | "categories"
  | "ledgerEntries"
  | "budgets"
  | "categoryLimits"
  | "accountDetails"
  | "bills"
  | "billPayments"
  | "legacyImports"
>;

/** Replaces all finance records. */
export async function replaceFinance(ctx: WriteContext, data: FinanceData): Promise<void> {
  await ctx.tx.delete(billPayments);
  await ctx.tx.delete(bills);
  await ctx.tx.delete(accountDetails);
  await ctx.tx.delete(legacyImports);
  await ctx.tx.delete(categoryLimits);
  await ctx.tx.delete(ledgerEntries);
  await ctx.tx.delete(budgets);
  await ctx.tx.delete(categories);
  await ctx.tx.delete(accounts);

  await insertAll(ctx, accounts, data.accounts);
  await insertAll(ctx, categories, data.categories);
  await insertAll(ctx, ledgerEntries, data.ledgerEntries);
  await insertAll(ctx, budgets, data.budgets);
  await insertAll(ctx, categoryLimits, data.categoryLimits);
  await insertAll(ctx, accountDetails, data.accountDetails);
  await insertAll(ctx, bills, data.bills);
  await insertAll(ctx, billPayments, data.billPayments);
  await insertAll(ctx, legacyImports, data.legacyImports);

  await trackAll(ctx, "account", data.accounts);
  await trackAll(ctx, "category", data.categories);
  await trackAll(ctx, "ledger_entry", data.ledgerEntries);
  await trackAll(ctx, "budget", data.budgets);
  await trackAll(ctx, "category_limit", data.categoryLimits);
  await trackAll(ctx, "account_detail", data.accountDetails);
  await trackAll(ctx, "bill", data.bills);
  await trackAll(ctx, "bill_payment", data.billPayments);
  await trackAll(ctx, "legacy_import", data.legacyImports);
}

/** Replaces every user record with the contents of a backup. */
export async function replaceAll(ctx: WriteContext, data: BackupData): Promise<void> {
  await ctx.tx.delete(changeLog);
  await ctx.tx.delete(actionLog);
  await ctx.tx.delete(profiles);
  await ctx.tx.insert(profiles).values(data.profile);
  await ctx.track("profile", data.profile.id);
  await replaceFinance(ctx, data);
  await ctx.tx.delete(chatMessages);
  await ctx.tx.delete(chatSessions);
  await insertAll(ctx, chatSessions, data.chatSessions);
  await insertAll(ctx, chatMessages, data.chatMessages);
  await trackAll(ctx, "chat_session", data.chatSessions);
  await trackAll(ctx, "chat_message", data.chatMessages);
  await ctx.tx.delete(memories);
  await insertAll(ctx, memories, data.memories);
  await trackAll(ctx, "memory", data.memories);
  const growth = Object.entries(GROWTH_TABLES) as [keyof typeof GROWTH_TABLES, SyncEntity][];
  for (const [, entity] of [...growth].reverse()) await ctx.tx.delete(entityTables[entity]);
  for (const [key, entity] of growth) {
    await insertAll(ctx, entityTables[entity] as SQLiteTable, data[key] as never[]);
    await trackAll(ctx, entity, data[key]);
  }
}
