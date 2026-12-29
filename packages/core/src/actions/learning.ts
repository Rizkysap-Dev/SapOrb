import { idSchema, type LearningModule, stepFields, subjectFields } from "@saporb/contracts";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Orm, Transaction } from "../db/database";
import { learningModules, subjects } from "../db/schema";
import { XP_REWARDS } from "../growth/progress";
import { createRecord, patchRecord, removeRecord, requireRecord, setXp } from "../growth/records";
import { requireProfile } from "./helpers";
import { defineRead, defineWrite, type WriteContext } from "./registry";

const newModule = z.object({ title: stepFields.title, notes: stepFields.notes.default("") });

function modulesOf(db: Orm | Transaction, subjectId: string) {
  return db
    .select()
    .from(learningModules)
    .where(and(eq(learningModules.subjectId, subjectId), isNull(learningModules.deletedAt)))
    .orderBy(asc(learningModules.position), asc(learningModules.createdAt))
    .all();
}

async function appendModules(ctx: WriteContext, subjectId: string, items: z.output<typeof newModule>[]) {
  const existing = await modulesOf(ctx.tx, subjectId);
  let position = (existing.at(-1)?.position ?? -1) + 1;
  const created: LearningModule[] = [];
  for (const item of items) {
    created.push(
      await createRecord(ctx, "learning_module", {
        ...item,
        subjectId,
        position: position++,
        completed: false,
      }),
    );
  }
  return created;
}

export const listSubjects = defineRead({
  name: "learning.list_subjects",
  description: "List learning subjects with their modules and progress.",
  scope: "learning",
  input: z.object({ id: idSchema.optional() }),
  run: async (ctx, input) => {
    const rows = await ctx.db
      .select()
      .from(subjects)
      .where(and(isNull(subjects.deletedAt), input.id ? eq(subjects.id, input.id) : undefined))
      .orderBy(desc(subjects.createdAt));
    const modules = await ctx.db
      .select()
      .from(learningModules)
      .where(isNull(learningModules.deletedAt))
      .orderBy(asc(learningModules.position), asc(learningModules.createdAt));
    return rows.map((subject) => {
      const own = modules.filter((module) => module.subjectId === subject.id);
      return { ...subject, modules: own, completed: own.filter((module) => module.completed).length };
    });
  },
});

export const createLearningPlan = defineWrite({
  name: "learning.create_learning_plan",
  description: "Create a learning subject together with its ordered modules.",
  scope: "learning",
  input: z.object({
    name: subjectFields.name,
    description: subjectFields.description.default(""),
    modules: z.array(newModule).max(60).default([]),
  }),
  run: async (ctx, { modules, ...input }) => {
    await requireProfile(ctx.tx);
    const subject = await createRecord(ctx, "subject", input);
    return { ...subject, modules: await appendModules(ctx, subject.id, modules) };
  },
});

export const updateSubject = defineWrite({
  name: "learning.update_subject",
  description: "Edit a learning subject.",
  scope: "learning",
  input: z.object({
    id: idSchema,
    name: subjectFields.name.optional(),
    description: subjectFields.description.optional(),
  }),
  run: async (ctx, { id, ...changes }) =>
    patchRecord(ctx, "subject", await requireRecord(ctx.tx, "subject", id), changes),
});

export const deleteSubject = defineWrite({
  name: "learning.delete_subject",
  description: "Delete a learning subject and its modules.",
  scope: "learning",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    const subject = await requireRecord(ctx.tx, "subject", id);
    for (const module of await modulesOf(ctx.tx, id)) await removeRecord(ctx, "learning_module", module);
    await removeRecord(ctx, "subject", subject);
    return { id };
  },
});

export const addModules = defineWrite({
  name: "learning.add_modules",
  description: "Add one or more modules to the end of a learning subject.",
  scope: "learning",
  input: z.object({ subjectId: idSchema, modules: z.array(newModule).min(1).max(60) }),
  run: async (ctx, input) => {
    await requireRecord(ctx.tx, "subject", input.subjectId);
    return { modules: await appendModules(ctx, input.subjectId, input.modules) };
  },
});

export const updateModule = defineWrite({
  name: "learning.update_module",
  description: "Edit a learning module or mark it as completed.",
  scope: "learning",
  input: z.object({
    id: idSchema,
    title: stepFields.title.optional(),
    notes: stepFields.notes.optional(),
    completed: z.boolean().optional(),
  }),
  run: async (ctx, { id, ...changes }) => {
    const module = await requireRecord(ctx.tx, "learning_module", id);
    const next = await patchRecord(ctx, "learning_module", module, changes);
    if (next.completed !== module.completed) {
      await setXp(ctx, "module", id, next.completed ? XP_REWARDS.module : null);
    }
    return next;
  },
});

export const deleteModule = defineWrite({
  name: "learning.delete_module",
  description: "Delete a learning module.",
  scope: "learning",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "learning_module", await requireRecord(ctx.tx, "learning_module", id));
    return { id };
  },
});
