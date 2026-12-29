import { and, gte, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import type { Orm } from "../db/database";
import { accounts, budgets, categoryLimits, ledgerEntries } from "../db/schema";
import { addDays, calendarDay, monthRange, startOfDay } from "../finance/calendar";
import { summarize } from "../finance/ledger";
import { CHART_PERIODS, chartBuckets, forecastCashFlow, spendingByCategory } from "../finance/reports";
import { loadBalances, requireProfile } from "./helpers";
import { defineRead } from "./registry";

function flowBetween(db: Orm, start: number, end: number) {
  return db
    .select({
      kind: ledgerEntries.kind,
      amount: ledgerEntries.amount,
      occurredAt: ledgerEntries.occurredAt,
      categoryId: ledgerEntries.categoryId,
    })
    .from(ledgerEntries)
    .where(
      and(
        isNull(ledgerEntries.deletedAt),
        inArray(ledgerEntries.kind, ["income", "expense"]),
        gte(ledgerEntries.occurredAt, start),
        lt(ledgerEntries.occurredAt, end),
      ),
    )
    .all();
}

export const getOverview = defineRead({
  name: "finance.overview",
  description: "Get balances, this month's cash flow, the forecast, and budget progress.",
  scope: "finance",
  input: z.object({}),
  run: async (ctx) => {
    const profile = await requireProfile(ctx.db);
    const now = ctx.now();
    const rows = await ctx.db.select().from(accounts).where(isNull(accounts.deletedAt));
    const balances = await loadBalances(ctx.db);
    const summary = summarize(rows, balances);

    const month = monthRange(now, profile.timeZone);
    const lookback = startOfDay(addDays(calendarDay(now, profile.timeZone), -29), profile.timeZone);
    const flow = await flowBetween(ctx.db, Math.min(month.start, lookback), month.end);

    const scenarios = await ctx.db.select().from(budgets).where(isNull(budgets.deletedAt));
    const activeBudget = scenarios.find((budget) => budget.active) ?? null;
    const limits = await ctx.db.select().from(categoryLimits).where(isNull(categoryLimits.deletedAt));
    const spending = spendingByCategory(flow, month.start, month.end);
    const spentBy = new Map(spending.map((item) => [item.categoryId, item.amount]));

    return {
      ...summary,
      forecast: forecastCashFlow(
        flow,
        summary.liquid,
        activeBudget?.monthlyLimit ?? null,
        now,
        profile.timeZone,
      ),
      activeBudget,
      spending,
      limits: limits.map((limit) => ({ ...limit, spent: spentBy.get(limit.categoryId) ?? 0 })),
    };
  },
});

export const getSpendingChart = defineRead({
  name: "finance.spending_chart",
  description: "Get ten buckets of spending for the selected period.",
  scope: "finance",
  input: z.object({ period: z.enum(CHART_PERIODS).default("month") }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.db);
    const now = ctx.now();
    const empty = chartBuckets([], input.period, now, profile.timeZone);
    const start = empty[0]?.start ?? now;
    const end = empty[empty.length - 1]?.end ?? now;
    return chartBuckets(await flowBetween(ctx.db, start, end), input.period, now, profile.timeZone);
  },
});
