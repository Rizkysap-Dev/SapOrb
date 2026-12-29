import { idSchema, minorAmountSchema } from "@saporb/contracts";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Transaction } from "../db/database";
import { budgets, categories, categoryLimits } from "../db/schema";
import { newSyncFields, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite, type WriteContext } from "./registry";

const budgetFields = {
  name: z.string().trim().min(1).max(60),
  monthlyLimit: minorAmountSchema.positive(),
  note: z.string().trim().max(500),
};

async function requireBudget(tx: Transaction, id: string) {
  const budget = await tx
    .select()
    .from(budgets)
    .where(and(eq(budgets.id, id), isNull(budgets.deletedAt)))
    .get();
  if (!budget) throw new ActionError("not_found", `Budget ${id} was not found`);
  return budget;
}

async function activate(ctx: WriteContext, id: string) {
  const rows = await ctx.tx.select().from(budgets).where(isNull(budgets.deletedAt));
  for (const row of rows) {
    const active = row.id === id;
    if (row.active === active) continue;
    await ctx.tx.update(budgets).set({ active, updatedAt: ctx.now() }).where(eq(budgets.id, row.id));
    await ctx.track("budget", row.id);
  }
}

export const listBudgets = defineRead({
  name: "finance.list_budgets",
  description: "List monthly budget scenarios and per-category limits.",
  scope: "finance",
  input: z.object({}),
  run: async (ctx) => ({
    budgets: await ctx.db.select().from(budgets).where(isNull(budgets.deletedAt)).orderBy(budgets.createdAt),
    limits: await ctx.db.select().from(categoryLimits).where(isNull(categoryLimits.deletedAt)),
  }),
});

export const createBudget = defineWrite({
  name: "finance.create_budget",
  description: "Create a monthly budget scenario and make it active.",
  scope: "finance",
  input: z.object({ ...budgetFields, note: budgetFields.note.default("") }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.tx);
    const budget = { ...newSyncFields(ctx), ...input, currency: profile.currency, active: false };
    await ctx.tx.insert(budgets).values(budget);
    await ctx.track("budget", budget.id);
    await activate(ctx, budget.id);
    return { ...budget, active: true };
  },
});

export const updateBudget = defineWrite({
  name: "finance.update_budget",
  description: "Update a monthly budget scenario.",
  scope: "finance",
  input: z.object({
    id: idSchema,
    name: budgetFields.name.optional(),
    monthlyLimit: budgetFields.monthlyLimit.optional(),
    note: budgetFields.note.optional(),
  }),
  run: async (ctx, input) => {
    const budget = await requireBudget(ctx.tx, input.id);
    const next = {
      ...budget,
      name: input.name ?? budget.name,
      monthlyLimit: input.monthlyLimit ?? budget.monthlyLimit,
      note: input.note ?? budget.note,
      updatedAt: ctx.now(),
    };
    await ctx.tx.update(budgets).set(next).where(eq(budgets.id, budget.id));
    await ctx.track("budget", budget.id);
    return next;
  },
});

export const activateBudget = defineWrite({
  name: "finance.activate_budget",
  description: "Make a budget scenario the active one.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    await requireBudget(ctx.tx, input.id);
    await activate(ctx, input.id);
    return { id: input.id };
  },
});

export const deleteBudget = defineWrite({
  name: "finance.delete_budget",
  description: "Delete a budget scenario. Another scenario becomes active if needed.",
  scope: "finance",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const budget = await requireBudget(ctx.tx, input.id);
    const now = ctx.now();
    await ctx.tx
      .update(budgets)
      .set({ active: false, deletedAt: now, updatedAt: now })
      .where(eq(budgets.id, budget.id));
    await ctx.track("budget", budget.id);
    if (budget.active) {
      const next = await ctx.tx
        .select()
        .from(budgets)
        .where(isNull(budgets.deletedAt))
        .orderBy(budgets.createdAt)
        .get();
      if (next) await activate(ctx, next.id);
    }
    return { id: budget.id };
  },
});

export const setCategoryLimits = defineWrite({
  name: "finance.set_category_limits",
  description: "Set monthly spending limits for expense categories. A limit of 0 removes it.",
  scope: "finance",
  input: z.object({
    limits: z
      .array(z.object({ categoryId: idSchema, monthlyLimit: minorAmountSchema.nonnegative() }))
      .min(1)
      .max(200),
  }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.tx);
    for (const { categoryId, monthlyLimit } of input.limits) {
      const category = await ctx.tx
        .select()
        .from(categories)
        .where(and(eq(categories.id, categoryId), isNull(categories.deletedAt)))
        .get();
      if (!category) throw new ActionError("not_found", `Category ${categoryId} was not found`);
      if (category.kind !== "expense") {
        throw new ActionError("invalid_input", "Limits can only be set on expense categories");
      }
      const existing = await ctx.tx
        .select()
        .from(categoryLimits)
        .where(and(eq(categoryLimits.categoryId, categoryId), isNull(categoryLimits.deletedAt)))
        .get();
      const now = ctx.now();
      if (existing) {
        if (existing.monthlyLimit === monthlyLimit) continue;
        await ctx.tx
          .update(categoryLimits)
          .set(monthlyLimit === 0 ? { deletedAt: now, updatedAt: now } : { monthlyLimit, updatedAt: now })
          .where(eq(categoryLimits.id, existing.id));
        await ctx.track("category_limit", existing.id);
      } else if (monthlyLimit > 0) {
        const row = { ...newSyncFields(ctx), categoryId, monthlyLimit, currency: profile.currency };
        await ctx.tx.insert(categoryLimits).values(row);
        await ctx.track("category_limit", row.id);
      }
    }
    return { updated: input.limits.length };
  },
});
