import { type Bill, billSchema, dateKeySchema, idSchema } from "@saporb/contracts";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { importLegacyFinance } from "../backup/legacyFinance";
import { accountDetails, accounts, billPayments, bills, ledgerEntries } from "../db/schema";
import { monthlyEquivalent, nextOccurrence, occurrencesUntil, sweepDue, sweepOrder } from "../finance/assets";
import { startOfDay } from "../finance/calendar";
import { accountsOfKind, post, requireActive, transfer, writeDetail } from "../finance/posting";
import { dateKey, daysBetween, parseDateKey } from "../growth/calendar";
import { XP_REWARDS } from "../growth/progress";
import { createRecord, patchRecord, removeRecord, requireRecord, saveRecord, setXp } from "../growth/records";
import { readEntity } from "../sync/entities";
import { loadBalances, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite, type WriteContext } from "./registry";

const fields = billSchema.shape;

async function checkCategory(ctx: WriteContext, id: string | null | undefined) {
  if (!id) return;
  const category = await requireRecord(ctx.tx, "category", id);
  if (category.kind !== "expense") throw new ActionError("invalid_input", "Bills need an expense category");
}

async function pay(ctx: WriteContext, bill: Bill, amount: number, accountId: string, occurredAt: number) {
  const wallet = await requireActive(ctx.tx, accountId, ["wallet"]);
  const category = bill.categoryId ? await readEntity(ctx.tx, "category", bill.categoryId) : null;
  // A stable ID keeps two devices from paying the same occurrence twice.
  const stable = `b-${bill.id}-${bill.nextDue}`;
  const taken = stable.length > 64 || (await readEntity(ctx.tx, "ledger_entry", stable)) !== null;
  const entry = await post(ctx, wallet, {
    ...(taken ? {} : { id: stable }),
    kind: "expense",
    amount,
    fromAccountId: wallet.id,
    toAccountId: null,
    categoryId: category && category.deletedAt === null ? category.id : null,
    merchant: bill.name,
    occurredAt,
  });
  await saveRecord(ctx, "bill_payment", {
    id: entry.id,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    deletedAt: null,
    billId: bill.id,
    dueDate: bill.nextDue,
  });
  const next = await patchRecord(ctx, "bill", bill, {
    nextDue: nextOccurrence(bill.anchorDate, bill.frequency, bill.nextDue),
  });
  return { entry, bill: next };
}

export const listBills = defineRead({
  name: "finance.list_bills",
  description: "List recurring bills with their next due dates.",
  scope: "finance",
  input: z.object({}),
  run: async (ctx) => {
    const profile = await requireProfile(ctx.db);
    const today = dateKey(ctx.now(), profile.timeZone);
    const rows = await ctx.db
      .select()
      .from(bills)
      .where(isNull(bills.deletedAt))
      .orderBy(asc(bills.nextDue), asc(bills.createdAt));
    const active = rows.filter((bill) => bill.active);
    return {
      bills: rows.map((bill) => ({ ...bill, daysUntilDue: daysBetween(today, bill.nextDue) })),
      monthlyTotal: active.reduce((sum, bill) => sum + monthlyEquivalent(bill), 0),
      dueSoon: active
        .filter((bill) => daysBetween(today, bill.nextDue) <= 7)
        .reduce((sum, bill) => sum + bill.amount, 0),
    };
  },
});

export const createBill = defineWrite({
  name: "finance.create_bill",
  description: "Create a recurring bill that repeats weekly, monthly, or yearly from its first due date.",
  scope: "finance",
  input: z.object({
    name: fields.name,
    amount: fields.amount,
    accountId: idSchema,
    categoryId: idSchema.nullable().default(null),
    frequency: fields.frequency.default("monthly"),
    dueDate: dateKeySchema,
    autoPay: z.boolean().default(false),
    remind: z.boolean().default(true),
  }),
  run: async (ctx, { dueDate, ...input }) => {
    const wallet = await requireActive(ctx.tx, input.accountId, ["wallet"]);
    await checkCategory(ctx, input.categoryId);
    return createRecord(ctx, "bill", {
      ...input,
      currency: wallet.currency,
      anchorDate: dueDate,
      nextDue: dueDate,
      active: true,
    });
  },
});

export const updateBill = defineWrite({
  name: "finance.update_bill",
  description: "Edit, pause, or resume a recurring bill. A new dueDate restarts the schedule from that date.",
  scope: "finance",
  input: z.object({
    id: idSchema,
    name: fields.name.optional(),
    amount: fields.amount.optional(),
    accountId: idSchema.optional(),
    categoryId: idSchema.nullable().optional(),
    frequency: fields.frequency.optional(),
    dueDate: dateKeySchema.optional(),
    autoPay: z.boolean().optional(),
    remind: z.boolean().optional(),
    active: z.boolean().optional(),
  }),
  run: async (ctx, { id, dueDate, ...changes }) => {
    const bill = await requireRecord(ctx.tx, "bill", id);
    if (changes.accountId && changes.accountId !== bill.accountId)
      await requireActive(ctx.tx, changes.accountId, ["wallet"]);
    if (changes.categoryId !== bill.categoryId) await checkCategory(ctx, changes.categoryId);
    let schedule: Partial<Bill> = {};
    if (dueDate) schedule = { anchorDate: dueDate, nextDue: dueDate };
    else if (changes.frequency && changes.frequency !== bill.frequency)
      schedule = { anchorDate: bill.nextDue };
    if (changes.active && !bill.active && !dueDate) {
      const profile = await requireProfile(ctx.tx);
      const today = dateKey(ctx.now(), profile.timeZone);
      if (bill.nextDue < today) {
        const anchor = schedule.anchorDate ?? bill.anchorDate;
        const frequency = changes.frequency ?? bill.frequency;
        const missed = occurrencesUntil(
          { anchorDate: anchor, frequency, nextDue: bill.nextDue },
          today,
          5000,
        );
        const last = missed.at(-1) ?? bill.nextDue;
        schedule.nextDue = last === today ? last : nextOccurrence(anchor, frequency, last);
      }
    }
    return patchRecord(ctx, "bill", bill, { ...changes, ...schedule });
  },
});

export const deleteBill = defineWrite({
  name: "finance.delete_bill",
  description: "Delete a recurring bill. Past payments stay in the ledger.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "bill", await requireRecord(ctx.tx, "bill", id));
    return { id };
  },
});

export const payBill = defineWrite({
  name: "finance.pay_bill",
  description: "Record the next payment of a bill as an expense and move to the following due date.",
  scope: "finance",
  input: z.object({ id: idSchema, amount: fields.amount.optional(), accountId: idSchema.optional() }),
  run: async (ctx, input) => {
    const bill = await requireRecord(ctx.tx, "bill", input.id);
    const result = await pay(
      ctx,
      bill,
      input.amount ?? bill.amount,
      input.accountId ?? bill.accountId,
      ctx.now(),
    );
    await setXp(ctx, "finance", result.entry.id, XP_REWARDS.finance);
    return result;
  },
});

export const skipBill = defineWrite({
  name: "finance.skip_bill",
  description: "Skip the next occurrence of a bill without recording a payment.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    const bill = await requireRecord(ctx.tx, "bill", id);
    return patchRecord(ctx, "bill", bill, {
      nextDue: nextOccurrence(bill.anchorDate, bill.frequency, bill.nextDue),
    });
  },
});

export const runFinanceAutomation = defineWrite({
  name: "finance.run_automation",
  description: "Run due vault sweeps and pay due bills that are set to auto-pay.",
  scope: "finance",
  localOnly: true,
  input: z.object({}),
  run: async (ctx) => {
    const profile = await requireProfile(ctx.tx);
    const now = ctx.now();
    const today = dateKey(now, profile.timeZone);

    let sweeps = 0;
    const vaults = new Map((await accountsOfKind(ctx.tx, ["vault"])).map((vault) => [vault.id, vault]));
    const rules = (await ctx.tx.select().from(accountDetails).where(isNull(accountDetails.deletedAt))).filter(
      (rule) => vaults.has(rule.id) && rule.sweepToId && rule.sweepEvery && rule.lastSweep,
    );
    for (const rule of sweepOrder(rules)) {
      const from = vaults.get(rule.id);
      const to = vaults.get(rule.sweepToId as string);
      if (!from || !to || !rule.sweepEvery || !rule.lastSweep) continue;
      if (!sweepDue(rule.sweepEvery, rule.lastSweep, today)) continue;
      const balance = (await loadBalances(ctx.tx)).get(from.id) ?? 0;
      if (balance > 0) {
        const period = today.slice(0, rule.sweepEvery === "monthly" ? 7 : 4);
        const stable = `s-${from.id}-${period}`;
        const taken = stable.length > 64 || (await readEntity(ctx.tx, "ledger_entry", stable)) !== null;
        await transfer(ctx, from, to, balance, taken ? {} : { id: stable });
        sweeps++;
      }
      await writeDetail(ctx, from.id, { lastSweep: today });
    }

    let payments = 0;
    const due = await ctx.tx
      .select({ bill: bills })
      .from(bills)
      .innerJoin(accounts, eq(accounts.id, bills.accountId))
      .where(
        and(
          isNull(bills.deletedAt),
          eq(bills.active, true),
          eq(bills.autoPay, true),
          eq(accounts.archived, false),
          isNull(accounts.deletedAt),
        ),
      );
    for (const { bill } of due) {
      let current = bill;
      for (const date of occurrencesUntil(bill, today, 24)) {
        const at = Math.min(now, startOfDay(parseDateKey(date), profile.timeZone) + 9 * 3_600_000);
        current = (await pay(ctx, current, current.amount, current.accountId, at)).bill;
        payments++;
      }
    }
    return { sweeps, payments };
  },
});

export const listBillPayments = defineRead({
  name: "finance.list_bill_payments",
  description: "List payments recorded for a bill.",
  scope: "finance",
  localOnly: true,
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    const rows = await ctx.db
      .select({ entry: ledgerEntries })
      .from(billPayments)
      .innerJoin(ledgerEntries, eq(ledgerEntries.id, billPayments.id))
      .where(and(eq(billPayments.billId, id), isNull(ledgerEntries.deletedAt)))
      .orderBy(asc(ledgerEntries.occurredAt));
    return rows
      .map((row) => row.entry)
      .reverse()
      .slice(0, 12);
  },
});

export const migrateLegacyFinance = defineWrite({
  name: "finance.migrate_legacy",
  description: "Move finance details preserved from a prototype import into the finance tables.",
  scope: "finance",
  localOnly: true,
  input: z.object({}),
  run: async (ctx) => ({ imported: await importLegacyFinance(ctx) }),
});
