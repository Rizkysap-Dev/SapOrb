import {
  ACCOUNT_KINDS,
  ACTIVITY_CATEGORIES,
  type AppModule,
  BILL_FREQUENCIES,
  CATEGORY_KINDS,
  CHAT_ROLES,
  type ChatAction,
  ENTRY_KINDS,
  LANGUAGES,
  MISSION_CATEGORIES,
  NOTE_CATEGORIES,
  STORAGE_MODES,
  SWEEP_PERIODS,
  THEMES,
  XP_SOURCES,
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

export const accountDetails = sqliteTable("account_details", {
  ...syncColumns(),
  id: text("id")
    .primaryKey()
    .references(() => accounts.id),
  targetAmount: integer("target_amount"),
  deadline: text("deadline"),
  note: text("note").notNull().default(""),
  sweepToId: text("sweep_to_id").references(() => accounts.id),
  sweepEvery: text("sweep_every", { enum: SWEEP_PERIODS }),
  lastSweep: text("last_sweep"),
  basis: integer("basis"),
  basisAt: integer("basis_at"),
});

export const bills = sqliteTable("bills", {
  ...syncColumns(),
  name: text("name").notNull(),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull(),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id),
  categoryId: text("category_id").references(() => categories.id),
  frequency: text("frequency", { enum: BILL_FREQUENCIES }).notNull(),
  anchorDate: text("anchor_date").notNull(),
  nextDue: text("next_due").notNull(),
  autoPay: integer("auto_pay", { mode: "boolean" }).notNull().default(false),
  remind: integer("remind", { mode: "boolean" }).notNull().default(true),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const billPayments = sqliteTable(
  "bill_payments",
  {
    ...syncColumns(),
    id: text("id")
      .primaryKey()
      .references(() => ledgerEntries.id),
    billId: text("bill_id")
      .notNull()
      .references(() => bills.id),
    dueDate: text("due_date").notNull(),
  },
  (table) => [index("bill_payments_bill_idx").on(table.billId)],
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

export const memories = sqliteTable("memories", {
  ...syncColumns(),
  topic: text("topic").notNull(),
  content: text("content").notNull(),
});

export const subjects = sqliteTable("subjects", {
  ...syncColumns(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
});

export const learningModules = sqliteTable(
  "learning_modules",
  {
    ...syncColumns(),
    subjectId: text("subject_id")
      .notNull()
      .references(() => subjects.id),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    position: integer("position").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("learning_modules_subject_idx").on(table.subjectId)],
);

export const missions = sqliteTable("missions", {
  ...syncColumns(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  category: text("category", { enum: MISSION_CATEGORIES }).notNull(),
  deadline: text("deadline").notNull(),
});

export const missionSteps = sqliteTable(
  "mission_steps",
  {
    ...syncColumns(),
    missionId: text("mission_id")
      .notNull()
      .references(() => missions.id),
    title: text("title").notNull(),
    notes: text("notes").notNull().default(""),
    position: integer("position").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("mission_steps_mission_idx").on(table.missionId)],
);

const activityColumns = () => ({
  title: text("title").notNull(),
  category: text("category", { enum: ACTIVITY_CATEGORIES }).notNull(),
  emoji: text("emoji").notNull().default(""),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  notes: text("notes").notNull().default(""),
});

export const agendaItems = sqliteTable(
  "agenda_items",
  {
    ...syncColumns(),
    ...activityColumns(),
    date: text("date").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [index("agenda_items_date_idx").on(table.date)],
);

export const templateActivities = sqliteTable("template_activities", {
  ...syncColumns(),
  ...activityColumns(),
  weekday: integer("weekday").notNull(),
});

export const notes = sqliteTable(
  "notes",
  {
    ...syncColumns(),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    summary: text("summary").notNull().default(""),
    category: text("category", { enum: NOTE_CATEGORIES }).notNull(),
    emoji: text("emoji").notNull().default(""),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull(),
    pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
    subjectId: text("subject_id").references(() => subjects.id),
  },
  (table) => [index("notes_subject_idx").on(table.subjectId)],
);

export const focusSessions = sqliteTable(
  "focus_sessions",
  {
    ...syncColumns(),
    title: text("title").notNull(),
    minutes: integer("minutes").notNull(),
    endedAt: integer("ended_at").notNull(),
    agendaItemId: text("agenda_item_id").references(() => agendaItems.id),
    subjectId: text("subject_id").references(() => subjects.id),
    missionId: text("mission_id").references(() => missions.id),
  },
  (table) => [index("focus_sessions_ended_idx").on(table.endedAt)],
);

export const xpEvents = sqliteTable(
  "xp_events",
  {
    ...syncColumns(),
    source: text("source", { enum: XP_SOURCES }).notNull(),
    sourceId: text("source_id"),
    points: integer("points").notNull(),
    date: text("date").notNull(),
  },
  (table) => [index("xp_events_source_idx").on(table.sourceId), index("xp_events_date_idx").on(table.date)],
);

/** Device-only preferences that are never synced. */
export const deviceSettings = sqliteTable("device_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
