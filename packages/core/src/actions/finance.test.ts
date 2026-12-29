import { beforeEach, describe, expect, test } from "bun:test";
import { createTestApp } from "../../test/helpers";
import { monthRange, startOfDay } from "../finance/calendar";
import { chartBuckets, forecastCashFlow } from "../finance/reports";
import {
  activateBudget,
  adjustBalance,
  archiveWallet,
  completeOnboarding,
  createBudget,
  createCategory,
  createWallet,
  deleteBudget,
  deleteCategory,
  deleteEntry,
  getDeviceSetting,
  getOverview,
  getSpendingChart,
  listAccounts,
  listBudgets,
  listCategories,
  listEntries,
  recordEntry,
  setCategoryLimits,
  setDeviceSetting,
  updateEntry,
  updateWallet,
} from ".";

describe("core finance", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;
  let cashId: string;
  let foodId: string;

  beforeEach(async () => {
    app = await createTestApp();
    await app.runner.execute(completeOnboarding, {
      profile: { name: "Alex", language: "en", currency: "USD", timeZone: "UTC", modules: ["finance"] },
      wallets: [{ name: "Cash", type: "cash" }],
    });
    cashId = (await app.runner.execute(listAccounts, {}))[0]?.id as string;
    foodId = (await app.runner.execute(listCategories, {})).find((c) => c.key === "food")?.id as string;
  });

  const balance = async (id: string) =>
    (await app.runner.execute(listAccounts, { includeArchived: true })).find((a) => a.id === id)?.balance;

  test("adjusts, renames, and archives wallets", async () => {
    await app.runner.execute(adjustBalance, { accountId: cashId, balance: 5_000 });
    await app.runner.execute(adjustBalance, { accountId: cashId, balance: 3_000 });
    expect(await balance(cashId)).toBe(3_000);
    expect((await app.runner.execute(adjustBalance, { accountId: cashId, balance: 3_000 })).entry).toBeNull();

    const renamed = await app.runner.execute(updateWallet, { id: cashId, name: "Pocket" });
    expect(renamed.name).toBe("Pocket");

    await expect(app.runner.execute(archiveWallet, { id: cashId })).rejects.toThrow("before archiving");
    await app.runner.execute(adjustBalance, { accountId: cashId, balance: 0 });
    await app.runner.execute(archiveWallet, { id: cashId });
    expect(await app.runner.execute(listAccounts, {})).toHaveLength(0);

    const [entry] = await app.runner.execute(listEntries, {});
    await expect(app.runner.execute(deleteEntry, { id: entry?.id as string })).rejects.toThrow("archived");
  });

  test("edits and filters entries", async () => {
    const bank = await app.runner.execute(createWallet, { name: "Bank", type: "bank" });
    const entry = await app.runner.execute(recordEntry, {
      kind: "expense",
      amount: 1_000,
      fromAccountId: cashId,
      categoryId: foodId,
      merchant: "Coffee",
    });
    await app.runner.execute(updateEntry, {
      id: entry.id,
      kind: "expense",
      amount: 1_200,
      fromAccountId: bank.id,
      categoryId: foodId,
      merchant: "Coffee",
    });
    expect(await balance(cashId)).toBe(0);
    expect(await balance(bank.id)).toBe(-1_200);
    expect(await app.runner.execute(listEntries, { search: "coff" })).toHaveLength(1);
    expect(await app.runner.execute(listEntries, { accountId: cashId })).toHaveLength(0);
    expect(await app.runner.execute(listEntries, { kind: "income" })).toHaveLength(0);
  });

  test("manages budgets and category limits", async () => {
    const first = await app.runner.execute(createBudget, { name: "Normal", monthlyLimit: 100_000 });
    const second = await app.runner.execute(createBudget, { name: "Travel", monthlyLimit: 200_000 });
    expect((await app.runner.execute(getOverview, {})).activeBudget?.id).toBe(second.id);
    await app.runner.execute(activateBudget, { id: first.id });
    await app.runner.execute(deleteBudget, { id: first.id });
    expect((await app.runner.execute(getOverview, {})).activeBudget?.id).toBe(second.id);

    await app.runner.execute(setCategoryLimits, { limits: [{ categoryId: foodId, monthlyLimit: 20_000 }] });
    await app.runner.execute(recordEntry, {
      kind: "expense",
      amount: 4_000,
      fromAccountId: cashId,
      categoryId: foodId,
    });
    const overview = await app.runner.execute(getOverview, {});
    expect(overview.limits[0]?.spent).toBe(4_000);
    expect(overview.forecast.monthlyExpense).toBe(4_000);
    expect(overview.spending[0]).toEqual({ categoryId: foodId, amount: 4_000 });

    await app.runner.execute(setCategoryLimits, { limits: [{ categoryId: foodId, monthlyLimit: 0 }] });
    expect((await app.runner.execute(listBudgets, {})).limits).toHaveLength(0);
  });

  test("keeps history for deleted categories", async () => {
    const custom = await app.runner.execute(createCategory, { kind: "expense", name: "Pets" });
    await app.runner.execute(setCategoryLimits, { limits: [{ categoryId: custom.id, monthlyLimit: 500 }] });
    const entry = await app.runner.execute(recordEntry, {
      kind: "expense",
      amount: 100,
      fromAccountId: cashId,
      categoryId: custom.id,
    });
    await app.runner.execute(deleteCategory, { id: custom.id });
    expect((await app.runner.execute(listBudgets, {})).limits).toHaveLength(0);
    await app.runner.execute(updateEntry, {
      id: entry.id,
      kind: "expense",
      amount: 150,
      fromAccountId: cashId,
      categoryId: custom.id,
    });
    expect(await balance(cashId)).toBe(-150);
  });

  test("builds a spending chart", async () => {
    await app.runner.execute(recordEntry, { kind: "expense", amount: 900, fromAccountId: cashId });
    const chart = await app.runner.execute(getSpendingChart, { period: "week" });
    expect(chart).toHaveLength(10);
    expect(chart[9]?.amount).toBe(900);
  });

  test("device settings stay local", async () => {
    await app.runner.execute(setDeviceSetting, { key: "privacy_mode", value: "1" });
    await app.runner.execute(setDeviceSetting, { key: "privacy_mode", value: "0" });
    expect(await app.runner.execute(getDeviceSetting, { key: "privacy_mode" })).toBe("0");
    const caller = { actor: "agent", can: () => true };
    await expect(app.runner.execute(getDeviceSetting, { key: "privacy_mode" }, { caller })).rejects.toThrow();
  });
});

describe("reports", () => {
  test("respects the user's time zone", () => {
    const now = Date.UTC(2026, 0, 31, 20);
    expect(monthRange(now, "Asia/Jakarta").start).toBe(Date.UTC(2026, 0, 31, 17));
    expect(startOfDay({ year: 2026, month: 3, day: 9 }, "America/New_York")).toBe(Date.UTC(2026, 2, 9, 4));
  });

  test("chart buckets are contiguous", () => {
    for (const period of ["week", "month", "year"] as const) {
      const buckets = chartBuckets([], period, Date.UTC(2026, 5, 15), "Asia/Jakarta");
      for (let i = 1; i < buckets.length; i++) expect(buckets[i]?.start).toBe(buckets[i - 1]?.end as number);
    }
  });

  test("forecasts runway and status", () => {
    const now = Date.UTC(2026, 5, 10, 12);
    const entries = [{ kind: "expense" as const, amount: 1_000, occurredAt: now - 1000, categoryId: null }];
    const forecast = forecastCashFlow(entries, 10_000, null, now, "UTC");
    expect(forecast.dailyBurn).toBe(100);
    expect(forecast.runwayDays).toBe(100);
    expect(forecast.projectedExpense).toBe(3_000);
    expect(forecast.status).toBe("safe");
    expect(forecastCashFlow(entries, 500, null, now, "UTC").status).toBe("critical");
    expect(forecastCashFlow(entries, 10_000, 2_000, now, "UTC").status).toBe("caution");
    expect(forecastCashFlow([], 10_000, null, now, "UTC").runwayDays).toBeNull();
  });
});
