import { z } from "zod";
import { idSchema, permissionLevelSchema, syncFieldsSchema, timestampSchema } from "./common";
import { moduleSchema } from "./profile";

export const AI_PROVIDER_IDS = ["gemini", "openai", "claude", "openrouter", "custom"] as const;
export const aiProviderSchema = z.enum(AI_PROVIDER_IDS);
export type AiProviderId = z.infer<typeof aiProviderSchema>;

export const chatSessionSchema = syncFieldsSchema.extend({
  title: z.string().max(80),
  pinned: z.boolean(),
});
export type ChatSession = z.infer<typeof chatSessionSchema>;

export const undoChangeSchema = z.object({
  entity: z.string().min(1).max(40),
  id: idSchema,
  before: z.unknown().nullable(),
  after: timestampSchema,
});
export type UndoChange = z.infer<typeof undoChangeSchema>;

export const CHAT_ACTION_STATUSES = ["pending", "applied", "cancelled", "undone", "failed"] as const;
export const chatActionSchema = z.object({
  id: idSchema,
  action: z.string().min(1).max(80),
  input: z.unknown(),
  status: z.enum(CHAT_ACTION_STATUSES),
  changes: z.array(undoChangeSchema).default([]),
  error: z.string().max(2000).nullable().default(null),
});
export type ChatAction = z.infer<typeof chatActionSchema>;

export const CHAT_ROLES = ["user", "assistant"] as const;

export const chatMessageSchema = syncFieldsSchema.extend({
  sessionId: idSchema,
  role: z.enum(CHAT_ROLES),
  content: z.string().max(100_000),
  model: z.string().max(200).nullable(),
  actions: z.array(chatActionSchema).max(50),
  /** Whether the user attached an image. Images themselves are not stored. */
  hasImage: z.boolean(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const assistantSettingsSchema = z.object({
  permissions: z
    .partialRecord(moduleSchema, permissionLevelSchema)
    .default({ finance: "write", planning: "write", learning: "write", goals: "write", notes: "write" }),
  confirmAll: z.boolean().default(false),
  instructions: z.string().max(2000).default(""),
});
export type AssistantSettings = z.infer<typeof assistantSettingsSchema>;

/** A fact the assistant remembers about the user. */
export const memorySchema = syncFieldsSchema.extend({
  topic: z.string().trim().min(1).max(80),
  content: z.string().trim().min(1).max(1000),
});
export type Memory = z.infer<typeof memorySchema>;
