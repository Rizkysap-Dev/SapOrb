import { z } from "zod";
import { chatMessageSchema, chatSessionSchema, memorySchema } from "./assistant";
import { idSchema, syncFieldsSchema, timestampSchema } from "./common";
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
import { profileSchema } from "./profile";

export const BACKUP_FORMAT = "saporb.backup";
export const ENCRYPTED_BACKUP_FORMAT = "saporb.backup.encrypted";
export const BACKUP_VERSION = 1;

/** Data imported from another app that SapOrb cannot display yet. */
export const legacyImportSchema = syncFieldsSchema.extend({
  source: z.enum(["sapdevnexus"]),
  section: z.string().min(1).max(40),
  accountId: idSchema.nullable(),
  payload: z.string().max(20_000_000),
});
export type LegacyImport = z.infer<typeof legacyImportSchema>;

export const backupDataSchema = z.object({
  profile: profileSchema,
  accounts: z.array(accountSchema),
  categories: z.array(categorySchema),
  ledgerEntries: z.array(ledgerEntrySchema),
  budgets: z.array(budgetSchema),
  categoryLimits: z.array(categoryLimitSchema),
  accountDetails: z.array(accountDetailSchema).default([]),
  bills: z.array(billSchema).default([]),
  billPayments: z.array(billPaymentSchema).default([]),
  legacyImports: z.array(legacyImportSchema).default([]),
  chatSessions: z.array(chatSessionSchema).default([]),
  chatMessages: z.array(chatMessageSchema).default([]),
  memories: z.array(memorySchema).default([]),
  subjects: z.array(subjectSchema).default([]),
  learningModules: z.array(learningModuleSchema).default([]),
  missions: z.array(missionSchema).default([]),
  missionSteps: z.array(missionStepSchema).default([]),
  agendaItems: z.array(agendaItemSchema).default([]),
  templateActivities: z.array(templateActivitySchema).default([]),
  notes: z.array(noteSchema).default([]),
  focusSessions: z.array(focusSessionSchema).default([]),
  xpEvents: z.array(xpEventSchema).default([]),
});
export type BackupData = z.infer<typeof backupDataSchema>;

export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: timestampSchema,
  data: backupDataSchema,
});
export type Backup = z.infer<typeof backupSchema>;

const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/);

export const MIN_KDF_ITERATIONS = 10_000;
export const MAX_KDF_ITERATIONS = 2_000_000;

export const encryptedBackupSchema = z.object({
  format: z.literal(ENCRYPTED_BACKUP_FORMAT),
  version: z.literal(1),
  kdf: z.object({
    name: z.literal("pbkdf2-sha256"),
    iterations: z.number().int().min(MIN_KDF_ITERATIONS).max(MAX_KDF_ITERATIONS),
    salt: base64.max(64),
  }),
  cipher: z.literal("aes-256-gcm"),
  /** Base64 of the 12-byte nonce, the ciphertext, and the 16-byte tag. */
  payload: base64,
});
export type EncryptedBackup = z.infer<typeof encryptedBackupSchema>;
