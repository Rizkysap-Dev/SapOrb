import {
  type ActivityCategory,
  dateKeySchema,
  type MissionCategory,
  type NoteCategory,
} from "@saporb/contracts";
import { and, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { findProfile } from "../actions/helpers";
import type { WriteContext } from "../actions/registry";
import { legacyImports } from "../db/schema";
import { wallClock } from "../finance/calendar";
import { dateKey, fromMinutes, shiftDateKey, toMinutes } from "../growth/calendar";
import { ACTIVITY_EMOJI, NOTE_EMOJI, parseTags } from "../growth/progress";
import { createRecord, patchRecord, saveRecord } from "../growth/records";

export const LEGACY_GROWTH_SECTIONS = [
  "subjects",
  "missions",
  "dailyActivities",
  "notes",
  "focusActivities",
  "growthProfile",
] as const;

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");
const flag = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false);
const count = z
  .number()
  .nullish()
  .transform((value) => Math.max(0, Math.round(value ?? 0)));
const date = z.union([z.string(), z.number()]).nullish();
const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((value) => value ?? []);

const subject = z.object({
  name: text,
  subjectDescription: text,
  modules: list(z.object({ title: text, notes: text, isCompleted: flag, order: count })),
});
const mission = z.object({
  title: text,
  missionDescription: text,
  category: text,
  deadline: date,
  tasks: list(z.object({ title: text, taskDescription: text, isCompleted: flag, order: count })),
});
const activity = z.object({
  date,
  startTime: date,
  endTime: date,
  title: text,
  category: text,
  notes: text,
  emoji: text,
  isCompleted: flag,
});
const note = z.object({
  title: text,
  content: text,
  summary: text,
  category: text,
  emoji: text,
  tagsString: text,
  isPinned: flag,
  linkedSubjectName: text,
  createdAt: date,
  updatedAt: date,
});
const focus = z.object({ name: text, duration: count, timestamp: date });
const growth = z.object({ currentXP: count, currentStreak: count, lastFocusDate: text });

const ACTIVITY: Record<string, ActivityCategory> = {
  belajar: "study",
  study: "study",
  kerja: "work",
  work: "work",
  kesehatan: "health",
  health: "health",
  pribadi: "personal",
  personal: "personal",
  istirahat: "rest",
  rest: "rest",
};
const MISSION: Record<string, MissionCategory> = {
  karir: "career",
  career: "career",
  pendidikan: "education",
  education: "education",
  kesehatan: "health",
  health: "health",
  finansial: "finance",
  finance: "finance",
  pribadi: "personal",
  personal: "personal",
};
const NOTE: Record<string, NoteCategory> = {
  "materi belajar": "study",
  "ide & inovasi": "ideas",
  "coding & teknis": "technical",
  "proyek & kerja": "work",
  "jurnal & refleksi": "journal",
};

const clip = (value: string, max: number) => value.trim().slice(0, max).trim();
const emoji = (value: string, fallback: string) => {
  const trimmed = value.trim();
  return trimmed && trimmed.length <= 16 ? trimmed : fallback;
};
const key = (value: string) => value.trim().toLowerCase();

function time(value: string | number | null | undefined, fallback: number): number {
  if (value == null) return fallback;
  const parsed = typeof value === "number" ? 978_307_200_000 + value * 1000 : Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
}

/** Moves preserved prototype growth data into the growth tables. */
export async function importLegacyGrowth(ctx: WriteContext): Promise<number> {
  const rows = await ctx.tx
    .select()
    .from(legacyImports)
    .where(and(inArray(legacyImports.section, [...LEGACY_GROWTH_SECTIONS]), isNull(legacyImports.deletedAt)));
  if (!rows.length) return 0;
  const profile = await findProfile(ctx.tx);
  if (!profile) return 0;
  const now = ctx.now();
  const day = (at: number) => dateKey(at, profile.timeZone);
  const clock = (at: number) => {
    const { hour, minute } = wallClock(at, profile.timeZone);
    return fromMinutes(hour * 60 + minute);
  };
  const untitled = profile.language === "id" ? "Tanpa judul" : "Untitled";
  const title = (value: string) => clip(value, 120) || untitled;
  const subjects = new Map<string, string>();
  let imported = 0;

  for (const section of LEGACY_GROWTH_SECTIONS) {
    for (const row of rows.filter((item) => item.section === section)) {
      let payload: unknown;
      try {
        payload = JSON.parse(row.payload);
      } catch {
        continue;
      }
      if (section === "subjects") {
        const parsed = subject.safeParse(payload);
        if (!parsed.success) continue;
        const item = parsed.data;
        const created = await createRecord(ctx, "subject", {
          name: title(item.name),
          description: clip(item.subjectDescription, 2000),
        });
        subjects.set(key(item.name), created.id);
        const modules = [...item.modules].sort((a, b) => a.order - b.order);
        for (const [position, module] of modules.entries()) {
          await createRecord(ctx, "learning_module", {
            subjectId: created.id,
            title: title(module.title),
            notes: clip(module.notes, 2000),
            position,
            completed: module.isCompleted,
          });
        }
      } else if (section === "missions") {
        const parsed = mission.safeParse(payload);
        if (!parsed.success) continue;
        const item = parsed.data;
        const created = await createRecord(ctx, "mission", {
          title: title(item.title),
          description: clip(item.missionDescription, 2000),
          category: MISSION[key(item.category)] ?? "personal",
          deadline: day(time(item.deadline, now)),
        });
        const tasks = [...item.tasks].sort((a, b) => a.order - b.order);
        for (const [position, task] of tasks.entries()) {
          await createRecord(ctx, "mission_step", {
            missionId: created.id,
            title: title(task.title),
            notes: clip(task.taskDescription, 2000),
            position,
            completed: task.isCompleted,
          });
        }
      } else if (section === "dailyActivities") {
        const parsed = activity.safeParse(payload);
        if (!parsed.success) continue;
        const item = parsed.data;
        const at = time(item.date, now);
        const start = Math.min(toMinutes(clock(time(item.startTime, at))), 23 * 60 + 58);
        const end = toMinutes(clock(time(item.endTime, at)));
        const category = ACTIVITY[key(item.category)] ?? "personal";
        await createRecord(ctx, "agenda_item", {
          date: day(at),
          title: title(item.title),
          category,
          emoji: emoji(item.emoji, ACTIVITY_EMOJI[category]),
          startTime: fromMinutes(start),
          endTime: fromMinutes(end > start ? end : start + 60),
          notes: clip(item.notes, 1000),
          completed: item.isCompleted,
        });
      } else if (section === "notes") {
        const parsed = note.safeParse(payload);
        if (!parsed.success) continue;
        const item = parsed.data;
        const category = NOTE[key(item.category)] ?? "study";
        const createdAt = time(item.createdAt, now);
        await saveRecord(ctx, "note", {
          id: ctx.newId(),
          createdAt,
          updatedAt: time(item.updatedAt, createdAt),
          deletedAt: null,
          title: title(item.title),
          content: item.content.slice(0, 100_000),
          summary: clip(item.summary, 1000),
          category,
          emoji: emoji(item.emoji, NOTE_EMOJI[category]),
          tags: parseTags(item.tagsString),
          pinned: item.isPinned,
          subjectId: subjects.get(key(item.linkedSubjectName)) ?? null,
        });
      } else if (section === "focusActivities") {
        const parsed = focus.safeParse(payload);
        if (!parsed.success) continue;
        const item = parsed.data;
        if (item.duration > 0) {
          await createRecord(ctx, "focus_session", {
            title: title(item.name),
            minutes: Math.min(item.duration, 600),
            endedAt: time(item.timestamp, now),
            agendaItemId: null,
            subjectId: null,
            missionId: null,
          });
        }
      } else {
        const parsed = growth.safeParse(payload);
        if (!parsed.success) continue;
        const item = parsed.data;
        const last = dateKeySchema.safeParse(item.lastFocusDate);
        const streak = last.success ? Math.min(item.currentStreak, 3650) : 0;
        // Without a known streak, keep the XP out of the current streak.
        const end = streak > 0 && last.success ? last.data : "1970-01-01";
        const points = Math.min(item.currentXP, 100_000_000);
        if (points > 0 || streak > 0) {
          await createRecord(ctx, "xp_event", { source: "imported", sourceId: null, points, date: end });
          for (let offset = 1; offset < streak; offset++) {
            await createRecord(ctx, "xp_event", {
              source: "imported",
              sourceId: null,
              points: 0,
              date: shiftDateKey(end, -offset),
            });
          }
        }
      }
      await patchRecord(ctx, "legacy_import", { ...row, deletedAt: now }, { payload: "null" });
      imported++;
    }
  }
  return imported;
}
