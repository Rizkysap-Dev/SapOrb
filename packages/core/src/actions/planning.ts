import {
  type AgendaItem,
  activityFields,
  dateKeySchema,
  focusSessionSchema,
  idSchema,
  timestampSchema,
  weekdaySchema,
} from "@saporb/contracts";
import { and, asc, desc, eq, gte, isNull, lt, lte, type SQL } from "drizzle-orm";
import { z } from "zod";
import { agendaItems, focusSessions, templateActivities } from "../db/schema";
import { startOfDay } from "../finance/calendar";
import { dateKey, daysBetween, parseDateKey, shiftDateKey, toMinutes, weekdayOf } from "../growth/calendar";
import { ACTIVITY_EMOJI, focusXp, XP_REWARDS } from "../growth/progress";
import { createRecord, patchRecord, removeRecord, requireRecord, setXp } from "../growth/records";
import { requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite, type WriteContext } from "./registry";

const newActivity = {
  title: activityFields.title,
  category: activityFields.category.default("personal"),
  emoji: activityFields.emoji.optional(),
  startTime: activityFields.startTime,
  endTime: activityFields.endTime,
  notes: activityFields.notes.default(""),
};

const activityChanges = {
  id: idSchema,
  title: activityFields.title.optional(),
  category: activityFields.category.optional(),
  emoji: activityFields.emoji.optional(),
  startTime: activityFields.startTime.optional(),
  endTime: activityFields.endTime.optional(),
  notes: activityFields.notes.optional(),
};

function checkTimes(item: { startTime: string; endTime: string }) {
  if (toMinutes(item.endTime) <= toMinutes(item.startTime)) {
    throw new ActionError("invalid_input", "The end time must be after the start time");
  }
}

const withEmoji = <T extends { category: keyof typeof ACTIVITY_EMOJI; emoji?: string }>(item: T) => ({
  ...item,
  emoji: item.emoji || ACTIVITY_EMOJI[item.category],
});

const agendaInput = z.object({ ...newActivity, date: dateKeySchema });

function addAgendaItem(ctx: WriteContext, input: z.output<typeof agendaInput>): Promise<AgendaItem> {
  checkTimes(input);
  return createRecord(ctx, "agenda_item", { ...withEmoji(input), completed: false });
}

const onDate = (date: string) => and(eq(agendaItems.date, date), isNull(agendaItems.deletedAt));

export const listAgenda = defineRead({
  name: "planning.list_agenda",
  description: "List agenda items between two dates. Defaults to today.",
  scope: "planning",
  input: z.object({ from: dateKeySchema.optional(), to: dateKeySchema.optional() }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.db);
    const from = input.from ?? dateKey(ctx.now(), profile.timeZone);
    const to = input.to ?? from;
    const span = daysBetween(from, to);
    if (span < 0 || span > 92) throw new ActionError("invalid_input", "Choose a range of up to 93 days");
    return ctx.db
      .select()
      .from(agendaItems)
      .where(and(gte(agendaItems.date, from), lte(agendaItems.date, to), isNull(agendaItems.deletedAt)))
      .orderBy(asc(agendaItems.date), asc(agendaItems.startTime));
  },
});

export const getAgendaItem = defineRead({
  name: "planning.get_agenda_item",
  description: "Get one agenda item.",
  scope: "planning",
  localOnly: true,
  input: z.object({ id: idSchema }),
  run: (ctx, input) => requireRecord(ctx.db, "agenda_item", input.id),
});

export const createAgendaItem = defineWrite({
  name: "planning.create_agenda_item",
  description: "Add an item to the agenda. Defaults to today.",
  scope: "planning",
  input: z.object({ ...newActivity, date: dateKeySchema.optional() }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.tx);
    return addAgendaItem(ctx, { ...input, date: input.date ?? dateKey(ctx.now(), profile.timeZone) });
  },
});

export const updateAgendaItem = defineWrite({
  name: "planning.update_agenda_item",
  description: "Edit an agenda item or mark it as completed.",
  scope: "planning",
  input: z.object({
    ...activityChanges,
    date: dateKeySchema.optional(),
    completed: z.boolean().optional(),
  }),
  run: async (ctx, { id, ...changes }) => {
    const item = await requireRecord(ctx.tx, "agenda_item", id);
    checkTimes({ startTime: changes.startTime ?? item.startTime, endTime: changes.endTime ?? item.endTime });
    const next = await patchRecord(ctx, "agenda_item", item, changes);
    if (next.completed !== item.completed) {
      await setXp(ctx, "agenda_item", id, next.completed ? XP_REWARDS.agenda_item : null);
    }
    return next;
  },
});

export const deleteAgendaItem = defineWrite({
  name: "planning.delete_agenda_item",
  description: "Delete an agenda item.",
  scope: "planning",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "agenda_item", await requireRecord(ctx.tx, "agenda_item", id));
    return { id };
  },
});

export const planWeek = defineWrite({
  name: "planning.plan_week",
  description:
    "Add several agenda items across up to 7 days in one step. With replace, unfinished items on those dates are removed first.",
  scope: "planning",
  input: z.object({
    items: z.array(agendaInput).min(1).max(100),
    replace: z.boolean().default(false),
  }),
  run: async (ctx, input) => {
    await requireProfile(ctx.tx);
    const dates = [...new Set(input.items.map((item) => item.date))].sort();
    if (daysBetween(dates[0] as string, dates.at(-1) as string) > 6) {
      throw new ActionError("invalid_input", "All items must fall within 7 days");
    }
    if (input.replace) {
      for (const date of dates) {
        const rows = await ctx.tx
          .select()
          .from(agendaItems)
          .where(and(onDate(date), eq(agendaItems.completed, false)));
        for (const row of rows) await removeRecord(ctx, "agenda_item", row);
      }
    }
    const created: AgendaItem[] = [];
    for (const item of input.items) created.push(await addAgendaItem(ctx, item));
    return { items: created };
  },
});

const templateInput = z.object({ ...newActivity, weekday: weekdaySchema });

function addTemplate(ctx: WriteContext, input: z.output<typeof templateInput>) {
  checkTimes(input);
  return createRecord(ctx, "template_activity", withEmoji(input));
}

export const listTemplates = defineRead({
  name: "planning.list_templates",
  description: "List the weekly template of recurring agenda items.",
  scope: "planning",
  input: z.object({ weekday: weekdaySchema.optional() }),
  run: (ctx, input) =>
    ctx.db
      .select()
      .from(templateActivities)
      .where(
        and(
          isNull(templateActivities.deletedAt),
          input.weekday ? eq(templateActivities.weekday, input.weekday) : undefined,
        ),
      )
      .orderBy(asc(templateActivities.weekday), asc(templateActivities.startTime))
      .all(),
});

export const createTemplate = defineWrite({
  name: "planning.create_template",
  description: "Add an item to the weekly template.",
  scope: "planning",
  input: templateInput,
  run: async (ctx, input) => {
    await requireProfile(ctx.tx);
    return addTemplate(ctx, input);
  },
});

export const updateTemplate = defineWrite({
  name: "planning.update_template",
  description: "Edit an item in the weekly template.",
  scope: "planning",
  input: z.object({ ...activityChanges, weekday: weekdaySchema.optional() }),
  run: async (ctx, { id, ...changes }) => {
    const item = await requireRecord(ctx.tx, "template_activity", id);
    checkTimes({ startTime: changes.startTime ?? item.startTime, endTime: changes.endTime ?? item.endTime });
    return patchRecord(ctx, "template_activity", item, changes);
  },
});

export const deleteTemplate = defineWrite({
  name: "planning.delete_template",
  description: "Delete an item from the weekly template.",
  scope: "planning",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "template_activity", await requireRecord(ctx.tx, "template_activity", id));
    return { id };
  },
});

export const replaceTemplates = defineWrite({
  name: "planning.replace_templates",
  description: "Replace the whole weekly template.",
  scope: "planning",
  input: z.object({ items: z.array(templateInput).min(1).max(150) }),
  run: async (ctx, input) => {
    await requireProfile(ctx.tx);
    const rows = await ctx.tx.select().from(templateActivities).where(isNull(templateActivities.deletedAt));
    for (const row of rows) await removeRecord(ctx, "template_activity", row);
    for (const item of input.items) await addTemplate(ctx, item);
    return { count: input.items.length };
  },
});

export const applyTemplate = defineWrite({
  name: "planning.apply_template",
  description: "Copy the weekly template for a date into the agenda. Items already on that date are skipped.",
  scope: "planning",
  input: z.object({ date: dateKeySchema.optional() }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.tx);
    const date = input.date ?? dateKey(ctx.now(), profile.timeZone);
    const templates = await ctx.tx
      .select()
      .from(templateActivities)
      .where(and(eq(templateActivities.weekday, weekdayOf(date)), isNull(templateActivities.deletedAt)))
      .orderBy(asc(templateActivities.startTime));
    const existing = await ctx.tx.select().from(agendaItems).where(onDate(date));
    const created: AgendaItem[] = [];
    for (const { title, category, emoji, startTime, endTime, notes } of templates) {
      if (existing.some((item) => item.title === title && item.startTime === startTime)) continue;
      created.push(await addAgendaItem(ctx, { title, category, emoji, startTime, endTime, notes, date }));
    }
    return { items: created };
  },
});

export const listFocusSessions = defineRead({
  name: "planning.list_focus_sessions",
  description: "List focus sessions, newest first. Filter by date or by a linked subject or mission.",
  scope: "planning",
  input: z.object({
    from: dateKeySchema.optional(),
    to: dateKeySchema.optional(),
    subjectId: idSchema.optional(),
    missionId: idSchema.optional(),
    limit: z.number().int().min(1).max(500).default(50),
  }),
  run: async (ctx, input) => {
    const { timeZone } = await requireProfile(ctx.db);
    const filters: (SQL | undefined)[] = [isNull(focusSessions.deletedAt)];
    if (input.from) filters.push(gte(focusSessions.endedAt, startOfDay(parseDateKey(input.from), timeZone)));
    if (input.to) {
      filters.push(lt(focusSessions.endedAt, startOfDay(parseDateKey(shiftDateKey(input.to, 1)), timeZone)));
    }
    if (input.subjectId) filters.push(eq(focusSessions.subjectId, input.subjectId));
    if (input.missionId) filters.push(eq(focusSessions.missionId, input.missionId));
    const sessions = await ctx.db
      .select()
      .from(focusSessions)
      .where(and(...filters))
      .orderBy(desc(focusSessions.endedAt))
      .limit(input.limit);
    return { sessions, totalMinutes: sessions.reduce((sum, session) => sum + session.minutes, 0) };
  },
});

export const logFocusSession = defineWrite({
  name: "planning.log_focus_session",
  description: "Record a finished focus session, optionally linked to an agenda item, subject, or mission.",
  scope: "planning",
  input: z.object({
    title: focusSessionSchema.shape.title,
    minutes: focusSessionSchema.shape.minutes,
    endedAt: timestampSchema.optional(),
    agendaItemId: idSchema.nullable().default(null),
    subjectId: idSchema.nullable().default(null),
    missionId: idSchema.nullable().default(null),
  }),
  run: async (ctx, input) => {
    await requireProfile(ctx.tx);
    if (input.agendaItemId) await requireRecord(ctx.tx, "agenda_item", input.agendaItemId);
    if (input.subjectId) await requireRecord(ctx.tx, "subject", input.subjectId);
    if (input.missionId) await requireRecord(ctx.tx, "mission", input.missionId);
    const session = await createRecord(ctx, "focus_session", {
      ...input,
      endedAt: input.endedAt ?? ctx.now(),
    });
    const xp = focusXp(session.minutes);
    await setXp(ctx, "focus", session.id, xp);
    return { ...session, xp };
  },
});

export const deleteFocusSession = defineWrite({
  name: "planning.delete_focus_session",
  description: "Delete a focus session and the XP it earned.",
  scope: "planning",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "focus_session", await requireRecord(ctx.tx, "focus_session", id));
    await setXp(ctx, "focus", id, null);
    return { id };
  },
});
