import { beforeEach, describe, expect, test } from "bun:test";
import { createTestApp } from "../../test/helpers";
import {
  completeOnboarding,
  createBudget,
  createWallet,
  deleteEntry,
  exportBackup,
  exportEntriesCsv,
  getFinanceSummary,
  getProfile,
  importPrototype,
  listAccounts,
  listBudgets,
  listChatMessages,
  listChats,
  listEntries,
  migrateLegacyChats,
  recordEntry,
  restoreBackup,
} from "../actions";
import { createCryptoProvider, fromBase64, toBase64 } from "../security/crypto";
import { csvCell, plainAmount } from "./csv";
import { decryptBackup, encryptBackup, inspectBackup, serializeBackup, summarizeBackup } from "./format";
import { summarizePrototype } from "./prototype";

const crypto = createCryptoProvider((length) => globalThis.crypto.getRandomValues(new Uint8Array(length)));

const profile = {
  name: "Alex",
  language: "en" as const,
  currency: "USD",
  timeZone: "Asia/Jakarta",
  modules: ["finance" as const],
};

describe("backup", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;

  beforeEach(async () => {
    app = await createTestApp();
    await app.runner.execute(completeOnboarding, { profile, wallets: [] });
    const wallet = await app.runner.execute(createWallet, {
      name: "Bank",
      type: "bank",
      openingBalance: 10_000,
    });
    await app.runner.execute(recordEntry, {
      kind: "expense",
      amount: 1_250,
      fromAccountId: wallet.id,
      merchant: "=SUM(A1)",
      note: 'Coffee, "large"',
      occurredAt: Date.UTC(2026, 0, 1, 20, 30),
    });
    const removed = await app.runner.execute(recordEntry, {
      kind: "income",
      amount: 500,
      toAccountId: wallet.id,
    });
    await app.runner.execute(deleteEntry, { id: removed.id });
    await app.runner.execute(createBudget, { name: "Living", monthlyLimit: 50_000 });
  });

  test("round-trips all data onto a fresh device", async () => {
    const backup = await app.runner.execute(exportBackup, {});
    const file = inspectBackup(serializeBackup(backup));
    if (file.kind !== "backup") throw new Error("Expected a plain backup");
    expect(summarizeBackup(file.backup)).toMatchObject({ accounts: 1, entries: 2, budgets: 1 });

    const other = await createTestApp();
    await other.runner.execute(restoreBackup, { backup: file.backup });
    expect((await other.runner.execute(exportBackup, {})).data).toEqual(backup.data);
    expect((await other.runner.execute(getFinanceSummary, {})).netWorth).toBe(8_750);
  });

  test("replaces existing data", async () => {
    const backup = await app.runner.execute(exportBackup, {});
    await app.runner.execute(createWallet, { name: "Later", type: "cash" });
    await app.runner.execute(restoreBackup, { backup });
    expect((await app.runner.execute(listAccounts, {})).map((account) => account.name)).toEqual(["Bank"]);
  });

  test("rejects broken references without changing data", async () => {
    const backup = await app.runner.execute(exportBackup, {});
    backup.data.accounts = [];
    expect(() => inspectBackup(serializeBackup(backup))).toThrow(/missing account/);
    await expect(app.runner.execute(restoreBackup, { backup })).rejects.toThrow(/missing account/);
    expect(await app.runner.execute(listAccounts, {})).toHaveLength(1);
  });

  test("reports unreadable, unknown, and newer files", () => {
    expect(() => inspectBackup("nope")).toThrow(expect.objectContaining({ code: "unreadable" }));
    expect(() => inspectBackup("{}")).toThrow(expect.objectContaining({ code: "unknown_format" }));
    expect(() => inspectBackup('{"format":"saporb.backup","version":99}')).toThrow(
      expect.objectContaining({ code: "newer_version" }),
    );
  });

  test("encrypts and decrypts with a password", async () => {
    const backup = await app.runner.execute(exportBackup, {});
    const text = await encryptBackup(crypto, backup, "correct horse", 10_000);
    expect(text).not.toContain("Alex");
    const file = inspectBackup(text);
    if (file.kind !== "encrypted") throw new Error("Expected an encrypted backup");
    expect(await decryptBackup(crypto, file.file, "correct horse")).toEqual(backup);
    await expect(decryptBackup(crypto, file.file, "wrong horse")).rejects.toThrow(/password/);
    await expect(encryptBackup(crypto, backup, "short")).rejects.toThrow(/at least/);
  });

  test("is not available to restricted callers", async () => {
    await expect(
      app.runner.execute(exportBackup, {}, { caller: { actor: "agent", can: () => true } }),
    ).rejects.toThrow(/may not/);
  });

  test("exports transactions as CSV in the user's time zone", async () => {
    const { csv, count } = await app.runner.execute(exportEntriesCsv, {});
    expect(count).toBe(2);
    expect(csv).toContain(`2026-01-02,03:30,expense,,-12.50,USD,Bank,,'=SUM(A1),"Coffee, ""large"""`);
    expect(csvCell("plain")).toBe("plain");
    expect(plainAmount(5, "USD")).toBe("0.05");
    expect(plainAmount(-1500, "IDR")).toBe("-1500");
  });

  test("encodes base64", () => {
    for (let length = 0; length < 8; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 97 + 13) % 256);
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
  });
});

const tx = (type: string, amount: number, source: string, extra: Record<string, string> = {}) => ({
  amount,
  type,
  category: "Others",
  source,
  destination: "",
  platform: "",
  timestamp: "2026-03-01T10:00:00Z",
  note: "",
  ...extra,
});

const prototype = {
  exportedAt: "2026-04-01T00:00:00Z",
  appVersion: "2.10.0",
  currentXP: 120,
  currentStreak: 3,
  wallets: [
    { name: "BCA", type: "Bank", balance: 100_000, isCredit: false },
    { name: "GoPay", type: "E-Wallet", balance: 0, isCredit: false },
  ],
  transactions: [
    tx("Income", 1_000_000, "BCA", { category: "Salary" }),
    tx("Expense", 50_000, "BCA", { category: "Food & Drinks", platform: "Warung" }),
    tx("Expense", 10_000, "BCA", { category: "Pets" }),
    tx("Transfer", 200_000, "BCA", { destination: "GoPay" }),
    tx("Transfer Out", 100_000, "BCA", { destination: "Vault", platform: "Vault: Bulanan" }),
    tx("Transfer", 20_000, "Vault: Bulanan", { destination: "BCA", platform: "Vault: Bulanan" }),
    tx("Transfer Out", 30_000, "BCA", { destination: "Vault", platform: "Vault: Laptop" }),
    tx("Transfer Out", 100_000, "BCA", {
      destination: "Portfolio",
      platform: "BBCA",
      category: "Investment",
    }),
    tx("Expense", 50_000, "BCA", { category: "Debt/Credit", platform: "Sam" }),
    tx("Adjustment", 5_000, "GoPay"),
    tx("Expense", 1_000, "Deleted wallet"),
    tx("Expense", 0, "BCA"),
  ],
  vaults: [{ type: "Bulanan", amount: 90_000, lastSweepDate: "2026-03-01T00:00:00Z" }],
  goals: [
    {
      name: "Laptop",
      targetAmount: 500_000,
      currentAmount: 30_000,
      deadline: "2027-01-01T00:00:00Z",
      category: "x",
    },
  ],
  investments: [{ name: "BBCA", type: "Stocks", principalAmount: 100_000, currentAmount: 120_000 }],
  debts: [
    {
      personName: "Sam",
      amount: 50_000,
      type: "Piutang",
      date: "2026-03-01T10:00:00Z",
      isPaid: false,
      note: "",
      payments: [{ id: "1", amount: 10_000, date: "2026-03-02T00:00:00Z", walletName: "BCA", note: "" }],
    },
  ],
  notes: [{ title: "Idea", content: "Body" }],
  subjects: [],
  missions: [],
  dailyActivities: [],
  budgetProfiles: [{ name: "Kos", monthlyLimit: 800_000, isActive: true, notes: "" }],
};

describe("prototype import", () => {
  test("keeps balances and maps transactions", async () => {
    const app = await createTestApp();
    const file = inspectBackup(JSON.stringify(prototype));
    if (file.kind !== "prototype") throw new Error("Expected a prototype backup");
    expect(summarizePrototype(file.backup)).toMatchObject({
      accounts: 6,
      entries: 12,
      growth: 1,
      preserved: 0,
    });

    const result = await app.runner.execute(importPrototype, {
      backup: file.backup,
      profile: { ...profile, currency: "IDR", modules: ["notes"] },
    });
    expect(result.skipped).toBe(1);
    expect((await app.runner.execute(getProfile, {}))?.modules).toEqual(["finance", "notes"]);

    const accounts = await app.runner.execute(listAccounts, { includeArchived: true });
    const balance = Object.fromEntries(accounts.map((account) => [account.name, account.balance]));
    expect(balance).toEqual({
      BCA: 580_000,
      GoPay: 205_000,
      "Monthly vault": 90_000,
      Laptop: 30_000,
      BBCA: 120_000,
      Sam: 40_000,
      "Deleted wallet": 0,
    });
    expect(accounts.find((account) => account.name === "GoPay")?.subtype).toBe("e_wallet");
    expect(accounts.find((account) => account.name === "Deleted wallet")?.archived).toBe(true);

    const expenses = await app.runner.execute(listEntries, { kind: "expense" });
    expect(expenses.map((entry) => entry.amount).sort()).toEqual([1_000, 10_000, 50_000].sort());
    expect((await app.runner.execute(listBudgets, {})).budgets[0]).toMatchObject({
      name: "Kos",
      active: true,
    });

    const backup = await app.runner.execute(exportBackup, {});
    expect(backup.data.legacyImports.map((item) => item.section)).toContain("notes");
    expect(inspectBackup(serializeBackup(backup)).kind).toBe("backup");
  });

  test("moves prototype chats into chat history", async () => {
    const app = await createTestApp();
    await app.runner.execute(importPrototype, {
      backup: {
        ...prototype,
        chatSessions: [
          {
            title: "Plans",
            isPinned: true,
            createdAt: "2026-03-01T00:00:00Z",
            updatedAt: "2026-03-01T00:01:00Z",
            messages: [
              { content: "Hi", isUser: true, timestamp: "2026-03-01T00:00:00Z" },
              { content: "Hello", isUser: false, timestamp: "2026-03-01T00:00:00Z", modelUsed: "gemini" },
            ],
          },
        ],
      },
      profile: { ...profile, currency: "IDR" },
    });
    const [chat] = await app.runner.execute(listChats, {});
    expect(chat).toMatchObject({ title: "Plans", pinned: true });
    const messages = await app.runner.execute(listChatMessages, { sessionId: chat?.id as string });
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(await app.runner.execute(migrateLegacyChats, {})).toEqual({ imported: 0 });
  });
});
