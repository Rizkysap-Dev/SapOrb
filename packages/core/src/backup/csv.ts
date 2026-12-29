import type { Account, Category, EntryKind, LedgerEntry } from "@saporb/contracts";
import { wallClock } from "../finance/calendar";
import { currencyDigits } from "../money";

export const CSV_COLUMNS = [
  "date",
  "time",
  "type",
  "category",
  "amount",
  "currency",
  "from",
  "to",
  "merchant",
  "note",
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

export interface CsvLabels {
  columns: Record<CsvColumn, string>;
  kinds: Record<EntryKind, string>;
  categories: Record<string, string>;
}

const DEFAULT_LABELS: CsvLabels = {
  columns: Object.fromEntries(CSV_COLUMNS.map((column) => [column, column])) as CsvLabels["columns"],
  kinds: { income: "income", expense: "expense", transfer: "transfer", adjustment: "adjustment" },
  categories: {},
};

/** Quotes a cell and stops spreadsheet apps from running it as a formula. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Formats minor units as a plain decimal number. */
export function plainAmount(minor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const sign = minor < 0 ? "-" : "";
  const raw = String(Math.abs(minor)).padStart(digits + 1, "0");
  if (digits === 0) return sign + raw;
  return `${sign}${raw.slice(0, -digits)}.${raw.slice(-digits)}`;
}

const pad = (value: number) => String(value).padStart(2, "0");

export function entriesToCsv(
  entries: readonly LedgerEntry[],
  accounts: readonly Pick<Account, "id" | "name">[],
  categories: readonly Pick<Category, "id" | "key" | "name">[],
  timeZone: string,
  labels: CsvLabels = DEFAULT_LABELS,
): string {
  const accountName = new Map(accounts.map((account) => [account.id, account.name]));
  const categoryName = new Map(
    categories.map((category) => [
      category.id,
      category.name || (category.key ? (labels.categories[category.key] ?? category.key) : ""),
    ]),
  );
  const name = (map: Map<string, string>, id: string | null) => (id ? (map.get(id) ?? "") : "");

  const lines = [CSV_COLUMNS.map((column) => csvCell(labels.columns[column])).join(",")];
  const sorted = entries
    .filter((entry) => entry.deletedAt === null)
    .sort((a, b) => b.occurredAt - a.occurredAt);
  for (const entry of sorted) {
    const at = wallClock(entry.occurredAt, timeZone);
    const outgoing = entry.kind !== "transfer" && entry.fromAccountId !== null;
    lines.push(
      [
        `${at.year}-${pad(at.month)}-${pad(at.day)}`,
        `${pad(at.hour)}:${pad(at.minute)}`,
        csvCell(labels.kinds[entry.kind]),
        csvCell(name(categoryName, entry.categoryId)),
        plainAmount(outgoing ? -entry.amount : entry.amount, entry.currency),
        entry.currency,
        csvCell(name(accountName, entry.fromAccountId)),
        csvCell(name(accountName, entry.toAccountId)),
        csvCell(entry.merchant),
        csvCell(entry.note),
      ].join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
