import {
  type AssistantSettings,
  assistantSettingsSchema,
  type ChatMessage,
  chatActionSchema,
  chatMessageSchema,
  idSchema,
} from "@saporb/contracts";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { importLegacyChats } from "../backup/legacyChats";
import type { Transaction } from "../db/database";
import { chatMessages, chatSessions, deviceSettings } from "../db/schema";
import { newSyncFields } from "./helpers";
import { ActionError, defineRead, defineWrite } from "./registry";
import { undoChanges } from "./undo";

const SETTINGS_KEY = "assistant_settings";

async function requireSession(tx: Transaction, id: string) {
  const session = await tx
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, id), isNull(chatSessions.deletedAt)))
    .get();
  if (!session) throw new ActionError("not_found", `Chat ${id} was not found`);
  return session;
}

async function requireMessage(tx: Transaction, id: string) {
  const message = await tx
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.id, id), isNull(chatMessages.deletedAt)))
    .get();
  if (!message) throw new ActionError("not_found", `Message ${id} was not found`);
  return message;
}

const base = { scope: "profile" as const, localOnly: true };

export const listChats = defineRead({
  ...base,
  name: "chat.list",
  description: "List assistant chats.",
  input: z.object({}),
  run: (ctx) =>
    ctx.db
      .select()
      .from(chatSessions)
      .where(isNull(chatSessions.deletedAt))
      .orderBy(desc(chatSessions.pinned), desc(chatSessions.updatedAt))
      .all(),
});

export const listChatMessages = defineRead({
  ...base,
  name: "chat.messages",
  description: "List the messages in a chat.",
  input: z.object({ sessionId: idSchema }),
  run: (ctx, input) =>
    ctx.db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.sessionId, input.sessionId), isNull(chatMessages.deletedAt)))
      .orderBy(asc(chatMessages.createdAt))
      .all(),
});

export const createChat = defineWrite({
  ...base,
  name: "chat.create",
  description: "Start a new chat.",
  input: z.object({ title: z.string().trim().max(80) }),
  run: async (ctx, input) => {
    const session = { ...newSyncFields(ctx), title: input.title, pinned: false };
    await ctx.tx.insert(chatSessions).values(session);
    await ctx.track("chat_session", session.id);
    return session;
  },
});

export const updateChat = defineWrite({
  ...base,
  name: "chat.update",
  description: "Rename or pin a chat.",
  input: z.object({
    id: idSchema,
    title: z.string().trim().min(1).max(80).optional(),
    pinned: z.boolean().optional(),
  }),
  run: async (ctx, input) => {
    const session = await requireSession(ctx.tx, input.id);
    const next = {
      ...session,
      title: input.title ?? session.title,
      pinned: input.pinned ?? session.pinned,
      updatedAt: ctx.now(),
    };
    await ctx.tx.update(chatSessions).set(next).where(eq(chatSessions.id, session.id));
    await ctx.track("chat_session", session.id);
    return next;
  },
});

export const deleteChat = defineWrite({
  ...base,
  name: "chat.delete",
  description: "Delete a chat and its messages.",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const session = await requireSession(ctx.tx, input.id);
    const now = ctx.now();
    await ctx.tx
      .update(chatSessions)
      .set({ deletedAt: now, updatedAt: now })
      .where(eq(chatSessions.id, session.id));
    await ctx.track("chat_session", session.id);
    const messages = await ctx.tx
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(and(eq(chatMessages.sessionId, session.id), isNull(chatMessages.deletedAt)));
    for (const message of messages) {
      await ctx.tx
        .update(chatMessages)
        .set({ deletedAt: now, updatedAt: now, content: "", actions: [] })
        .where(eq(chatMessages.id, message.id));
      await ctx.track("chat_message", message.id);
    }
    return { id: session.id };
  },
});

export const addChatMessage = defineWrite({
  ...base,
  name: "chat.add_message",
  description: "Add a message to a chat.",
  input: z.object({
    sessionId: idSchema,
    role: chatMessageSchema.shape.role,
    content: chatMessageSchema.shape.content,
    model: chatMessageSchema.shape.model.default(null),
    actions: chatMessageSchema.shape.actions.default([]),
    hasImage: z.boolean().default(false),
  }),
  run: async (ctx, input) => {
    const session = await requireSession(ctx.tx, input.sessionId);
    const message: ChatMessage = { ...newSyncFields(ctx), ...input };
    await ctx.tx.insert(chatMessages).values(message);
    await ctx.track("chat_message", message.id);
    await ctx.tx.update(chatSessions).set({ updatedAt: ctx.now() }).where(eq(chatSessions.id, session.id));
    await ctx.track("chat_session", session.id);
    return message;
  },
});

export const deleteChatMessage = defineWrite({
  ...base,
  name: "chat.delete_message",
  description: "Delete a chat message.",
  input: z.object({ id: idSchema }),
  run: async (ctx, input) => {
    const message = await requireMessage(ctx.tx, input.id);
    const now = ctx.now();
    await ctx.tx
      .update(chatMessages)
      .set({ deletedAt: now, updatedAt: now, content: "", actions: [] })
      .where(eq(chatMessages.id, message.id));
    await ctx.track("chat_message", message.id);
    return { id: message.id };
  },
});

export const updateChatAction = defineWrite({
  ...base,
  name: "chat.update_action",
  description: "Record the outcome of an assistant action.",
  input: z.object({ messageId: idSchema, action: chatActionSchema }),
  run: async (ctx, input) => {
    const message = await requireMessage(ctx.tx, input.messageId);
    if (!message.actions.some((item) => item.id === input.action.id)) {
      throw new ActionError("not_found", "Action was not found");
    }
    const next = {
      ...message,
      actions: message.actions.map((item) => (item.id === input.action.id ? input.action : item)),
      updatedAt: ctx.now(),
    };
    await ctx.tx.update(chatMessages).set(next).where(eq(chatMessages.id, message.id));
    await ctx.track("chat_message", message.id);
    return next;
  },
});

export const undoChatAction = defineWrite({
  ...base,
  name: "chat.undo_action",
  description: "Undo an assistant action.",
  input: z.object({ messageId: idSchema, actionId: idSchema }),
  run: async (ctx, input) => {
    const message = await requireMessage(ctx.tx, input.messageId);
    const action = message.actions.find((item) => item.id === input.actionId);
    if (action?.status !== "applied") throw new ActionError("conflict", "This action cannot be undone");
    await undoChanges(ctx.tx, action.changes, ctx.now());
    const next = {
      ...message,
      actions: message.actions.map((item) =>
        item.id === action.id ? { ...item, status: "undone" as const, changes: [] } : item,
      ),
      updatedAt: ctx.now(),
    };
    await ctx.tx.update(chatMessages).set(next).where(eq(chatMessages.id, message.id));
    await ctx.track("chat_message", message.id);
    return next;
  },
});

export const migrateLegacyChats = defineWrite({
  ...base,
  name: "chat.migrate_legacy",
  description: "Move chats preserved from a prototype import into chat history.",
  input: z.object({}),
  run: async (ctx) => ({ imported: await importLegacyChats(ctx) }),
});

export const getAssistantSettings = defineRead({
  ...base,
  name: "chat.get_settings",
  description: "Read assistant settings.",
  input: z.object({}),
  run: async (ctx): Promise<AssistantSettings> => {
    const row = await ctx.db.select().from(deviceSettings).where(eq(deviceSettings.key, SETTINGS_KEY)).get();
    const defaults = assistantSettingsSchema.parse({});
    try {
      const settings = assistantSettingsSchema.parse(row ? JSON.parse(row.value) : {});
      // Modules added after the settings were saved get the default access.
      return { ...settings, permissions: { ...defaults.permissions, ...settings.permissions } };
    } catch {
      return defaults;
    }
  },
});

export const setAssistantSettings = defineWrite({
  ...base,
  name: "chat.set_settings",
  description: "Save assistant settings.",
  input: assistantSettingsSchema,
  run: async (ctx, input) => {
    const value = JSON.stringify(input);
    await ctx.tx
      .insert(deviceSettings)
      .values({ key: SETTINGS_KEY, value })
      .onConflictDoUpdate({ target: deviceSettings.key, set: { value } });
    return input;
  },
});
