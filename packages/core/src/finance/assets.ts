import type { Bill, BillFrequency, LedgerEntry, SweepPeriod } from "@saporb/contracts";
import { daysBetween, formatDateKey, parseDateKey, shiftDateKey } from "../growth/calendar";
import { addMonths, daysInMonth } from "./calendar";

type Entry = Pick<
  LedgerEntry,
  "kind" | "amount" | "fromAccountId" | "toAccountId" | "occurredAt" | "createdAt"
>;

const chronological = (a: Entry, b: Entry) => a.occurredAt - b.occurredAt || a.createdAt - b.createdAt;

export interface Valuation {
  at: number;
  value: number;
  change: number;
}

/**
 * Replays an investment's entries. Money moved in adds to the cost basis, money moved out
 * removes a proportional share of it, and adjustments are changes in market value.
 */
export function replayInvestment(
  accountId: string,
  entries: readonly Entry[],
  snapshot?: { basis: number | null; basisAt: number | null },
) {
  const sorted = [...entries].sort(chronological);
  const delta = (entry: Entry) => (entry.toAccountId === accountId ? entry.amount : -entry.amount);
  let value = 0;
  let basis = 0;
  let pending = sorted;
  if (snapshot?.basis != null && snapshot.basisAt != null) {
    const cutoff = snapshot.basisAt;
    // Entries created at or before the cutoff are covered by the snapshot.
    for (const entry of sorted) if (entry.createdAt <= cutoff) value += delta(entry);
    basis = snapshot.basis;
    pending = sorted.filter((entry) => entry.createdAt > cutoff);
  }
  for (const entry of pending) {
    const change = delta(entry);
    if (entry.kind !== "adjustment") {
      if (change > 0) basis += change;
      else if (value > 0) basis -= Math.round((basis * Math.min(-change, value)) / value);
      else basis = 0;
    }
    value += change;
    if (value <= 0) basis = 0;
  }

  const history: Valuation[] = [];
  let running = 0;
  for (const entry of sorted) {
    running += delta(entry);
    if (entry.kind === "adjustment")
      history.push({ at: entry.occurredAt, value: running, change: delta(entry) });
  }
  const gain = value - basis;
  return { value, basis, gain, roi: basis > 0 ? gain / basis : 0, history: history.reverse() };
}

/** Total value of several accounts over time, sampled at the latest changes. */
export function valueSeries(
  accountIds: ReadonlySet<string>,
  entries: readonly Entry[],
  points = 30,
): { at: number; value: number }[] {
  const series: { at: number; value: number }[] = [];
  let total = 0;
  for (const entry of [...entries].sort(chronological)) {
    if (entry.toAccountId && accountIds.has(entry.toAccountId)) total += entry.amount;
    if (entry.fromAccountId && accountIds.has(entry.fromAccountId)) total -= entry.amount;
    series.push({ at: entry.occurredAt, value: total });
  }
  if (series.length <= points) return series;
  return Array.from(
    { length: points },
    (_, i) =>
      series[Math.round((i * (series.length - 1)) / (points - 1))] as {
        at: number;
        value: number;
      },
  );
}

export function debtTotals(
  accountId: string,
  lent: boolean,
  entries: readonly Entry[],
  recorded: number | null,
) {
  let principal = 0;
  let balance = 0;
  for (const entry of entries) {
    const change = entry.toAccountId === accountId ? entry.amount : -entry.amount;
    balance += change;
    const increase = lent ? change : -change;
    if (increase > 0) principal += increase;
  }
  const remaining = Math.max(0, lent ? balance : -balance);
  const original = Math.max(recorded ?? principal, remaining);
  return { original, remaining, paid: original - remaining };
}

export function sweepDue(period: SweepPeriod, lastSweep: string, today: string): boolean {
  const length = period === "monthly" ? 7 : 4;
  return today.slice(0, length) > lastSweep.slice(0, length);
}

/** Orders vaults so money flows from upstream vaults first. */
export function sweepOrder<T extends { id: string; sweepToId: string | null }>(vaults: readonly T[]): T[] {
  const depth = (vault: T) => {
    let count = 0;
    let current: T | undefined = vault;
    while (current?.sweepToId && count <= vaults.length) {
      const next: string = current.sweepToId;
      current = vaults.find((item) => item.id === next);
      count++;
    }
    return count;
  };
  return [...vaults].sort((a, b) => depth(b) - depth(a));
}

export function createsSweepLoop(
  vaults: readonly { id: string; sweepToId: string | null }[],
  from: string,
  to: string,
): boolean {
  const seen = new Set([from]);
  let current: string | null = to;
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    const id: string = current;
    current = vaults.find((vault) => vault.id === id)?.sweepToId ?? null;
  }
  return false;
}

function monthsAfter(anchor: string, months: number): string {
  const start = parseDateKey(anchor);
  const target = addMonths(start, months);
  return formatDateKey({ ...target, day: Math.min(start.day, daysInMonth(target)) });
}

/** The first occurrence of a schedule after `date`. */
export function nextOccurrence(anchor: string, frequency: BillFrequency, date: string): string {
  if (date < anchor) return anchor;
  if (frequency === "weekly") {
    const weeks = Math.floor(daysBetween(anchor, date) / 7) + 1;
    return shiftDateKey(anchor, weeks * 7);
  }
  const step = frequency === "monthly" ? 1 : 12;
  const a = parseDateKey(anchor);
  const d = parseDateKey(date);
  let months = Math.floor(((d.year - a.year) * 12 + d.month - a.month) / step) * step;
  while (monthsAfter(anchor, months) <= date) months += step;
  return monthsAfter(anchor, months);
}

/** Occurrences from the bill's next due date through `until`. */
export function occurrencesUntil(
  bill: Pick<Bill, "anchorDate" | "frequency" | "nextDue">,
  until: string,
  limit = 60,
): string[] {
  const dates: string[] = [];
  for (let date = bill.nextDue; date <= until && dates.length < limit; ) {
    dates.push(date);
    date = nextOccurrence(bill.anchorDate, bill.frequency, date);
  }
  return dates;
}

export function monthlyEquivalent(bill: Pick<Bill, "amount" | "frequency">): number {
  if (bill.frequency === "weekly") return Math.round((bill.amount * 52) / 12);
  if (bill.frequency === "yearly") return Math.round(bill.amount / 12);
  return bill.amount;
}
