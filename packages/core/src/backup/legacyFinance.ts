import type { Account, InvestmentType } from "@saporb/contracts";
import { and, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { findProfile } from "../actions/helpers";
import type { WriteContext } from "../actions/registry";
import { accounts, categories, ledgerEntries, legacyImports } from "../db/schema";
import { nextOccurrence } from "../finance/assets";
import { daysInMonth } from "../finance/calendar";
import { writeDetail } from "../finance/posting";
import { dateKey, formatDateKey, parseDateKey } from "../growth/calendar";
import { createRecord, patchRecord } from "../growth/records";
import { toMinorUnits } from "../money";
import { readEntity } from "../sync/entities";
import { legacyCategoryKey } from "./prototype";

const SECTIONS = ["vaults", "goals", "investments", "debts", "recurringBills"] as const;

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");
const number = z
  .number()
  .nullish()
  .transform((value) => value ?? 0);
const date = z.union([z.string(), z.number()]).nullish();

const vault = z.object({ lastSweepDate: date });
const goal = z.object({ targetAmount: number, deadline: date });
const investment = z.object({ type: text, principalAmount: number });
const debt = z.object({ amount: number, note: text });
const bill = z.object({
  name: text,
  amount: number,
  category: text,
  walletName: text,
  dayOfMonth: number,
  isAutoDeduct: z.boolean().nullish(),
  lastPaidMonthKey: text,
});

const INVESTMENTS: Record<string, InvestmentType> = {
  saham: "stocks",
  stocks: "stocks",
  "reksa dana": "funds",
  "mutual funds": "funds",
  crypto: "crypto",
  emas: "gold",
  gold: "gold",
  deposito: "deposit",
  deposit: "deposit",
};

function time(value: string | number | null | undefined, fallback: number): number {
  if (value == null) return fallback;
  const parsed = typeof value === "number" ? 978_307_200_000 + value * 1000 : Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
}

/** Moves preserved prototype finance details into the finance tables. */
export async function importLegacyFinance(ctx: WriteContext): Promise<number> {
  const rows = await ctx.tx
    .select()
    .from(legacyImports)
    .where(and(inArray(legacyImports.section, [...SECTIONS]), isNull(legacyImports.deletedAt)));
  if (!rows.length) return 0;
  const profile = await findProfile(ctx.tx);
  if (!profile) return 0;
  const now = ctx.now();
  const today = dateKey(now, profile.timeZone);
  const money = (value: number) => {
    try {
      return Math.max(0, toMinorUnits(value, profile.currency));
    } catch {
      return 0;
    }
  };
  const all = await ctx.tx.select().from(accounts).where(isNull(accounts.deletedAt));
  const tier = (subtype: string) => all.find((row) => row.kind === "vault" && row.subtype === subtype);
  const kinds = await ctx.tx.select().from(categories).where(isNull(categories.deletedAt));
  let imported = 0;

  for (const row of rows) {
    let payload: unknown;
    try {
      payload = JSON.parse(row.payload);
    } catch {
      continue;
    }
    const account = row.accountId
      ? ((await readEntity(ctx.tx, "account", row.accountId)) as Account | null)
      : null;

    if (row.section === "recurringBills") {
      const parsed = bill.safeParse(payload);
      if (!parsed.success) continue;
      const item = parsed.data;
      const wallets = all.filter((entry) => entry.kind === "wallet" && !entry.archived);
      const wallet = wallets.find((entry) => entry.name === item.walletName.trim()) ?? wallets[0];
      const amount = money(item.amount);
      if (!wallet) continue;
      if (amount > 0) {
        const current = parseDateKey(today);
        const day = Math.min(31, Math.max(1, Math.round(item.dayOfMonth) || 1));
        // Anchor in a 31-day month so the chosen day survives shorter months.
        const anchor = formatDateKey({ year: current.year - 1, month: 1, day });
        const thisMonth = formatDateKey({ ...current, day: Math.min(day, daysInMonth(current)) });
        const paid = item.lastPaidMonthKey === today.slice(0, 7);
        const nextDue = paid ? nextOccurrence(anchor, "monthly", thisMonth) : thisMonth;
        const key = legacyCategoryKey(item.category);
        const category = kinds.find(
          (entry) =>
            entry.kind === "expense" &&
            (key ? entry.key === key : entry.name?.toLowerCase() === item.category.trim().toLowerCase()),
        );
        await createRecord(ctx, "bill", {
          name: item.name.trim().slice(0, 60).trim() || (profile.language === "id" ? "Tagihan" : "Bill"),
          amount,
          currency: profile.currency,
          accountId: wallet.id,
          categoryId: category?.id ?? null,
          frequency: "monthly",
          anchorDate: anchor,
          nextDue,
          autoPay: item.isAutoDeduct ?? false,
          remind: true,
          active: true,
        });
      }
    } else if (account && account.deletedAt === null) {
      if (row.section === "vaults") {
        const parsed = vault.safeParse(payload);
        if (!parsed.success) continue;
        const lastSweep = dateKey(time(parsed.data.lastSweepDate, now), profile.timeZone);
        const next =
          account.subtype === "monthly"
            ? tier("yearly")
            : account.subtype === "yearly"
              ? tier("permanent")
              : undefined;
        await writeDetail(
          ctx,
          account.id,
          next
            ? {
                sweepToId: next.id,
                sweepEvery: account.subtype === "monthly" ? "monthly" : "yearly",
                lastSweep,
              }
            : {},
        );
      } else if (row.section === "goals") {
        const parsed = goal.safeParse(payload);
        if (!parsed.success) continue;
        await writeDetail(ctx, account.id, {
          targetAmount: money(parsed.data.targetAmount) || null,
          deadline:
            parsed.data.deadline == null ? null : dateKey(time(parsed.data.deadline, now), profile.timeZone),
        });
      } else if (row.section === "investments") {
        const parsed = investment.safeParse(payload);
        if (!parsed.success) continue;
        const entries = await ctx.tx.select({ createdAt: ledgerEntries.createdAt }).from(ledgerEntries);
        const basisAt = entries.reduce((max, entry) => Math.max(max, entry.createdAt), 0);
        await writeDetail(ctx, account.id, { basis: money(parsed.data.principalAmount), basisAt });
        await patchRecord(ctx, "account", account, {
          subtype: INVESTMENTS[parsed.data.type.trim().toLowerCase()] ?? "other",
        });
      } else {
        const parsed = debt.safeParse(payload);
        if (!parsed.success) continue;
        await writeDetail(ctx, account.id, {
          targetAmount: money(parsed.data.amount) || null,
          note: parsed.data.note.trim().slice(0, 500),
        });
      }
    }
    await patchRecord(ctx, "legacy_import", { ...row, deletedAt: now }, { payload: "null" });
    imported++;
  }
  return imported;
}
