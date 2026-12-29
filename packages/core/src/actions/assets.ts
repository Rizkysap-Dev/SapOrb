import {
  type Account,
  type AccountKind,
  dateKeySchema,
  debtTypeSchema,
  idSchema,
  investmentTypeSchema,
  minorAmountSchema,
  sweepPeriodSchema,
  timestampSchema,
  VAULT_TIERS,
  type VaultTier,
} from "@saporb/contracts";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Orm, Transaction } from "../db/database";
import { accountDetails, accounts } from "../db/schema";
import { createsSweepLoop, debtTotals, replayInvestment, valueSeries } from "../finance/assets";
import {
  accountsOfKind,
  adjust,
  entriesFor,
  findDetail,
  requireActive,
  transfer,
  writeDetail,
} from "../finance/posting";
import { dateKey } from "../growth/calendar";
import { XP_REWARDS } from "../growth/progress";
import { createRecord, patchRecord, saveRecord, setXp } from "../growth/records";
import { loadBalances, newSyncFields, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite, type WriteContext } from "./registry";

const name = z.string().trim().min(1).max(60);
const amount = minorAmountSchema.positive();
const note = z.string().trim().max(500);
const movement = {
  walletId: idSchema,
  amount,
  note: note.default(""),
  occurredAt: timestampSchema.optional(),
};

const ASSET_KINDS: AccountKind[] = ["vault", "goal", "investment", "debt"];

async function details(db: Orm | Transaction) {
  const rows = await db.select().from(accountDetails);
  return new Map(rows.filter((row) => row.deletedAt === null).map((row) => [row.id, row]));
}

async function openAccount(ctx: WriteContext, kind: AccountKind, title: string, subtype: string | null) {
  const profile = await requireProfile(ctx.tx);
  return createRecord(ctx, "account", {
    kind,
    name: title,
    subtype,
    currency: profile.currency,
    archived: false,
  });
}

async function balanceOf(db: Orm | Transaction, id: string) {
  return (await loadBalances(db)).get(id) ?? 0;
}

function ensureFunds(account: Account, balance: number, value: number) {
  if (value > balance) throw new ActionError("conflict", `${account.name} does not have that much`);
}

const timing = (input: { note: string; occurredAt?: number }) => ({
  note: input.note,
  ...(input.occurredAt === undefined ? {} : { occurredAt: input.occurredAt }),
});

/** Keeps new investment entries after a cost basis snapshot. */
async function afterSnapshot(ctx: WriteContext, id: string) {
  const detail = await findDetail(ctx.tx, id);
  const createdAt = Math.max(ctx.now(), (detail?.basisAt ?? 0) + 1);
  return { createdAt, updatedAt: createdAt };
}

export const listSavings = defineRead({
  name: "finance.list_savings",
  description: "List vaults and savings goals with their balances.",
  scope: "finance",
  input: z.object({}),
  run: async (ctx) => {
    const rows = await accountsOfKind(ctx.db, ["vault", "goal"]);
    const balances = await loadBalances(ctx.db);
    const extra = await details(ctx.db);
    const tier = (account: Account) => {
      const index = VAULT_TIERS.indexOf(account.subtype as VaultTier);
      return index < 0 ? VAULT_TIERS.length : index;
    };
    const vaults = rows
      .filter((row) => row.kind === "vault")
      .sort((a, b) => tier(a) - tier(b))
      .map((row) => {
        const detail = extra.get(row.id);
        return {
          ...row,
          balance: balances.get(row.id) ?? 0,
          sweepToId: detail?.sweepToId ?? null,
          sweepEvery: detail?.sweepEvery ?? null,
          lastSweep: detail?.lastSweep ?? null,
        };
      });
    const goals = rows
      .filter((row) => row.kind === "goal")
      .map((row) => {
        const detail = extra.get(row.id);
        return {
          ...row,
          balance: balances.get(row.id) ?? 0,
          targetAmount: detail?.targetAmount ?? null,
          deadline: detail?.deadline ?? null,
        };
      })
      .sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"));
    const total = [...vaults, ...goals].reduce((sum, row) => sum + row.balance, 0);
    return { vaults, goals, total };
  },
});

export const setupVaults = defineWrite({
  name: "finance.setup_vaults",
  description:
    "Create the default monthly, yearly, and permanent vaults. Monthly sweeps into yearly and yearly into permanent.",
  scope: "finance",
  input: z.object({
    names: z.object({ monthly: name, yearly: name, permanent: name }).default({
      monthly: "Monthly vault",
      yearly: "Yearly vault",
      permanent: "Permanent vault",
    }),
  }),
  run: async (ctx, { names }) => {
    const profile = await requireProfile(ctx.tx);
    const today = dateKey(ctx.now(), profile.timeZone);
    const existing = await ctx.tx.select().from(accounts).where(eq(accounts.kind, "vault"));
    const ids = {} as Record<VaultTier, string>;
    const created: VaultTier[] = [];
    for (const tier of VAULT_TIERS) {
      const found = existing.find((row) => row.subtype === tier && row.deletedAt === null);
      if (found) {
        ids[tier] = found.id;
        continue;
      }
      const stable = `vault-${tier}`;
      const fields = newSyncFields(ctx);
      const vault = await saveRecord(ctx, "account", {
        ...fields,
        id: existing.some((row) => row.id === stable) ? fields.id : stable,
        kind: "vault",
        name: names[tier],
        subtype: tier,
        currency: profile.currency,
        archived: false,
      });
      ids[tier] = vault.id;
      created.push(tier);
    }
    if (created.includes("monthly")) {
      await writeDetail(ctx, ids.monthly, { sweepToId: ids.yearly, sweepEvery: "monthly", lastSweep: today });
    }
    if (created.includes("yearly")) {
      await writeDetail(ctx, ids.yearly, {
        sweepToId: ids.permanent,
        sweepEvery: "yearly",
        lastSweep: today,
      });
    }
    return ids;
  },
});

export const createVault = defineWrite({
  name: "finance.create_vault",
  description: "Create a custom vault.",
  scope: "finance",
  input: z.object({ name }),
  run: async (ctx, input) => {
    const vault = await openAccount(ctx, "vault", input.name, null);
    await writeDetail(ctx, vault.id, {});
    return vault;
  },
});

export const setVaultSweep = defineWrite({
  name: "finance.set_vault_sweep",
  description:
    "Move a vault's balance into another vault at the start of each month or year. Pass null to turn it off.",
  scope: "finance",
  input: z.object({
    id: idSchema,
    sweep: z.object({ toId: idSchema, every: sweepPeriodSchema }).nullable(),
  }),
  run: async (ctx, { id, sweep }) => {
    const profile = await requireProfile(ctx.tx);
    await requireActive(ctx.tx, id, ["vault"]);
    if (!sweep) return writeDetail(ctx, id, { sweepToId: null, sweepEvery: null, lastSweep: null });
    await requireActive(ctx.tx, sweep.toId, ["vault"]);
    const extra = await details(ctx.tx);
    const vaults = (await accountsOfKind(ctx.tx, ["vault"])).map((vault) => ({
      id: vault.id,
      sweepToId: extra.get(vault.id)?.sweepToId ?? null,
    }));
    if (createsSweepLoop(vaults, id, sweep.toId)) {
      throw new ActionError("invalid_input", "Vault sweeps cannot form a loop");
    }
    return writeDetail(ctx, id, {
      sweepToId: sweep.toId,
      sweepEvery: sweep.every,
      lastSweep: dateKey(ctx.now(), profile.timeZone),
    });
  },
});

export const createGoal = defineWrite({
  name: "finance.create_goal",
  description: "Create a savings goal. An opening balance records money already set aside.",
  scope: "finance",
  input: z.object({
    name,
    targetAmount: amount,
    deadline: dateKeySchema.nullable().default(null),
    openingBalance: minorAmountSchema.nonnegative().default(0),
  }),
  run: async (ctx, input) => {
    const goal = await openAccount(ctx, "goal", input.name, null);
    await writeDetail(ctx, goal.id, { targetAmount: input.targetAmount, deadline: input.deadline });
    if (input.openingBalance > 0) await adjust(ctx, goal, input.openingBalance);
    return goal;
  },
});

export const updateAsset = defineWrite({
  name: "finance.update_asset",
  description: "Edit a vault, savings goal, investment, or debt.",
  scope: "finance",
  input: z.object({
    id: idSchema,
    name: name.optional(),
    targetAmount: amount.optional(),
    deadline: dateKeySchema.nullable().optional(),
    investmentType: investmentTypeSchema.optional(),
    note: note.optional(),
  }),
  run: async (ctx, input) => {
    const account = await requireActive(ctx.tx, input.id, ASSET_KINDS);
    if (input.investmentType && account.kind !== "investment") {
      throw new ActionError("invalid_input", "Only investments have an investment type");
    }
    const next = await patchRecord(ctx, "account", account, {
      name: input.name,
      subtype: input.investmentType,
    });
    if (input.targetAmount !== undefined || input.deadline !== undefined || input.note !== undefined) {
      await writeDetail(ctx, account.id, {
        targetAmount: input.targetAmount,
        deadline: input.deadline,
        note: input.note,
      });
    }
    return next;
  },
});

export const archiveAsset = defineWrite({
  name: "finance.archive_asset",
  description: "Archive a vault, savings goal, investment, or debt with a zero balance.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    const account = await requireActive(ctx.tx, id, ASSET_KINDS);
    if ((await balanceOf(ctx.tx, id)) !== 0) {
      throw new ActionError("conflict", "Move or clear the balance before archiving it");
    }
    await patchRecord(ctx, "account", account, { archived: true });
    for (const detail of (await details(ctx.tx)).values()) {
      if (detail.sweepToId === id) {
        await writeDetail(ctx, detail.id, { sweepToId: null, sweepEvery: null, lastSweep: null });
      }
    }
    return { id };
  },
});

export const depositSavings = defineWrite({
  name: "finance.deposit_savings",
  description: "Move money from a wallet into a vault or savings goal.",
  scope: "finance",
  input: z.object({ id: idSchema, ...movement }),
  run: async (ctx, input) => {
    const target = await requireActive(ctx.tx, input.id, ["vault", "goal"]);
    const wallet = await requireActive(ctx.tx, input.walletId, ["wallet"]);
    const entry = await transfer(ctx, wallet, target, input.amount, timing(input));
    await setXp(ctx, "finance", entry.id, XP_REWARDS.finance);
    return entry;
  },
});

export const withdrawSavings = defineWrite({
  name: "finance.withdraw_savings",
  description: "Move money from a vault or savings goal back into a wallet.",
  scope: "finance",
  input: z.object({ id: idSchema, ...movement }),
  run: async (ctx, input) => {
    const source = await requireActive(ctx.tx, input.id, ["vault", "goal"]);
    const wallet = await requireActive(ctx.tx, input.walletId, ["wallet"]);
    ensureFunds(source, await balanceOf(ctx.tx, source.id), input.amount);
    return transfer(ctx, source, wallet, input.amount, timing(input));
  },
});

export const listInvestments = defineRead({
  name: "finance.list_investments",
  description: "List investments with cost basis, gain, and value history.",
  scope: "finance",
  input: z.object({}),
  run: async (ctx) => {
    const rows = await accountsOfKind(ctx.db, ["investment"]);
    const entries = await entriesFor(
      ctx.db,
      rows.map((row) => row.id),
    );
    const extra = await details(ctx.db);
    const investments = rows.map((row) => {
      const own = entries.filter((entry) => entry.fromAccountId === row.id || entry.toAccountId === row.id);
      const result = replayInvestment(row.id, own, extra.get(row.id));
      return { ...row, ...result, history: result.history.slice(0, 50) };
    });
    const value = investments.reduce((sum, item) => sum + item.value, 0);
    const basis = investments.reduce((sum, item) => sum + item.basis, 0);
    return {
      investments: investments.sort((a, b) => b.value - a.value),
      value,
      basis,
      gain: value - basis,
      roi: basis > 0 ? (value - basis) / basis : 0,
      series: valueSeries(new Set(rows.map((row) => row.id)), entries),
    };
  },
});

export const createInvestment = defineWrite({
  name: "finance.create_investment",
  description:
    "Add an investment. With walletId the purchase is paid from that wallet. Without it, the investment is recorded as already owned.",
  scope: "finance",
  input: z.object({
    name,
    type: investmentTypeSchema.default("other"),
    amount,
    walletId: idSchema.nullable().default(null),
    occurredAt: timestampSchema.optional(),
  }),
  run: async (ctx, input) => {
    const wallet = input.walletId ? await requireActive(ctx.tx, input.walletId, ["wallet"]) : null;
    const investment = await openAccount(ctx, "investment", input.name, input.type);
    const when = timing({ note: "", occurredAt: input.occurredAt });
    if (wallet) {
      await writeDetail(ctx, investment.id, {});
      const entry = await transfer(ctx, wallet, investment, input.amount, when);
      await setXp(ctx, "finance", entry.id, XP_REWARDS.finance);
    } else {
      const entry = await adjust(ctx, investment, input.amount, when);
      await writeDetail(ctx, investment.id, { basis: input.amount, basisAt: entry.createdAt });
    }
    return investment;
  },
});

export const buyInvestment = defineWrite({
  name: "finance.buy_investment",
  description: "Invest more money from a wallet into an existing investment.",
  scope: "finance",
  input: z.object({ id: idSchema, ...movement }),
  run: async (ctx, input) => {
    const investment = await requireActive(ctx.tx, input.id, ["investment"]);
    const wallet = await requireActive(ctx.tx, input.walletId, ["wallet"]);
    const entry = await transfer(ctx, wallet, investment, input.amount, {
      ...timing(input),
      ...(await afterSnapshot(ctx, investment.id)),
    });
    await setXp(ctx, "finance", entry.id, XP_REWARDS.finance);
    return entry;
  },
});

export const sellInvestment = defineWrite({
  name: "finance.sell_investment",
  description: "Sell part or all of an investment and move the money into a wallet.",
  scope: "finance",
  input: z.object({ id: idSchema, ...movement }),
  run: async (ctx, input) => {
    const investment = await requireActive(ctx.tx, input.id, ["investment"]);
    const wallet = await requireActive(ctx.tx, input.walletId, ["wallet"]);
    ensureFunds(investment, await balanceOf(ctx.tx, investment.id), input.amount);
    return transfer(ctx, investment, wallet, input.amount, {
      ...timing(input),
      ...(await afterSnapshot(ctx, investment.id)),
    });
  },
});

export const updateInvestmentValue = defineWrite({
  name: "finance.update_investment_value",
  description: "Record the current market value of an investment.",
  scope: "finance",
  input: z.object({ id: idSchema, value: minorAmountSchema.nonnegative() }),
  run: async (ctx, input) => {
    const investment = await requireActive(ctx.tx, input.id, ["investment"]);
    const delta = input.value - (await balanceOf(ctx.tx, investment.id));
    if (delta === 0) return { entry: null };
    return { entry: await adjust(ctx, investment, delta, await afterSnapshot(ctx, investment.id)) };
  },
});

export const listDebts = defineRead({
  name: "finance.list_debts",
  description: "List money the user lent or borrowed, with what remains.",
  scope: "finance",
  input: z.object({ includeSettled: z.boolean().default(true) }),
  run: async (ctx, input) => {
    const rows = await accountsOfKind(ctx.db, ["debt"]);
    const entries = await entriesFor(
      ctx.db,
      rows.map((row) => row.id),
    );
    const extra = await details(ctx.db);
    const all = rows.map((row) => {
      const own = entries.filter((entry) => entry.fromAccountId === row.id || entry.toAccountId === row.id);
      const detail = extra.get(row.id);
      const type = row.subtype === "lent" ? ("lent" as const) : ("borrowed" as const);
      const totals = debtTotals(row.id, type === "lent", own, detail?.targetAmount ?? null);
      return {
        ...row,
        type,
        ...totals,
        settled: totals.remaining === 0,
        dueDate: detail?.deadline ?? null,
        note: detail?.note ?? "",
        startedAt: own.reduce((min, entry) => Math.min(min, entry.occurredAt), row.createdAt),
      };
    });
    const sum = (type: "lent" | "borrowed") =>
      all.filter((debt) => debt.type === type).reduce((total, debt) => total + debt.remaining, 0);
    return {
      debts: all.filter((debt) => input.includeSettled || !debt.settled).reverse(),
      lent: sum("lent"),
      borrowed: sum("borrowed"),
    };
  },
});

export const createDebt = defineWrite({
  name: "finance.create_debt",
  description:
    "Record money lent to or borrowed from someone. With walletId the money moves through that wallet as a transfer.",
  scope: "finance",
  input: z.object({
    name,
    type: debtTypeSchema,
    amount,
    walletId: idSchema.nullable().default(null),
    dueDate: dateKeySchema.nullable().default(null),
    note: note.default(""),
    occurredAt: timestampSchema.optional(),
  }),
  run: async (ctx, input) => {
    const wallet = input.walletId ? await requireActive(ctx.tx, input.walletId, ["wallet"]) : null;
    const debt = await openAccount(ctx, "debt", input.name, input.type);
    await writeDetail(ctx, debt.id, {
      targetAmount: input.amount,
      deadline: input.dueDate,
      note: input.note,
    });
    const when = timing({ note: "", occurredAt: input.occurredAt });
    const lent = input.type === "lent";
    if (wallet) await transfer(ctx, lent ? wallet : debt, lent ? debt : wallet, input.amount, when);
    else await adjust(ctx, debt, lent ? input.amount : -input.amount, when);
    return debt;
  },
});

export const repayDebt = defineWrite({
  name: "finance.repay_debt",
  description: "Record a repayment. Lent money returns to the wallet, and borrowed money is paid from it.",
  scope: "finance",
  input: z.object({ id: idSchema, ...movement }),
  run: async (ctx, input) => {
    const debt = await requireActive(ctx.tx, input.id, ["debt"]);
    const wallet = await requireActive(ctx.tx, input.walletId, ["wallet"]);
    const lent = debt.subtype === "lent";
    const balance = await balanceOf(ctx.tx, debt.id);
    const remaining = lent ? balance : -balance;
    if (input.amount > remaining)
      throw new ActionError("conflict", "The repayment is more than what remains");
    const entry = await transfer(
      ctx,
      lent ? debt : wallet,
      lent ? wallet : debt,
      input.amount,
      timing(input),
    );
    await setXp(ctx, "finance", entry.id, XP_REWARDS.finance);
    return entry;
  },
});

export const writeOffDebt = defineWrite({
  name: "finance.write_off_debt",
  description: "Close the rest of a debt without moving money.",
  scope: "finance",
  input: z.object({ id: idSchema, note: note.default("") }),
  run: async (ctx, input) => {
    const debt = await requireActive(ctx.tx, input.id, ["debt"]);
    const balance = await balanceOf(ctx.tx, debt.id);
    if (balance === 0) throw new ActionError("conflict", "This debt is already settled");
    return adjust(ctx, debt, -balance, { note: input.note });
  },
});
