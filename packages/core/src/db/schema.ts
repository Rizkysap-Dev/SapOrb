import {
  ACCOUNT_KINDS,
  type AppModule,
  CATEGORY_KINDS,
  CHAT_ROLES,
  type ChatAction,
  ENTRY_KINDS,
  LANGUAGES,
  STORAGE_MODES,
  THEMES,
} from "@saporb/contracts";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const syncColumns = () => ({
  id: text("id").primaryKey(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  deletedAt: integer("deleted_at"),
});

export const profiles = sqliteTable("profiles", {
  ...syncColumns(),
  name: text("name").notNull(),
  avatarUri: text("avatar_uri"),
  language: text("language", { enum: LANGUAGES }).notNull(),
  currency: text("currency").notNull(),
  timeZone: text("time_zone").notNull(),
  theme: text("theme", { enum: THEMES }).notNull(),
  modules: text("modules", { mode: "json" }).$type<AppModule[]>().notNull(),
  storageMode: text("storage_mode", { enum: STORAGE_MODES }).notNull(),
  assistantName: text("assistant_name").notNull(),
});

export const accounts = sqliteTable("accounts", {
  ...syncColumns(),
  kind: text("kind", { enum: ACCOUNT_KINDS }).notNull(),
  name: text("name").notNull(),
  subtype: text("subtype"),
  currency: text("currency").notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
});

export const categories = sqliteTable("categories", {
  ...syncColumns(),
  kind: text("kind", { enum: CATEGORY_KINDS }).notNull(),
  key: text("key"),
  name: text("name"),
  icon: text("icon").notNull(),
});

export const ledgerEntries = sqliteTable(
  "ledger_entries",
  {
    ...syncColumns(),
    kind: text("kind", { enum: ENTRY_KINDS }).notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    fromAccountId: text("from_account_id").references(() => accounts.id),
    toAccountId: text("to_account_id").references(() => accounts.id),
    categoryId: text("category_id").references(() => categories.id),
    merchant: text("merchant").notNull().default(""),
    note: text("note").notNull().default(""),
    occurredAt: integer("occurred_at").notNull(),
  },
  (table) => [
    index("ledger_entries_from_idx").on(table.fromAccountId),
    index("ledger_entries_to_idx").on(table.toAccountId),
    index("ledger_entries_occurred_idx").on(table.occurredAt),
  ],
);

/** Local log of changed records, consumed later by the sync engine. */
export const changeLog = sqliteTable(
  "change_log",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    changedAt: integer("changed_at").notNull(),
  },
  (table) => [index("change_log_entity_idx").on(table.entity, table.entityId)],
);

/** Remembers completed actions so a retried request is applied only once. */
export const actionLog = sqliteTable("action_log", {
  requestId: text("request_id").primaryKey(),
  action: text("action").notNull(),
  actor: text("actor").notNull(),
  result: text("result", { mode: "json" }).notNull(),
  executedAt: integer("executed_at").notNull(),
});

export const budgets = sqliteTable("budgets", {
  ...syncColumns(),
  name: text("name").notNull(),
  monthlyLimit: integer("monthly_limit").notNull(),
  currency: text("currency").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  note: text("note").notNull().default(""),
});

export const categoryLimits = sqliteTable(
  "category_limits",
  {
    ...syncColumns(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    monthlyLimit: integer("monthly_limit").notNull(),
    currency: text("currency").notNull(),
  },
  (table) => [index("category_limits_category_idx").on(table.categoryId)],
);

/** Imported data kept until SapOrb supports the matching feature. */
export const legacyImports = sqliteTable("legacy_imports", {
  ...syncColumns(),
  source: text("source", { enum: ["sapdevnexus"] }).notNull(),
  section: text("section").notNull(),
  accountId: text("account_id").references(() => accounts.id),
  payload: text("payload").notNull(),
});

export const chatSessions = sqliteTable("chat_sessions", {
  ...syncColumns(),
  title: text("title").notNull(),
  pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
});

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    ...syncColumns(),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id),
    role: text("role", { enum: CHAT_ROLES }).notNull(),
    content: text("content").notNull(),
    model: text("model"),
    actions: text("actions", { mode: "json" }).$type<ChatAction[]>().notNull(),
    hasImage: integer("has_image", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("chat_messages_session_idx").on(table.sessionId, table.createdAt)],
);

/** Device-only preferences that are never synced. */
export const deviceSettings = sqliteTable("device_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
