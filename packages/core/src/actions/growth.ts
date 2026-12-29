import { idSchema } from "@saporb/contracts";
import { and, desc, inArray, isNull, like, or } from "drizzle-orm";
import { z } from "zod";
import { importLegacyGrowth } from "../backup/legacyGrowth";
import {
  agendaItems,
  bills,
  focusSessions,
  learningModules,
  ledgerEntries,
  memories,
  missionSteps,
  missions,
  notes,
  subjects,
  templateActivities,
  xpEvents,
} from "../db/schema";
import { dateKey } from "../growth/calendar";
import { computeProgress, wordCount } from "../growth/progress";
import { requireProfile } from "./helpers";
import { defineRead, defineWrite } from "./registry";

const base = { scope: "profile" as const, localOnly: true };

export const getGrowthProgress = defineRead({
  ...base,
  name: "growth.progress",
  description: "Get the user's XP, level, and streak.",
  input: z.object({}),
  run: async (ctx) => {
    const profile = await requireProfile(ctx.db);
    const events = await ctx.db
      .select({ points: xpEvents.points, date: xpEvents.date })
      .from(xpEvents)
      .where(isNull(xpEvents.deletedAt));
    return computeProgress(events, dateKey(ctx.now(), profile.timeZone));
  },
});

export const migrateLegacyGrowth = defineWrite({
  ...base,
  name: "growth.migrate_legacy",
  description: "Move growth data preserved from a prototype import into the growth tables.",
  input: z.object({}),
  run: async (ctx) => ({ imported: await importLegacyGrowth(ctx) }),
});

export const searchAll = defineRead({
  ...base,
  name: "growth.search",
  description: "Search across the enabled modules.",
  input: z.object({ query: z.string().trim().min(1).max(100) }),
  run: async (ctx, { query }) => {
    const { modules } = await requireProfile(ctx.db);
    const pattern = `%${query.replace(/[%_]/g, "")}%`;
    const limit = 8;
    const has = (module: (typeof modules)[number]) => modules.includes(module);
    return {
      entries: has("finance")
        ? await ctx.db
            .select()
            .from(ledgerEntries)
            .where(
              and(
                isNull(ledgerEntries.deletedAt),
                or(like(ledgerEntries.merchant, pattern), like(ledgerEntries.note, pattern)),
              ),
            )
            .orderBy(desc(ledgerEntries.occurredAt))
            .limit(limit)
        : [],
      agenda: has("planning")
        ? await ctx.db
            .select()
            .from(agendaItems)
            .where(
              and(
                isNull(agendaItems.deletedAt),
                or(like(agendaItems.title, pattern), like(agendaItems.notes, pattern)),
              ),
            )
            .orderBy(desc(agendaItems.date))
            .limit(limit)
        : [],
      subjects: has("learning")
        ? await ctx.db
            .select()
            .from(subjects)
            .where(
              and(
                isNull(subjects.deletedAt),
                or(like(subjects.name, pattern), like(subjects.description, pattern)),
              ),
            )
            .limit(limit)
        : [],
      missions: has("goals")
        ? await ctx.db
            .select()
            .from(missions)
            .where(
              and(
                isNull(missions.deletedAt),
                or(like(missions.title, pattern), like(missions.description, pattern)),
              ),
            )
            .limit(limit)
        : [],
      notes: has("notes")
        ? await ctx.db
            .select({ id: notes.id, title: notes.title, emoji: notes.emoji, summary: notes.summary })
            .from(notes)
            .where(
              and(
                isNull(notes.deletedAt),
                or(
                  like(notes.title, pattern),
                  like(notes.content, pattern),
                  like(notes.summary, pattern),
                  like(notes.tags, pattern),
                ),
              ),
            )
            .orderBy(desc(notes.updatedAt))
            .limit(limit)
        : [],
    };
  },
});

/** Looks up the titles of growth records for activity summaries. */
export const listGrowthNames = defineRead({
  ...base,
  name: "growth.names",
  description: "Look up the titles of growth records.",
  input: z.object({ ids: z.array(idSchema).max(10) }),
  run: async (ctx, { ids }) => {
    const names: Record<string, string> = {};
    if (!ids.length) return names;
    for (const table of [
      agendaItems,
      templateActivities,
      learningModules,
      missions,
      missionSteps,
      notes,
      focusSessions,
    ]) {
      const rows = await ctx.db
        .select({ id: table.id, title: table.title })
        .from(table)
        .where(inArray(table.id, ids));
      for (const row of rows) names[row.id] = row.title;
    }
    const rows = await ctx.db
      .select({ id: subjects.id, title: subjects.name })
      .from(subjects)
      .where(inArray(subjects.id, ids));
    for (const row of rows) names[row.id] = row.title;
    const billRows = await ctx.db
      .select({ id: bills.id, title: bills.name })
      .from(bills)
      .where(inArray(bills.id, ids));
    for (const row of billRows) names[row.id] = row.title;
    const memoryRows = await ctx.db
      .select({ id: memories.id, title: memories.topic })
      .from(memories)
      .where(inArray(memories.id, ids));
    for (const row of memoryRows) names[row.id] = row.title;
    return names;
  },
});

export const getNoteStats = defineRead({
  name: "notes.stats",
  description: "Count notes and their words.",
  scope: "notes",
  localOnly: true,
  input: z.object({}),
  run: async (ctx) => {
    const rows = await ctx.db.select({ content: notes.content }).from(notes).where(isNull(notes.deletedAt));
    return {
      count: rows.length,
      words: rows.reduce((sum, row) => sum + wordCount(row.content), 0),
    };
  },
});
