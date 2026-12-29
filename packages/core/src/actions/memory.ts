import { idSchema, memorySchema } from "@saporb/contracts";
import { desc, isNull } from "drizzle-orm";
import { z } from "zod";
import { memories } from "../db/schema";
import { createRecord, patchRecord, removeRecord, requireRecord } from "../growth/records";
import { requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite } from "./registry";

const MAX_MEMORIES = 100;
const base = { scope: "profile" as const, assistantOnly: true };

export const listMemories = defineRead({
  ...base,
  name: "memory.list_memories",
  description: "List facts the assistant remembers about the user.",
  input: z.object({}),
  run: (ctx) =>
    ctx.db.select().from(memories).where(isNull(memories.deletedAt)).orderBy(desc(memories.updatedAt)).all(),
});

export const saveMemory = defineWrite({
  ...base,
  name: "memory.save_memory",
  description:
    "Remember a lasting fact or preference about the user. Saving an existing topic replaces it. Only use this when the user asks you to remember something.",
  input: z.object({ topic: memorySchema.shape.topic, content: memorySchema.shape.content }),
  run: async (ctx, input) => {
    await requireProfile(ctx.tx);
    const rows = await ctx.tx.select().from(memories).where(isNull(memories.deletedAt));
    const existing = rows.find((row) => row.topic.toLowerCase() === input.topic.toLowerCase());
    if (existing) return patchRecord(ctx, "memory", existing, input);
    if (rows.length >= MAX_MEMORIES) throw new ActionError("conflict", "Memory is full");
    return createRecord(ctx, "memory", input);
  },
});

export const deleteMemory = defineWrite({
  ...base,
  name: "memory.delete_memory",
  description: "Forget a remembered fact.",
  input: z.object({ id: idSchema }),
  run: async (ctx, { id }) => {
    await removeRecord(ctx, "memory", await requireRecord(ctx.tx, "memory", id));
    return { id };
  },
});
