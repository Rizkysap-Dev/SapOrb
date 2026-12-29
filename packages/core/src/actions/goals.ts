import { idSchema, type MissionStep, missionFields, stepFields } from "@saporb/contracts";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Orm, Transaction } from "../db/database";
import { missionSteps, missions } from "../db/schema";
import { dateKey, daysBetween, shiftDateKey } from "../growth/calendar";
import { XP_REWARDS } from "../growth/progress";
import { createRecord, patchRecord, removeRecord, requireRecord, setXp } from "../growth/records";
import { requireProfile } from "./helpers";
import { defineRead, defineWrite, type WriteContext } from "./registry";

const newStep = z.object({ title: stepFields.title, notes: stepFields.notes.default("") });

function stepsOf(db: Orm | Transaction, missionId: string) {
  return db
    .select()
    .from(missionSteps)
    .where(and(eq(missionSteps.missionId, missionId), isNull(missionSteps.deletedAt)))
    .orderBy(asc(missionSteps.position), asc(missionSteps.createdAt))
    .all();
}

async function appendSteps(ctx: WriteContext, missionId: string, items: z.output<typeof newStep>[]) {
  const existing = await stepsOf(ctx.tx, missionId);
  let position = (existing.at(-1)?.position ?? -1) + 1;
  const created: MissionStep[] = [];
  for (const item of items) {
    created.push(
      await createRecord(ctx, "mission_step", { ...item, missionId, position: position++, completed: false }),
    );
  }
  return created;
}

export const listMissions = defineRead({
  name: "goals.list_missions",
  description: "List long-term missions with their steps and progress.",
  scope: "goals",
  input: z.object({ id: idSchema.optional() }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.db);
    const today = dateKey(ctx.now(), profile.timeZone);
    const rows = await ctx.db
      .select()
      .from(missions)
      .where(and(isNull(missions.deletedAt), input.id ? eq(missions.id, input.id) : undefined))
      .orderBy(asc(missions.deadline), asc(missions.createdAt));
    const steps = await ctx.db
      .select()
      .from(missionSteps)
      .where(isNull(missionSteps.deletedAt))
      .orderBy(asc(missionSteps.position), asc(missionSteps.createdAt));
    return rows.map((mission) => {
      const own = steps.filter((step) => step.missionId === mission.id);
      return {
        ...mission,
        steps: own,
        completed: own.filter((step) => step.completed).length,
        daysLeft: daysBetween(today, mission.deadline),
      };
    });
  },
});

export const createMissionPlan = defineWrite({
  name: "goals.create_mission_plan",
  description:
    "Create a long-term mission together with its ordered steps. The deadline defaults to one year.",
  scope: "goals",
  input: z.object({
    title: missionFields.title,
    description: missionFields.description.default(""),
    category: missionFields.category.default("personal"),
    deadline: missionFields.deadline.optional(),
    steps: z.array(newStep).max(60).default([]),
  }),
  run: async (ctx, { steps, ...input }) => {
    const profile = await requireProfile(ctx.tx);
    const deadline = input.deadline ?? shiftDateKey(dateKey(ctx.now(), profile.timeZone), 365);
    const mission = await createRecord(ctx, "mission", { ...input, deadline });
    return { ...mission, steps: await appendSteps(ctx, mission.id, steps) };
  },
});

export const updateMission = defineWrite({
  name: "goals.update_mission",
  description: "Edit a mission.",
  scope: "goals",
  input: z.object({
    id: idSchema,
    title: missionFields.title.optional(),
    description: missionFields.description.optional(),
    category: missionFields.category.optional(),
    deadline: missionFields.deadline.optional(),
  }),
  run: async (ctx, { id, ...changes }) =>
    patchRecord(ctx, "mission", await requireRecord(ctx.tx, "mission", id), changes),
});

export const deleteMission = defineWrite({
  name: "goals.delete_mission",
  description: "Delete a mission and its steps.",
  scope: "goals",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    const mission = await requireRecord(ctx.tx, "mission", id);
    for (const step of await stepsOf(ctx.tx, id)) await removeRecord(ctx, "mission_step", step);
    await removeRecord(ctx, "mission", mission);
    return { id };
  },
});

export const addMissionSteps = defineWrite({
  name: "goals.add_mission_steps",
  description: "Add one or more steps to the end of a mission.",
  scope: "goals",
  input: z.object({ missionId: idSchema, steps: z.array(newStep).min(1).max(60) }),
  run: async (ctx, input) => {
    await requireRecord(ctx.tx, "mission", input.missionId);
    return { steps: await appendSteps(ctx, input.missionId, input.steps) };
  },
});

export const updateMissionStep = defineWrite({
  name: "goals.update_mission_step",
  description: "Edit a mission step or mark it as completed.",
  scope: "goals",
  input: z.object({
    id: idSchema,
    title: stepFields.title.optional(),
    notes: stepFields.notes.optional(),
    completed: z.boolean().optional(),
  }),
  run: async (ctx, { id, ...changes }) => {
    const step = await requireRecord(ctx.tx, "mission_step", id);
    const next = await patchRecord(ctx, "mission_step", step, changes);
    if (next.completed !== step.completed) {
      await setXp(ctx, "step", id, next.completed ? XP_REWARDS.step : null);
    }
    return next;
  },
});

export const deleteMissionStep = defineWrite({
  name: "goals.delete_mission_step",
  description: "Delete a mission step.",
  scope: "goals",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "mission_step", await requireRecord(ctx.tx, "mission_step", id));
    return { id };
  },
});
