import { z } from "zod";
import { idSchema, syncFieldsSchema, timestampSchema } from "./common";

function isCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A calendar date in the user's time zone, written as YYYY-MM-DD. */
export const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isCalendarDate, "Invalid date")
  .describe("Calendar date as YYYY-MM-DD");

/** A time of day written as HH:MM in 24-hour format. */
export const clockTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .describe("Time of day as HH:MM in 24-hour format");

/** 1 is Monday and 7 is Sunday. */
export const weekdaySchema = z.number().int().min(1).max(7).describe("Weekday from 1 (Monday) to 7 (Sunday)");

export const ACTIVITY_CATEGORIES = ["study", "work", "health", "personal", "rest"] as const;
export const activityCategorySchema = z.enum(ACTIVITY_CATEGORIES);
export type ActivityCategory = z.infer<typeof activityCategorySchema>;

export const MISSION_CATEGORIES = ["career", "education", "health", "finance", "personal"] as const;
export const missionCategorySchema = z.enum(MISSION_CATEGORIES);
export type MissionCategory = z.infer<typeof missionCategorySchema>;

export const NOTE_CATEGORIES = ["study", "ideas", "technical", "work", "journal"] as const;
export const noteCategorySchema = z.enum(NOTE_CATEGORIES);
export type NoteCategory = z.infer<typeof noteCategorySchema>;

const title = z.string().trim().min(1).max(120);
const emoji = z.string().trim().max(16);
const details = z.string().trim().max(2000);

export const activityFields = {
  title,
  category: activityCategorySchema,
  emoji,
  startTime: clockTimeSchema,
  endTime: clockTimeSchema,
  notes: z.string().trim().max(1000),
};

export const agendaItemSchema = syncFieldsSchema.extend({
  ...activityFields,
  date: dateKeySchema,
  completed: z.boolean(),
});
export type AgendaItem = z.infer<typeof agendaItemSchema>;

export const templateActivitySchema = syncFieldsSchema.extend({
  ...activityFields,
  weekday: weekdaySchema,
});
export type TemplateActivity = z.infer<typeof templateActivitySchema>;

export const subjectFields = { name: title, description: details };

export const subjectSchema = syncFieldsSchema.extend(subjectFields);
export type Subject = z.infer<typeof subjectSchema>;

export const stepFields = { title, notes: details };

export const learningModuleSchema = syncFieldsSchema.extend({
  ...stepFields,
  subjectId: idSchema,
  position: z.number().int().nonnegative(),
  completed: z.boolean(),
});
export type LearningModule = z.infer<typeof learningModuleSchema>;

export const missionFields = {
  title,
  description: details,
  category: missionCategorySchema,
  deadline: dateKeySchema,
};

export const missionSchema = syncFieldsSchema.extend(missionFields);
export type Mission = z.infer<typeof missionSchema>;

export const missionStepSchema = syncFieldsSchema.extend({
  ...stepFields,
  missionId: idSchema,
  position: z.number().int().nonnegative(),
  completed: z.boolean(),
});
export type MissionStep = z.infer<typeof missionStepSchema>;

export const noteFields = {
  title,
  content: z.string().max(100_000),
  summary: z.string().trim().max(1000),
  category: noteCategorySchema,
  emoji,
  tags: z.array(z.string().trim().min(1).max(30)).max(20),
  pinned: z.boolean(),
  subjectId: idSchema.nullable(),
};

export const noteSchema = syncFieldsSchema.extend(noteFields);
export type Note = z.infer<typeof noteSchema>;

export const focusSessionSchema = syncFieldsSchema.extend({
  title,
  minutes: z.number().int().min(1).max(600),
  endedAt: timestampSchema,
  agendaItemId: idSchema.nullable(),
  subjectId: idSchema.nullable(),
  missionId: idSchema.nullable(),
});
export type FocusSession = z.infer<typeof focusSessionSchema>;

export const XP_SOURCES = ["agenda_item", "module", "step", "note", "focus", "finance", "imported"] as const;
export const xpSourceSchema = z.enum(XP_SOURCES);
export type XpSource = z.infer<typeof xpSourceSchema>;

/** Experience earned on a day. Totals and streaks are derived from these events. */
export const xpEventSchema = syncFieldsSchema.extend({
  source: xpSourceSchema,
  sourceId: idSchema.nullable(),
  points: z.number().int().nonnegative().max(100_000_000),
  date: dateKeySchema,
});
export type XpEvent = z.infer<typeof xpEventSchema>;
