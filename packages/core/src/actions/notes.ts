import { idSchema, noteFields } from "@saporb/contracts";
import { and, desc, eq, isNull, like, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { notes } from "../db/schema";
import { NOTE_EMOJI, wordCount, XP_REWARDS } from "../growth/progress";
import { createRecord, patchRecord, removeRecord, requireRecord, setXp } from "../growth/records";
import { requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite } from "./registry";

export const listNotes = defineRead({
  name: "notes.list_notes",
  description: "Search notes and list their summaries. Use get_note to read the full content.",
  scope: "notes",
  input: z.object({
    search: z.string().trim().max(100).optional(),
    category: noteFields.category.optional(),
    pinned: z.boolean().optional(),
    subjectId: idSchema.optional(),
    limit: z.number().int().min(1).max(1000).default(50),
  }),
  run: async (ctx, input) => {
    const filters: (SQL | undefined)[] = [isNull(notes.deletedAt)];
    if (input.category) filters.push(eq(notes.category, input.category));
    if (input.pinned !== undefined) filters.push(eq(notes.pinned, input.pinned));
    if (input.subjectId) filters.push(eq(notes.subjectId, input.subjectId));
    const search = input.search?.replace(/^#/, "").replace(/[%_]/g, "");
    if (search) {
      const pattern = `%${search}%`;
      filters.push(
        or(
          like(notes.title, pattern),
          like(notes.content, pattern),
          like(notes.summary, pattern),
          like(notes.tags, pattern),
        ),
      );
    }
    const rows = await ctx.db
      .select()
      .from(notes)
      .where(and(...filters))
      .orderBy(desc(notes.pinned), desc(notes.updatedAt))
      .limit(input.limit);
    return rows.map(({ content, ...note }) => ({
      ...note,
      excerpt: content.replace(/\s+/g, " ").trim().slice(0, 200),
      words: wordCount(content),
    }));
  },
});

export const getNote = defineRead({
  name: "notes.get_note",
  description: "Read the full content of a note.",
  scope: "notes",
  input: z.object({ id: idSchema }),
  run: (ctx, input) => requireRecord(ctx.db, "note", input.id),
});

export const createNote = defineWrite({
  name: "notes.create_note",
  description: "Create a note. Content can use Markdown.",
  scope: "notes",
  input: z.object({
    title: noteFields.title,
    content: noteFields.content.default(""),
    summary: noteFields.summary.default(""),
    category: noteFields.category.default("study"),
    emoji: noteFields.emoji.optional(),
    tags: noteFields.tags.default([]),
    pinned: noteFields.pinned.default(false),
    subjectId: noteFields.subjectId.default(null),
  }),
  run: async (ctx, input) => {
    await requireProfile(ctx.tx);
    if (input.subjectId) await requireRecord(ctx.tx, "subject", input.subjectId);
    const note = await createRecord(ctx, "note", {
      ...input,
      emoji: input.emoji || NOTE_EMOJI[input.category],
      tags: [...new Set(input.tags)],
    });
    await setXp(ctx, "note", note.id, XP_REWARDS.note);
    return { id: note.id, title: note.title };
  },
});

export const updateNote = defineWrite({
  name: "notes.update_note",
  description: "Edit or pin a note. Use append to add text to the end of its content.",
  scope: "notes",
  input: z.object({
    id: idSchema,
    title: noteFields.title.optional(),
    content: noteFields.content.optional(),
    append: z.string().max(50_000).optional(),
    summary: noteFields.summary.optional(),
    category: noteFields.category.optional(),
    emoji: noteFields.emoji.optional(),
    tags: noteFields.tags.optional(),
    pinned: noteFields.pinned.optional(),
    subjectId: noteFields.subjectId.optional(),
  }),
  run: async (ctx, { id, append, ...changes }) => {
    const note = await requireRecord(ctx.tx, "note", id);
    if (changes.subjectId && changes.subjectId !== note.subjectId) {
      await requireRecord(ctx.tx, "subject", changes.subjectId);
    }
    let content = changes.content;
    if (append) {
      const base = content ?? note.content;
      const joined = noteFields.content.safeParse(base ? `${base}\n\n${append}` : append);
      if (!joined.success) throw new ActionError("invalid_input", "The note is too long");
      content = joined.data;
    }
    const next = await patchRecord(ctx, "note", note, {
      ...changes,
      content,
      tags: changes.tags ? [...new Set(changes.tags)] : undefined,
    });
    return { id: next.id, title: next.title };
  },
});

export const deleteNote = defineWrite({
  name: "notes.delete_note",
  description: "Delete a note.",
  scope: "notes",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "note", await requireRecord(ctx.tx, "note", id));
    return { id };
  },
});
