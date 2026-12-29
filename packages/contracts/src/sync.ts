import { z } from "zod";
import { chatMessageSchema, chatSessionSchema, memorySchema } from "./assistant";
import { legacyImportSchema } from "./backup";
import { idSchema, permissionLevelSchema, timestampSchema } from "./common";
import {
  accountDetailSchema,
  accountSchema,
  billPaymentSchema,
  billSchema,
  budgetSchema,
  categoryLimitSchema,
  categorySchema,
  ledgerEntrySchema,
} from "./finance";
import {
  agendaItemSchema,
  focusSessionSchema,
  learningModuleSchema,
  missionSchema,
  missionStepSchema,
  noteSchema,
  subjectSchema,
  templateActivitySchema,
  xpEventSchema,
} from "./growth";
import { moduleSchema, profileSchema } from "./profile";

export const SYNC_PROTOCOL = 1;

/** Synced entities in dependency order. */
export const SYNC_ENTITIES = [
  "profile",
  "account",
  "category",
  "ledger_entry",
  "budget",
  "category_limit",
  "account_detail",
  "bill",
  "bill_payment",
  "legacy_import",
  "chat_session",
  "chat_message",
  "memory",
  "subject",
  "learning_module",
  "mission",
  "mission_step",
  "agenda_item",
  "template_activity",
  "note",
  "focus_session",
  "xp_event",
] as const;
export const syncEntitySchema = z.enum(SYNC_ENTITIES);
export type SyncEntity = z.infer<typeof syncEntitySchema>;

export const entitySchemas = {
  profile: profileSchema,
  account: accountSchema,
  category: categorySchema,
  ledger_entry: ledgerEntrySchema,
  budget: budgetSchema,
  category_limit: categoryLimitSchema,
  account_detail: accountDetailSchema,
  bill: billSchema,
  bill_payment: billPaymentSchema,
  legacy_import: legacyImportSchema,
  chat_session: chatSessionSchema,
  chat_message: chatMessageSchema,
  memory: memorySchema,
  subject: subjectSchema,
  learning_module: learningModuleSchema,
  mission: missionSchema,
  mission_step: missionStepSchema,
  agenda_item: agendaItemSchema,
  template_activity: templateActivitySchema,
  note: noteSchema,
  focus_session: focusSessionSchema,
  xp_event: xpEventSchema,
} satisfies Record<SyncEntity, z.ZodType>;

export type EntityRecord<E extends SyncEntity = SyncEntity> = z.infer<(typeof entitySchemas)[E]>;

export const SYNC_BATCH = 200;
export const MAX_SYNC_RECORD = 1_500_000;

export const syncRecordSchema = z.object({
  entity: syncEntitySchema,
  id: idSchema,
  updatedAt: timestampSchema,
  /** JSON of the record, or its ciphertext when end-to-end encryption is on. */
  data: z.string().min(1).max(MAX_SYNC_RECORD),
});
export type SyncRecord = z.infer<typeof syncRecordSchema>;

export const encryptionInfoSchema = z.object({
  salt: z.string().min(16).max(64),
  iterations: z.number().int().min(10_000).max(2_000_000),
  /** A known value encrypted with the key, used to check the passphrase. */
  check: z.string().min(1).max(200),
});
export type EncryptionInfo = z.infer<typeof encryptionInfoSchema>;

export const syncRequestSchema = z.object({
  protocol: z.literal(SYNC_PROTOCOL),
  epoch: z.string().max(64).nullable(),
  cursor: z.number().int().nonnegative(),
  changes: z.array(syncRecordSchema).max(SYNC_BATCH),
  /** Uploads a full replacement in parts. The server swaps it in when `final` is true. */
  replace: z
    .object({
      id: idSchema,
      final: z.boolean(),
      encryption: encryptionInfoSchema.nullable().optional(),
    })
    .optional(),
});
export type SyncRequest = z.input<typeof syncRequestSchema>;

export const syncResponseSchema = z.object({
  epoch: z.string(),
  cursor: z.number().int().nonnegative(),
  changes: z.array(syncRecordSchema),
  hasMore: z.boolean(),
});
export type SyncResponse = z.infer<typeof syncResponseSchema>;

export const serverStatusSchema = z.object({
  protocol: z.number().int(),
  epoch: z.string(),
  initialized: z.boolean(),
  encryption: encryptionInfoSchema.nullable(),
  pendingApprovals: z.number().int().nonnegative(),
});
export type ServerStatus = z.infer<typeof serverStatusSchema>;

export const pairingSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  code: z.string().min(16).max(128),
});
export type Pairing = z.infer<typeof pairingSchema>;

export const pairRequestSchema = z.object({
  code: pairingSchema.shape.code,
  deviceName: z.string().trim().min(1).max(60),
});

export const pairResponseSchema = z.object({ deviceId: idSchema, token: z.string().min(32) });

export const permissionsSchema = z.partialRecord(moduleSchema, permissionLevelSchema);
export type Permissions = z.infer<typeof permissionsSchema>;

export const agentInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  permissions: permissionsSchema,
  requireApproval: z.boolean().default(false),
});
export type AgentInput = z.input<typeof agentInputSchema>;

export const agentSchema = z.object({
  id: idSchema,
  name: z.string(),
  permissions: permissionsSchema,
  requireApproval: z.boolean(),
  createdAt: timestampSchema,
  lastUsedAt: timestampSchema.nullable(),
});
export type Agent = z.infer<typeof agentSchema>;

export const createdAgentSchema = z.object({ agent: agentSchema, token: z.string() });

export const deviceSchema = z.object({
  id: idSchema,
  name: z.string(),
  createdAt: timestampSchema,
  lastUsedAt: timestampSchema.nullable(),
  current: z.boolean(),
});
export type SyncDevice = z.infer<typeof deviceSchema>;

export const ACTIVITY_STATUSES = ["pending", "applied", "rejected", "undone", "failed"] as const;
export const activityStatusSchema = z.enum(ACTIVITY_STATUSES);
export type ActivityStatus = z.infer<typeof activityStatusSchema>;

export const activitySchema = z.object({
  id: idSchema,
  agentId: idSchema,
  agentName: z.string(),
  action: z.string(),
  input: z.unknown(),
  status: activityStatusSchema,
  createdAt: timestampSchema,
  error: z.string().nullable(),
});
export type AgentActivity = z.infer<typeof activitySchema>;
