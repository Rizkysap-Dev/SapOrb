import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createTestApp } from "../../test/helpers";
import { accountDetails, bills } from "../db/schema";
import { nextOccurrence, occurrencesUntil, sweepDue, sweepOrder } from "../finance/assets";
import { dateKey, shiftDateKey } from "../growth/calendar";
import {
  archiveAsset,
  buyInvestment,
  completeOnboarding,
  createBill,
  createDebt,
  createGoal,
  createInvestment,
  createVault,
  depositSavings,
  executeUndoable,
  exportBackup,
  getFinanceSummary,
  getOverview,
  importPrototype,
  listAccounts,
  listBillPayments,
  listBills,
  listDebts,
  listInvestments,
  listSavings,
  migrateLegacyFinance,
  payBill,
  repayDebt,
  restoreBackup,
  runFinanceAutomation,
  sellInvestment,
  setupVaults,
  setVaultSweep,
  skipBill,
  undoChanges,
  updateAsset,
  updateBill,
  updateInvestmentValue,
  withdrawSavings,
  writeOffDebt,
} from ".";

const profile = {
  name: "Alex",
  language: "en" as const,
  currency: "USD",
  timeZone: "UTC",
  modules: ["finance" as const],
};
const today = dateKey(1_700_000_000_000, "UTC");

describe("advanced finance", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;
  let walletId: string;

  beforeEach(async () => {
    app = await createTestApp();
    await app.runner.execute(completeOnboarding, { profile, wallets: [{ name: "Cash", type: "cash" }] });
    const [wallet] = await app.runner.execute(listAccounts, {});
    walletId = wallet?.id as string;
    await app.runner.executeByName("finance.adjust_balance", { accountId: walletId, balance: 10_000 });
  });

  const balance = async (id: string) =>
    (await app.runner.execute(listAccounts, {})).find((account) => account.id === id)?.balance;

  test("moves money through vaults and goals", async () => {
    const vaults = await app.runner.execute(setupVaults, {});
    expect(await app.runner.execute(setupVaults, {})).toEqual(vaults);
    const goal = await app.runner.execute(createGoal, { name: "Laptop", targetAmount: 5_000 });
    await app.runner.execute(depositSavings, { id: vaults.monthly, walletId, amount: 1_000 });
    await app.runner.execute(depositSavings, { id: goal.id, walletId, amount: 2_000 });
    await app.runner.execute(withdrawSavings, { id: goal.id, walletId, amount: 500 });
    await expect(
      app.runner.execute(withdrawSavings, { id: goal.id, walletId, amount: 9_000 }),
    ).rejects.toThrow();
    const savings = await app.runner.execute(listSavings, {});
    expect(savings.total).toBe(2_500);
    expect(savings.vaults.map((vault) => vault.subtype)).toEqual(["monthly", "yearly", "permanent"]);
    expect(await app.runner.execute(getFinanceSummary, {})).toEqual({ netWorth: 10_000, liquid: 7_500 });

    await app.runner.execute(updateAsset, { id: goal.id, targetAmount: 6_000 });
    await expect(app.runner.execute(archiveAsset, { id: goal.id })).rejects.toThrow();
    await expect(
      app.runner.execute(setVaultSweep, {
        id: vaults.permanent,
        sweep: { toId: vaults.monthly, every: "monthly" },
      }),
    ).rejects.toThrow();
  });

  test("sweeps vaults downstream", async () => {
    const vaults = await app.runner.execute(setupVaults, {});
    await app.runner.execute(depositSavings, { id: vaults.monthly, walletId, amount: 1_000 });
    await app.db.orm
      .update(accountDetails)
      .set({ lastSweep: "2022-06-01" })
      .where(eq(accountDetails.id, vaults.monthly));
    await app.db.orm
      .update(accountDetails)
      .set({ lastSweep: "2022-06-01" })
      .where(eq(accountDetails.id, vaults.yearly));
    expect(await app.runner.execute(runFinanceAutomation, {})).toEqual({ sweeps: 2, payments: 0 });
    expect(await balance(vaults.permanent)).toBe(1_000);
    expect(await app.runner.execute(runFinanceAutomation, {})).toEqual({ sweeps: 0, payments: 0 });

    await app.runner.execute(setVaultSweep, { id: vaults.monthly, sweep: null });
    const custom = await app.runner.execute(createVault, { name: "Travel" });
    await app.runner.execute(archiveAsset, { id: custom.id });
    expect((await app.runner.execute(listSavings, {})).vaults).toHaveLength(3);
  });

  test("tracks investment cost basis and value", async () => {
    const asset = await app.runner.execute(createInvestment, {
      name: "Index",
      type: "funds",
      amount: 1_000,
      walletId,
    });
    await app.runner.execute(updateInvestmentValue, { id: asset.id, value: 2_000 });
    await app.runner.execute(sellInvestment, { id: asset.id, walletId, amount: 1_000 });
    let portfolio = await app.runner.execute(listInvestments, {});
    expect(portfolio.investments[0]).toMatchObject({ value: 1_000, basis: 500, gain: 500, roi: 1 });
    expect(portfolio.investments[0]?.history[0]).toMatchObject({ value: 2_000, change: 1_000 });

    const owned = await app.runner.execute(createInvestment, { name: "Gold", type: "gold", amount: 300 });
    await app.runner.execute(buyInvestment, { id: owned.id, walletId, amount: 200 });
    portfolio = await app.runner.execute(listInvestments, {});
    expect(portfolio.investments.find((item) => item.id === owned.id)).toMatchObject({
      value: 500,
      basis: 500,
    });
    expect(portfolio.value).toBe(1_500);
    expect(portfolio.series.at(-1)?.value).toBe(1_500);
  });

  test("records debts as transfers", async () => {
    const lent = await app.runner.execute(createDebt, { name: "Sam", type: "lent", amount: 1_000, walletId });
    const borrowed = await app.runner.execute(createDebt, { name: "Kim", type: "borrowed", amount: 400 });
    expect(await app.runner.execute(getFinanceSummary, {})).toEqual({ netWorth: 9_600, liquid: 9_000 });
    await app.runner.execute(repayDebt, { id: lent.id, walletId, amount: 250 });
    await expect(app.runner.execute(repayDebt, { id: lent.id, walletId, amount: 800 })).rejects.toThrow();
    const debts = await app.runner.execute(listDebts, {});
    expect(debts).toMatchObject({ lent: 750, borrowed: 400 });
    expect(debts.debts.find((debt) => debt.id === lent.id)).toMatchObject({ original: 1_000, paid: 250 });
    await app.runner.execute(writeOffDebt, { id: borrowed.id });
    expect((await app.runner.execute(listDebts, { includeSettled: false })).debts).toHaveLength(1);
    expect((await app.runner.execute(getOverview, {})).forecast.monthlyExpense).toBe(0);
  });

  test("pays recurring bills and includes them in the forecast", async () => {
    const bill = await app.runner.execute(createBill, {
      name: "Internet",
      amount: 500,
      accountId: walletId,
      dueDate: today,
    });
    expect((await app.runner.execute(getOverview, {})).forecast.upcomingBills).toBe(500);
    const { changes } = await executeUndoable(app.runner, payBill, { id: bill.id });
    expect(await balance(walletId)).toBe(9_500);
    expect(await app.runner.execute(listBillPayments, { id: bill.id })).toHaveLength(1);
    expect((await app.runner.execute(getOverview, {})).forecast.upcomingBills).toBe(0);
    await app.db.transaction((tx) => undoChanges(tx, changes, 1_800_000_000_000));
    expect((await app.runner.execute(listBills, {})).bills[0]?.nextDue).toBe(today);
    await app.runner.execute(payBill, { id: bill.id, amount: 450 });
    expect(await balance(walletId)).toBe(9_550);

    await app.runner.execute(skipBill, { id: bill.id });
    await app.runner.execute(updateBill, {
      id: bill.id,
      frequency: "weekly",
      dueDate: shiftDateKey(today, -14),
      autoPay: true,
    });
    expect(await app.runner.execute(runFinanceAutomation, {})).toEqual({ sweeps: 0, payments: 3 });
    await app.runner.execute(updateBill, { id: bill.id, active: false });
    await app.db.orm
      .update(bills)
      .set({ nextDue: shiftDateKey(today, -7) })
      .where(eq(bills.id, bill.id));
    expect((await app.runner.execute(updateBill, { id: bill.id, active: true })).nextDue).toBe(today);

    const backup = await app.runner.execute(exportBackup, {});
    const other = await createTestApp();
    await other.runner.execute(restoreBackup, { backup });
    expect((await other.runner.execute(exportBackup, {})).data).toEqual(backup.data);
  });

  test("imports prototype finance details", async () => {
    const fresh = await createTestApp();
    await fresh.runner.execute(importPrototype, {
      profile: { ...profile, currency: "IDR" },
      backup: {
        exportedAt: "2023-11-01T00:00:00Z",
        wallets: [{ name: "BCA", type: "Bank", balance: 1_000_000, isCredit: false }],
        transactions: [],
        vaults: [
          { type: "Bulanan", amount: 100, lastSweepDate: "2023-11-01T00:00:00Z" },
          { type: "Tahunan", amount: 0, lastSweepDate: "2023-01-01T00:00:00Z" },
          { type: "Abadi", amount: 0, lastSweepDate: "2023-01-01T00:00:00Z" },
        ],
        goals: [{ name: "Laptop", targetAmount: 900, currentAmount: 100, deadline: "2024-01-01T00:00:00Z" }],
        investments: [{ name: "BBCA", type: "Saham", principalAmount: 800, currentAmount: 1_000 }],
        debts: [
          {
            personName: "Sam",
            amount: 500,
            type: "Piutang",
            isPaid: false,
            note: "x",
            payments: [{ amount: 200 }],
          },
        ],
        recurringBills: [
          {
            name: "WiFi",
            amount: 300,
            category: "Bills",
            walletName: "BCA",
            dayOfMonth: 31,
            isAutoDeduct: false,
            lastPaidMonthKey: "2023-11",
          },
        ],
      },
    });
    const savings = await fresh.runner.execute(listSavings, {});
    expect(savings.vaults[0]?.sweepEvery).toBe("monthly");
    expect(savings.goals[0]).toMatchObject({ targetAmount: 900, deadline: "2024-01-01" });
    expect((await fresh.runner.execute(listInvestments, {})).investments[0]).toMatchObject({
      subtype: "stocks",
      basis: 800,
      value: 1_000,
    });
    expect((await fresh.runner.execute(listDebts, {})).debts[0]).toMatchObject({
      original: 500,
      remaining: 300,
    });
    const [bill] = (await fresh.runner.execute(listBills, {})).bills;
    expect(bill?.nextDue).toBe("2023-12-31");
    expect(bill?.categoryId).not.toBeNull();
    expect(await fresh.runner.execute(migrateLegacyFinance, {})).toEqual({ imported: 0 });
    await fresh.runner.execute(restoreBackup, { backup: await fresh.runner.execute(exportBackup, {}) });
  });
});

describe("finance schedules", () => {
  test("keeps the anchor day across short months", () => {
    expect(nextOccurrence("2026-01-31", "monthly", "2026-01-31")).toBe("2026-02-28");
    expect(nextOccurrence("2026-01-31", "monthly", "2026-02-28")).toBe("2026-03-31");
    expect(nextOccurrence("2024-02-29", "yearly", "2024-02-29")).toBe("2025-02-28");
    expect(nextOccurrence("2026-01-01", "weekly", "2026-01-03")).toBe("2026-01-08");
    expect(
      occurrencesUntil(
        { anchorDate: "2026-01-01", frequency: "weekly", nextDue: "2026-01-01" },
        "2026-01-15",
      ),
    ).toHaveLength(3);
  });

  test("orders sweeps", () => {
    expect(sweepDue("monthly", "2026-01-31", "2026-02-01")).toBe(true);
    expect(sweepDue("yearly", "2026-01-01", "2026-12-31")).toBe(false);
    const order = sweepOrder([
      { id: "b", sweepToId: "c" },
      { id: "a", sweepToId: "b" },
    ]);
    expect(order.map((item) => item.id)).toEqual(["a", "b"]);
  });
});
