import type { LedgerEntry } from "@saporb/contracts";
import { addDays, addMonths, calendarDay, daysInMonth, startOfDay } from "./calendar";

export type FlowEntry = Pick<LedgerEntry, "kind" | "amount" | "occurredAt" | "categoryId">;

export const CHART_PERIODS = ["week", "month", "year"] as const;
export type ChartPeriod = (typeof CHART_PERIODS)[number];

export interface ChartBucket {
  start: number;
  end: number;
  amount: number;
}

export function sumFlow(
  entries: readonly FlowEntry[],
  kind: "income" | "expense",
  start: number,
  end: number,
) {
  let total = 0;
  for (const entry of entries) {
    if (entry.kind === kind && entry.occurredAt >= start && entry.occurredAt < end) total += entry.amount;
  }
  return total;
}

export function spendingByCategory(entries: readonly FlowEntry[], start: number, end: number) {
  const totals = new Map<string | null, number>();
  for (const entry of entries) {
    if (entry.kind !== "expense" || entry.occurredAt < start || entry.occurredAt >= end) continue;
    totals.set(entry.categoryId, (totals.get(entry.categoryId) ?? 0) + entry.amount);
  }
  return [...totals]
    .map(([categoryId, amount]) => ({ categoryId, amount }))
    .sort((a, b) => b.amount - a.amount);
}

/** Ten contiguous expense buckets ending with the current period. */
export function chartBuckets(
  entries: readonly FlowEntry[],
  period: ChartPeriod,
  now: number,
  timeZone: string,
): ChartBucket[] {
  const today = calendarDay(now, timeZone);
  const buckets: ChartBucket[] = [];
  for (let offset = 9; offset >= 0; offset--) {
    let start: number;
    let end: number;
    if (period === "year") {
      start = startOfDay(addMonths(today, -offset), timeZone);
      end = startOfDay(addMonths(today, -offset + 1), timeZone);
    } else {
      const span = period === "week" ? 1 : 3;
      const last = addDays(today, -offset * span);
      start = startOfDay(addDays(last, 1 - span), timeZone);
      end = startOfDay(addDays(last, 1), timeZone);
    }
    buckets.push({ start, end, amount: sumFlow(entries, "expense", start, end) });
  }
  return buckets;
}

export type ForecastStatus = "safe" | "caution" | "critical";

export interface Forecast {
  monthlyIncome: number;
  monthlyExpense: number;
  dailyBurn: number;
  /** Null when there is no spending to project from. */
  runwayDays: number | null;
  projectedExpense: number;
  budgetLimit: number | null;
  status: ForecastStatus;
}

export function forecastCashFlow(
  entries: readonly FlowEntry[],
  liquid: number,
  budgetLimit: number | null,
  now: number,
  timeZone: string,
): Forecast {
  const today = calendarDay(now, timeZone);
  const monthStart = startOfDay({ ...today, day: 1 }, timeZone);
  const tomorrow = startOfDay(addDays(today, 1), timeZone);
  const thirtyDaysAgo = startOfDay(addDays(today, -29), timeZone);

  const monthlyIncome = sumFlow(entries, "income", monthStart, tomorrow);
  const monthlyExpense = sumFlow(entries, "expense", monthStart, tomorrow);
  const monthRate = monthlyExpense / today.day;
  const rollingRate = sumFlow(entries, "expense", thirtyDaysAgo, tomorrow) / 30;

  let rate = monthRate > 0 ? monthRate : rollingRate;
  if (today.day < 5 && rollingRate > 0) rate = (monthRate + rollingRate) / 2;

  const remainingDays = daysInMonth(today) - today.day;
  const remainingExpense = rate * remainingDays;
  const projectedExpense = Math.round(monthlyExpense + remainingExpense);
  const runwayDays = rate > 0 ? Math.max(0, Math.min(999, Math.floor(liquid / rate))) : null;

  let status: ForecastStatus = "safe";
  if (runwayDays !== null && (runwayDays < 14 || liquid < remainingExpense)) status = "critical";
  else if (budgetLimit && projectedExpense > budgetLimit)
    status = monthlyExpense > budgetLimit ? "critical" : "caution";
  else if (
    (runwayDays !== null && runwayDays < 30) ||
    (monthlyIncome > 0 && projectedExpense > monthlyIncome * 0.9)
  )
    status = "caution";

  return {
    monthlyIncome,
    monthlyExpense,
    dailyBurn: Math.round(rate),
    runwayDays,
    projectedExpense,
    budgetLimit,
    status,
  };
}
