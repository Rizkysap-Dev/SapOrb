import type {
  Account,
  AccountKind,
  Budget,
  Category,
  CategoryKind,
  EntryKind,
  LedgerEntry,
  LegacyImport,
  WalletType,
} from "@saporb/contracts";
import { z } from "zod";
import type { Runtime } from "../actions/registry";
import { DEFAULT_CATEGORIES } from "../finance/defaults";
import { computeBalances } from "../finance/ledger";
import { toMinorUnits } from "../money";
import { BackupError } from "./errors";

/** The original iOS prototype stored every amount in rupiah. */
export const PROTOTYPE_CURRENCY = "IDR";

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");
const amount = z
  .number()
  .finite()
  .nullish()
  .transform((value) => value ?? 0);
const flag = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false);
const date = z.union([z.string(), z.number()]).nullish();
const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((value) => value ?? []);

const prototypeSchema = z.looseObject({
  exportedAt: date,
  appVersion: text,
  wallets: z.array(z.looseObject({ name: text, type: text, balance: amount, isCredit: flag })),
  transactions: z.array(
    z.looseObject({
      amount,
      type: text,
      category: text,
      source: text,
      destination: text,
      platform: text,
      timestamp: date,
      note: text,
    }),
  ),
  vaults: list(z.looseObject({ type: text, amount })),
  goals: list(z.looseObject({ name: text, currentAmount: amount })),
  investments: list(z.looseObject({ name: text, type: text, currentAmount: amount })),
  debts: list(
    z.looseObject({
      personName: text,
      amount,
      type: text,
      isPaid: flag,
      payments: list(z.looseObject({ amount })),
    }),
  ),
  budgetProfiles: list(z.looseObject({ name: text, monthlyLimit: amount, isActive: flag, notes: text })),
});

export type PrototypeBackup = z.output<typeof prototypeSchema>;

const LEGACY_SECTIONS = [
  "notes",
  "subjects",
  "missions",
  "dailyActivities",
  "projects",
  "chatSessions",
  "focusActivities",
  "recurringBills",
] as const;

export function isPrototypeBackup(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.format === undefined &&
    Array.isArray(record.wallets) &&
    Array.isArray(record.transactions) &&
    ("appVersion" in record || "exportedAt" in record)
  );
}

export function parsePrototypeBackup(value: unknown): PrototypeBackup {
  const parsed = prototypeSchema.safeParse(value);
  if (!parsed.success) throw new BackupError("invalid_data", parsed.error.message);
  return parsed.data;
}

const APPLE_EPOCH = 978_307_200_000;

function toTimestamp(value: string | number | null | undefined, fallback: number): number {
  if (value === null || value === undefined) return fallback;
  const parsed = typeof value === "number" ? APPLE_EPOCH + value * 1000 : Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max).trim();
}

const CATEGORY_KEYS: Record<string, string> = {
  "food & drinks": "food",
  "makanan & minuman": "food",
  transport: "transport",
  transportasi: "transport",
  "parking & tolls": "transport",
  "parkir & tol": "transport",
  shopping: "shopping",
  belanja: "shopping",
  bills: "bills",
  tagihan: "bills",
  entertainment: "entertainment",
  hiburan: "entertainment",
  "admin fee": "fees",
  "biaya admin": "fees",
  subscription: "subscription",
  langganan: "subscription",
  charity: "charity",
  "sedekah / sosial": "charity",
  salary: "salary",
  gaji: "salary",
  freelance: "freelance",
  "kerja lepas": "freelance",
  gifts: "gifts",
  hadiah: "gifts",
};

const OTHER_CATEGORIES = new Set(["", "others", "other", "lainnya"]);

/** The built-in category key for a prototype category name. */
export function legacyCategoryKey(name: string): string | undefined {
  const normalized = name.trim().toLowerCase();
  return OTHER_CATEGORIES.has(normalized) ? "other_expense" : CATEGORY_KEYS[normalized];
}

const VAULT_TYPES: Record<string, "monthly" | "yearly" | "permanent"> = {
  bulanan: "monthly",
  tahunan: "yearly",
  abadi: "permanent",
};

function walletType(type: string, isCredit: boolean): WalletType {
  const value = type.toLowerCase();
  if (isCredit || value.includes("credit")) return "credit_card";
  if (value.includes("e-wallet") || value.includes("ewallet")) return "e_wallet";
  if (value === "cash" || value === "tunai") return "cash";
  return "bank";
}

export interface PrototypeLabels {
  monthlyVault: string;
  yearlyVault: string;
  permanentVault: string;
  unknownAccount: string;
  budget: string;
}

export const DEFAULT_PROTOTYPE_LABELS: PrototypeLabels = {
  monthlyVault: "Monthly vault",
  yearlyVault: "Yearly vault",
  permanentVault: "Permanent vault",
  unknownAccount: "Unassigned",
  budget: "Budget",
};

export interface PrototypeImport {
  accounts: Account[];
  categories: Category[];
  ledgerEntries: LedgerEntry[];
  budgets: Budget[];
  legacyImports: LegacyImport[];
  skipped: number;
}

export interface PrototypeSummary {
  exportedAt: number | null;
  accounts: number;
  entries: number;
  budgets: number;
  growth: number;
  preserved: number;
}

function legacySections(backup: PrototypeBackup): [string, unknown][] {
  const record = backup as Record<string, unknown>;
  const sections: [string, unknown][] = [];
  for (const section of LEGACY_SECTIONS) {
    const value = record[section];
    if (Array.isArray(value) && value.length > 0) sections.push([section, value]);
  }
  const growth = record.growthProfile ?? {
    currentXP: record.currentXP ?? 0,
    currentStreak: record.currentStreak ?? 0,
  };
  sections.push(["growthProfile", growth]);
  return sections;
}

const GROWTH_SECTIONS: readonly string[] = [
  "notes",
  "subjects",
  "missions",
  "dailyActivities",
  "focusActivities",
];

function countSections(record: Record<string, unknown>, sections: readonly string[]): number {
  return sections.reduce((total, section) => {
    const value = record[section];
    return total + (Array.isArray(value) ? value.length : 0);
  }, 0);
}

export function summarizePrototype(backup: PrototypeBackup): PrototypeSummary {
  const record = backup as Record<string, unknown>;
  return {
    exportedAt: backup.exportedAt == null ? null : toTimestamp(backup.exportedAt, 0) || null,
    accounts:
      backup.wallets.length +
      backup.vaults.length +
      backup.goals.length +
      backup.investments.length +
      backup.debts.length,
    entries: backup.transactions.length,
    budgets: backup.budgetProfiles.length,
    growth: countSections(record, GROWTH_SECTIONS),
    preserved: countSections(record, ["projects"]),
  };
}

/** Converts a SapDevNexus backup into SapOrb records. */
export function convertPrototype(
  backup: PrototypeBackup,
  currency: string,
  runtime: Runtime,
  labels: PrototypeLabels = DEFAULT_PROTOTYPE_LABELS,
): PrototypeImport {
  const now = runtime.now();
  const exportedAt = toTimestamp(backup.exportedAt, now);
  const fields = () => ({ id: runtime.newId(), createdAt: now, updatedAt: now, deletedAt: null });
  const money = (value: number) => {
    try {
      return toMinorUnits(value, currency);
    } catch {
      throw new BackupError("invalid_data", "An amount is out of range");
    }
  };

  const accounts: Account[] = [];
  const entries: LedgerEntry[] = [];
  const legacyImports: LegacyImport[] = [];
  const targets = new Map<string, number>();

  const addAccount = (kind: AccountKind, name: string, subtype: string | null, target: number) => {
    const account: Account = {
      ...fields(),
      kind,
      name: clip(name, 60) || labels.unknownAccount,
      subtype: subtype ? clip(subtype, 40) || null : null,
      currency,
      archived: false,
    };
    accounts.push(account);
    targets.set(account.id, target);
    return account;
  };
  const preserve = (section: string, payload: unknown, accountId: string | null = null) => {
    legacyImports.push({
      ...fields(),
      source: "sapdevnexus",
      section,
      accountId,
      payload: JSON.stringify(payload),
    });
  };
  const addEntry = (
    kind: EntryKind,
    value: number,
    from: Account | null,
    to: Account | null,
    details: Partial<Pick<LedgerEntry, "categoryId" | "merchant" | "note" | "occurredAt">> = {},
  ) => {
    entries.push({
      ...fields(),
      kind,
      amount: value,
      currency,
      fromAccountId: from?.id ?? null,
      toAccountId: to?.id ?? null,
      categoryId: details.categoryId ?? null,
      merchant: clip(details.merchant ?? "", 120),
      note: clip(details.note ?? "", 1000),
      occurredAt: details.occurredAt ?? exportedAt,
    });
  };
  const adjust = (account: Account, delta: number, occurredAt: number) => {
    if (delta === 0) return;
    addEntry("adjustment", Math.abs(delta), delta < 0 ? account : null, delta > 0 ? account : null, {
      occurredAt,
    });
  };

  const categories: Category[] = DEFAULT_CATEGORIES.map((category) => ({
    ...fields(),
    ...category,
    name: null,
  }));
  const categoryFor = (name: string, kind: CategoryKind): string => {
    const normalized = name.trim().toLowerCase();
    const key = OTHER_CATEGORIES.has(normalized) ? `other_${kind}` : CATEGORY_KEYS[normalized];
    const builtIn = key && categories.find((category) => category.key === key && category.kind === kind);
    if (builtIn) return builtIn.id;
    const custom = categories.find(
      (category) => category.kind === kind && category.name?.toLowerCase() === clip(name, 60).toLowerCase(),
    );
    if (custom) return custom.id;
    const created: Category = { ...fields(), kind, key: null, name: clip(name, 60), icon: "tag" };
    categories.push(created);
    return created.id;
  };

  const timestamps = backup.transactions.map((tx) => toTimestamp(tx.timestamp, exportedAt));
  const earliest = timestamps.reduce((min, value) => Math.min(min, value), exportedAt);

  // Wallets are matched by exact name, as the prototype did.
  const wallets = new Map<string, Account>();
  for (const wallet of backup.wallets) {
    const account = addAccount("wallet", wallet.name, walletType(wallet.type, wallet.isCredit), 0);
    if (!wallets.has(wallet.name)) wallets.set(wallet.name, account);
    const opening = money(wallet.balance);
    adjust(account, opening, earliest);
    targets.set(account.id, opening);
  }
  const bump = (name: string, delta: number) => {
    const wallet = wallets.get(name);
    if (wallet) targets.set(wallet.id, (targets.get(wallet.id) ?? 0) + delta);
  };

  const vaults = new Map<string, Account>();
  const goals = new Map<string, Account>();
  const investments = new Map<string, Account>();
  const debts = new Map<string, Account>();
  const remember = (map: Map<string, Account>, name: string, account: Account) => {
    const key = name.trim().toLowerCase();
    if (!map.has(key)) map.set(key, account);
  };

  for (const vault of backup.vaults) {
    const type = VAULT_TYPES[vault.type.trim().toLowerCase()];
    const name = type ? labels[`${type}Vault`] : vault.type;
    const account = addAccount("vault", name, type ?? vault.type, money(vault.amount));
    remember(vaults, vault.type, account);
    preserve("vaults", vault, account.id);
  }
  for (const goal of backup.goals) {
    const account = addAccount("goal", goal.name, null, money(goal.currentAmount));
    remember(goals, goal.name, account);
    preserve("goals", goal, account.id);
  }
  for (const investment of backup.investments) {
    const account = addAccount(
      "investment",
      investment.name,
      investment.type,
      money(investment.currentAmount),
    );
    remember(investments, investment.name, account);
    preserve("investments", investment, account.id);
  }
  for (const debt of backup.debts) {
    const paid = debt.payments.reduce((total, payment) => total + payment.amount, 0);
    const remaining = debt.isPaid ? 0 : money(Math.max(0, debt.amount - paid));
    const lent = debt.type === "Piutang";
    const owed = debt.type === "Utang";
    const target = lent ? remaining : owed ? -remaining : 0;
    const account = addAccount("debt", debt.personName, lent ? "lent" : "borrowed", target);
    remember(debts, debt.personName, account);
    preserve("debts", debt, account.id);
  }

  const placeholders = new Map<string, Account>();
  const placeholder = (name: string): Account => {
    const key = name.trim().toLowerCase();
    let account = placeholders.get(key);
    if (!account) {
      account = addAccount("wallet", name || labels.unknownAccount, "cash", 0);
      placeholders.set(key, account);
    }
    return account;
  };

  const find = (map: Map<string, Account>, name: string) => map.get(name.trim().toLowerCase());
  const after = (value: string, prefix: string) =>
    value.startsWith(prefix) ? value.slice(prefix.length) : null;

  /** Finds the vault, goal, or investment named by a prototype transfer. */
  const linkedAccount = (reference: string, platform: string, category: string): Account | undefined => {
    for (const value of [reference, platform]) {
      const vault = after(value, "Vault: ");
      if (vault !== null) {
        const match = find(vaults, vault) ?? find(goals, vault);
        if (match) return match;
      }
      const goal = after(value, "Goal: ");
      if (goal !== null) {
        const match = find(goals, goal);
        if (match) return match;
      }
      for (const prefix of ["Sell Asset: ", "Sell: ", "Buy: "]) {
        const asset = after(value, prefix);
        if (asset !== null) {
          const match = find(investments, asset);
          if (match) return match;
        }
      }
    }
    if (reference === "Portfolio" || category === "Investment") return find(investments, platform);
    return undefined;
  };

  let skipped = 0;
  backup.transactions.forEach((tx, position) => {
    const occurredAt = timestamps[position] ?? exportedAt;
    const value = money(tx.amount);
    if (value === 0) {
      skipped++;
      return;
    }
    const size = Math.abs(value);
    const details = { merchant: tx.platform, note: tx.note, occurredAt };
    const source = wallets.get(tx.source);
    const destination = wallets.get(tx.destination);

    switch (tx.type) {
      case "Income":
      case "Expense": {
        const incoming = (tx.type === "Income") === value > 0;
        bump(tx.source, incoming ? size : -size);
        const wallet = source ?? placeholder(tx.source);
        const debt = tx.category === "Debt/Credit" ? find(debts, tx.platform) : undefined;
        if (debt) {
          addEntry("transfer", size, incoming ? debt : wallet, incoming ? wallet : debt, details);
          return;
        }
        const kind: CategoryKind = incoming ? "income" : "expense";
        addEntry(kind, size, incoming ? null : wallet, incoming ? wallet : null, {
          ...details,
          categoryId: categoryFor(tx.category, kind),
        });
        return;
      }
      case "Transfer":
      case "Transfer Out": {
        const outOnly = tx.type === "Transfer Out";
        bump(tx.source, -value);
        if (!outOnly) bump(tx.destination, value);
        const from = source ?? linkedAccount(tx.source, tx.platform, tx.category) ?? placeholder(tx.source);
        const to =
          (outOnly ? undefined : destination) ??
          linkedAccount(tx.destination, tx.platform, tx.category) ??
          placeholder(tx.destination || tx.platform);
        if (from.id === to.id) {
          skipped++;
          return;
        }
        addEntry("transfer", size, value > 0 ? from : to, value > 0 ? to : from, details);
        return;
      }
      case "Adjustment": {
        bump(tx.source, value);
        const wallet = source ?? placeholder(tx.source);
        addEntry("adjustment", size, value < 0 ? wallet : null, value > 0 ? wallet : null, details);
        return;
      }
      default:
        skipped++;
    }
  });

  // The prototype kept the current value of savings, investments, and debts directly.
  const balances = computeBalances(entries);
  for (const account of accounts) {
    adjust(account, (targets.get(account.id) ?? 0) - (balances.get(account.id) ?? 0), exportedAt);
  }
  for (const account of placeholders.values()) account.archived = true;

  const budgets: Budget[] = [];
  let hasActive = false;
  for (const profile of backup.budgetProfiles) {
    const monthlyLimit = money(profile.monthlyLimit);
    if (monthlyLimit <= 0) {
      skipped++;
      continue;
    }
    const active: boolean = profile.isActive && !hasActive;
    hasActive ||= active;
    budgets.push({
      ...fields(),
      name: clip(profile.name, 60) || labels.budget,
      monthlyLimit,
      currency,
      active,
      note: clip(profile.notes, 500),
    });
  }
  if (!hasActive && budgets[0]) budgets[0].active = true;

  for (const [section, payload] of legacySections(backup)) {
    if (Array.isArray(payload)) for (const item of payload) preserve(section, item);
    else preserve(section, payload);
  }

  return { accounts, categories, ledgerEntries: entries, budgets, legacyImports, skipped };
}
