import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { WriteContext } from "../actions/registry";
import { chatMessages, chatSessions, legacyImports } from "../db/schema";

const date = z.union([z.string(), z.number()]).nullish();
const sessionSchema = z.object({
  title: z.string().nullish(),
  isPinned: z.boolean().nullish(),
  createdAt: date,
  updatedAt: date,
  messages: z
    .array(
      z.object({
        content: z.string().nullish(),
        isUser: z.boolean().nullish(),
        timestamp: date,
        modelUsed: z.string().nullish(),
      }),
    )
    .nullish(),
});

function time(value: string | number | null | undefined, fallback: number): number {
  if (value == null) return fallback;
  const parsed = typeof value === "number" ? 978_307_200_000 + value * 1000 : Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
}

/** Moves preserved prototype chats into the assistant's chat history. */
export async function importLegacyChats(ctx: WriteContext): Promise<number> {
  const rows = await ctx.tx
    .select()
    .from(legacyImports)
    .where(and(eq(legacyImports.section, "chatSessions"), isNull(legacyImports.deletedAt)));
  let count = 0;
  for (const row of rows) {
    let parsed: z.infer<typeof sessionSchema>;
    try {
      parsed = sessionSchema.parse(JSON.parse(row.payload));
    } catch {
      continue;
    }
    const now = ctx.now();
    const createdAt = time(parsed.createdAt, now);
    const session = {
      id: ctx.newId(),
      createdAt,
      updatedAt: time(parsed.updatedAt, createdAt),
      deletedAt: null,
      title: (parsed.title ?? "").trim().slice(0, 80),
      pinned: parsed.isPinned ?? false,
    };
    await ctx.tx.insert(chatSessions).values(session);
    await ctx.track("chat_session", session.id);
    let previous = 0;
    for (const item of parsed.messages ?? []) {
      const content = (item.content ?? "").slice(0, 100_000);
      if (!content.trim()) continue;
      const at = Math.max(time(item.timestamp, createdAt), previous + 1);
      previous = at;
      const message = {
        id: ctx.newId(),
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        sessionId: session.id,
        role: item.isUser ? ("user" as const) : ("assistant" as const),
        content,
        model: item.isUser ? null : (item.modelUsed?.slice(0, 200) ?? null),
        actions: [],
        hasImage: false,
      };
      await ctx.tx.insert(chatMessages).values(message);
      await ctx.track("chat_message", message.id);
    }
    await ctx.tx
      .update(legacyImports)
      .set({ deletedAt: now, updatedAt: now, payload: "null" })
      .where(eq(legacyImports.id, row.id));
    await ctx.track("legacy_import", row.id);
    count++;
  }
  return count;
}
