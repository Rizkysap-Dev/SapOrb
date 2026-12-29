import { beforeEach, describe, expect, test } from "bun:test";
import { z } from "zod";
import { createTestApp } from "../../test/helpers";
import { changeLog } from "../db/schema";
import {
  ActionError,
  completeOnboarding,
  createWallet,
  defineWrite,
  deleteEntry,
  getFinanceSummary,
  getProfile,
  listAccounts,
  listCategories,
  recordEntry,
  restoreEntry,
  updateProfile,
} from ".";

const onboarding = {
  profile: {
    name: "Alex",
    language: "en" as const,
    currency: "USD",
    timeZone: "UTC",
    modules: ["finance" as const],
  },
  wallets: [{ name: "Cash", type: "cash" as const }],
};

describe("actions", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;

  beforeEach(async () => {
    app = await createTestApp();
    await app.runner.execute(completeOnboarding, onboarding);
  });

  const cash = async () => {
    const [wallet] = await app.runner.execute(listAccounts, {});
    if (!wallet) throw new Error("missing wallet");
    return wallet;
  };

  test("onboarding creates a profile, categories, and wallets once", async () => {
    const profile = await app.runner.execute(getProfile, {});
    expect(profile?.assistantName).toBe("Sap");
    expect(profile?.modules).toEqual(["finance"]);
    expect((await app.runner.execute(listCategories, {})).length).toBeGreaterThan(0);
    expect((await cash()).currency).toBe("USD");
    await expect(app.runner.execute(completeOnboarding, onboarding)).rejects.toBeInstanceOf(ActionError);
  });

  test("profile updates keep untouched fields", async () => {
    await app.runner.execute(updateProfile, { theme: "light" });
    const profile = await app.runner.execute(updateProfile, { language: "id" });
    expect(profile.theme).toBe("light");
    expect(profile.language).toBe("id");
  });

  test("balances follow ledger entries and transfers keep net worth", async () => {
    const wallet = await cash();
    const bank = await app.runner.execute(createWallet, {
      name: "Bank",
      type: "bank",
      openingBalance: 10_000,
    });
    await app.runner.execute(recordEntry, { kind: "income", amount: 5_000, toAccountId: wallet.id });
    await app.runner.execute(recordEntry, { kind: "expense", amount: 1_500, fromAccountId: wallet.id });
    const transfer = await app.runner.execute(recordEntry, {
      kind: "transfer",
      amount: 2_000,
      fromAccountId: bank.id,
      toAccountId: wallet.id,
    });

    expect((await cash()).balance).toBe(5_500);
    expect((await app.runner.execute(getFinanceSummary, {})).netWorth).toBe(13_500);

    await app.runner.execute(deleteEntry, { id: transfer.id });
    expect((await cash()).balance).toBe(3_500);
    await app.runner.execute(restoreEntry, { id: transfer.id });
    expect((await cash()).balance).toBe(5_500);
  });

  test("credit card debt lowers net worth but not liquid balance", async () => {
    await app.runner.execute(createWallet, { name: "Card", type: "credit_card", openingBalance: -2_000 });
    expect(await app.runner.execute(getFinanceSummary, {})).toEqual({ netWorth: -2_000, liquid: 0 });
  });

  test("invalid entries are rejected and roll back", async () => {
    const wallet = await cash();
    const before = (await app.db.orm.select().from(changeLog)).length;
    await expect(
      app.runner.execute(recordEntry, { kind: "income", amount: 100, fromAccountId: wallet.id }),
    ).rejects.toThrow();
    await expect(
      app.runner.execute(recordEntry, { kind: "expense", amount: 100, fromAccountId: "nope" }),
    ).rejects.toThrow();
    expect((await app.db.orm.select().from(changeLog)).length).toBe(before);
  });

  test("a failure inside a write rolls back earlier statements", async () => {
    const before = (await app.db.orm.select().from(changeLog)).length;
    const failing = defineWrite({
      name: "test.fail",
      description: "",
      scope: "finance",
      input: z.object({}),
      run: async (ctx) => {
        await ctx.track("account", "x");
        throw new Error("boom");
      },
    });
    await expect(app.runner.execute(failing, {})).rejects.toThrow("boom");
    expect((await app.db.orm.select().from(changeLog)).length).toBe(before);
  });

  test("a repeated request ID is applied once", async () => {
    const wallet = await cash();
    const input = { kind: "income" as const, amount: 700, toAccountId: wallet.id };
    const first = await app.runner.execute(recordEntry, input, { requestId: "r1" });
    const second = await app.runner.execute(recordEntry, input, { requestId: "r1" });
    expect(second.id).toBe(first.id);
    expect((await cash()).balance).toBe(700);
  });

  test("callers are limited by their permissions", async () => {
    const caller = { actor: "agent", can: (_scope: string, access: string) => access === "read" };
    await expect(app.runner.executeByName("finance.summary", {}, { caller })).resolves.toBeDefined();
    await expect(
      app.runner.executeByName("finance.create_wallet", { name: "X", type: "bank" }, { caller }),
    ).rejects.toThrow("may not run");
    await expect(app.runner.executeByName("missing", {})).rejects.toThrow("Unknown action");
  });

  test("concurrent writes are serialized", async () => {
    const wallet = await cash();
    await Promise.all(
      Array.from({ length: 10 }, () =>
        app.runner.execute(recordEntry, { kind: "income", amount: 1, toAccountId: wallet.id }),
      ),
    );
    expect((await cash()).balance).toBe(10);
  });

  test("migrations can run twice", async () => {
    await app.db.migrate();
    expect(await app.runner.execute(getProfile, {})).not.toBeNull();
  });
});
