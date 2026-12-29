import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type Backup,
  type BackupData,
  backupSchema,
  ENCRYPTED_BACKUP_FORMAT,
  type EncryptedBackup,
  encryptedBackupSchema,
} from "@saporb/contracts";
import { validateMovement } from "../finance/ledger";
import {
  bytesToUtf8,
  type CryptoProvider,
  fromBase64,
  passwordBytes,
  toBase64,
  utf8ToBytes,
} from "../security/crypto";
import { BackupError } from "./errors";
import { isPrototypeBackup, type PrototypeBackup, parsePrototypeBackup } from "./prototype";

export const BACKUP_ITERATIONS = 600_000;
export const MIN_BACKUP_PASSWORD = 8;

function index<T extends { id: string }>(rows: readonly T[], name: string): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (map.has(row.id)) throw new BackupError("invalid_data", `Duplicate ${name} ${row.id}`);
    map.set(row.id, row);
  }
  return map;
}

/** Checks that records refer to each other consistently. */
export function validateBackupData(data: BackupData): void {
  const fail = (message: string): never => {
    throw new BackupError("invalid_data", message);
  };
  if (data.profile.deletedAt !== null) fail("The profile is deleted");
  const accounts = index(data.accounts, "account");
  const categories = index(data.categories, "category");
  const entries = index(data.ledgerEntries, "entry");
  index(data.budgets, "budget");
  index(data.categoryLimits, "category limit");
  index(data.legacyImports, "legacy import");
  const sessions = index(data.chatSessions, "chat");
  index(data.chatMessages, "message");
  index(data.memories, "memory");
  for (const message of data.chatMessages) {
    if (!sessions.has(message.sessionId)) fail(`Message ${message.id} refers to a missing chat`);
  }

  index(data.accountDetails, "account detail");
  const bills = index(data.bills, "bill");
  index(data.billPayments, "bill payment");
  for (const detail of data.accountDetails) {
    if (!accounts.has(detail.id) || (detail.sweepToId && !accounts.has(detail.sweepToId))) {
      fail(`Details for ${detail.id} refer to a missing account`);
    }
  }
  for (const bill of data.bills) {
    if (!accounts.has(bill.accountId) || (bill.categoryId && !categories.has(bill.categoryId))) {
      fail(`Bill ${bill.id} refers to missing data`);
    }
  }
  for (const payment of data.billPayments) {
    if (!entries.has(payment.id) || !bills.has(payment.billId)) fail(`Bill payment ${payment.id} is broken`);
  }

  const subjects = index(data.subjects, "subject");
  const missions = index(data.missions, "mission");
  const agenda = index(data.agendaItems, "agenda item");
  index(data.learningModules, "module");
  index(data.missionSteps, "step");
  index(data.templateActivities, "template");
  index(data.notes, "note");
  index(data.focusSessions, "focus session");
  index(data.xpEvents, "XP event");
  const check = (id: string | null, rows: Map<string, unknown>, owner: string) => {
    if (id && !rows.has(id)) fail(`${owner} refers to missing data`);
  };
  for (const module of data.learningModules) check(module.subjectId, subjects, `Module ${module.id}`);
  for (const step of data.missionSteps) check(step.missionId, missions, `Step ${step.id}`);
  for (const note of data.notes) check(note.subjectId, subjects, `Note ${note.id}`);
  for (const session of data.focusSessions) {
    const owner = `Focus session ${session.id}`;
    check(session.agendaItemId, agenda, owner);
    check(session.subjectId, subjects, owner);
    check(session.missionId, missions, owner);
  }

  for (const entry of data.ledgerEntries) {
    const problem = validateMovement(entry.kind, entry.fromAccountId, entry.toAccountId);
    if (problem) fail(problem);
    for (const id of [entry.fromAccountId, entry.toAccountId]) {
      if (!id) continue;
      const account = accounts.get(id);
      if (!account) fail(`Entry ${entry.id} refers to a missing account`);
      else if (account.currency !== entry.currency) fail(`Entry ${entry.id} has a mismatched currency`);
    }
    if (entry.categoryId && !categories.has(entry.categoryId)) {
      fail(`Entry ${entry.id} refers to a missing category`);
    }
  }
  for (const limit of data.categoryLimits) {
    if (!categories.has(limit.categoryId)) fail(`Limit ${limit.id} refers to a missing category`);
  }
  for (const legacy of data.legacyImports) {
    if (legacy.accountId && !accounts.has(legacy.accountId)) {
      fail(`Legacy import ${legacy.id} refers to a missing account`);
    }
  }
  if (data.budgets.filter((budget) => budget.active && budget.deletedAt === null).length > 1) {
    fail("More than one budget is active");
  }
}

export function parseBackup(value: unknown): Backup {
  const header = value as { format?: unknown; version?: unknown } | null;
  if (header?.format !== BACKUP_FORMAT) throw new BackupError("unknown_format", "Not a SapOrb backup");
  if (typeof header.version === "number" && header.version > BACKUP_VERSION) {
    throw new BackupError("newer_version", "This backup was made by a newer version of SapOrb");
  }
  const parsed = backupSchema.safeParse(value);
  if (!parsed.success) throw new BackupError("invalid_data", parsed.error.message);
  validateBackupData(parsed.data.data);
  return parsed.data;
}

export type BackupFile =
  | { kind: "backup"; backup: Backup }
  | { kind: "encrypted"; file: EncryptedBackup }
  | { kind: "prototype"; backup: PrototypeBackup };

function readJson(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new BackupError("unreadable", "The file is not valid JSON");
  }
}

/** Identifies a backup file and validates what can be read without a password. */
export function inspectBackup(text: string): BackupFile {
  const value = readJson(text);
  const header = (typeof value === "object" && value !== null ? value : {}) as {
    format?: unknown;
    version?: unknown;
  };
  if (header.format === BACKUP_FORMAT) return { kind: "backup", backup: parseBackup(value) };
  if (header.format === ENCRYPTED_BACKUP_FORMAT) {
    if (typeof header.version === "number" && header.version > 1) {
      throw new BackupError("newer_version", "This backup was made by a newer version of SapOrb");
    }
    const parsed = encryptedBackupSchema.safeParse(value);
    if (!parsed.success) throw new BackupError("invalid_data", parsed.error.message);
    return { kind: "encrypted", file: parsed.data };
  }
  if (isPrototypeBackup(value)) return { kind: "prototype", backup: parsePrototypeBackup(value) };
  throw new BackupError("unknown_format", "Unrecognized backup file");
}

function associatedData(file: Omit<EncryptedBackup, "payload">): Uint8Array {
  return utf8ToBytes(
    [file.format, file.version, file.kdf.name, file.kdf.iterations, file.kdf.salt, file.cipher].join("|"),
  );
}

export function serializeBackup(backup: Backup): string {
  return JSON.stringify(backup);
}

export async function encryptBackup(
  crypto: CryptoProvider,
  backup: Backup,
  password: string,
  iterations = BACKUP_ITERATIONS,
): Promise<string> {
  if ([...password].length < MIN_BACKUP_PASSWORD) {
    throw new BackupError("weak_password", `Use at least ${MIN_BACKUP_PASSWORD} characters`);
  }
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const header: Omit<EncryptedBackup, "payload"> = {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: 1,
    kdf: { name: "pbkdf2-sha256", iterations, salt: toBase64(salt) },
    cipher: "aes-256-gcm",
  };
  const key = await crypto.pbkdf2(passwordBytes(password), salt, iterations);
  try {
    const sealed = await crypto.encrypt(
      key,
      nonce,
      utf8ToBytes(serializeBackup(backup)),
      associatedData(header),
    );
    const payload = new Uint8Array(nonce.length + sealed.length);
    payload.set(nonce);
    payload.set(sealed, nonce.length);
    return JSON.stringify({ ...header, payload: toBase64(payload) } satisfies EncryptedBackup);
  } finally {
    key.fill(0);
  }
}

export async function decryptBackup(
  crypto: CryptoProvider,
  file: EncryptedBackup,
  password: string,
): Promise<Backup> {
  let salt: Uint8Array;
  let payload: Uint8Array;
  try {
    salt = fromBase64(file.kdf.salt);
    payload = fromBase64(file.payload);
  } catch {
    throw new BackupError("invalid_data", "The encrypted backup is damaged");
  }
  if (salt.length < 16 || payload.length < 28) {
    throw new BackupError("invalid_data", "The encrypted backup is damaged");
  }
  if (!password) throw new BackupError("wrong_password", "Enter the backup password");

  const key = await crypto.pbkdf2(passwordBytes(password), salt, file.kdf.iterations);
  let plaintext: Uint8Array;
  try {
    plaintext = await crypto.decrypt(key, payload.slice(0, 12), payload.slice(12), associatedData(file));
  } catch {
    throw new BackupError("wrong_password", "The password is wrong or the file is damaged");
  } finally {
    key.fill(0);
  }
  return parseBackup(readJson(bytesToUtf8(plaintext)));
}

export interface BackupSummary {
  exportedAt: number;
  name: string;
  currency: string;
  accounts: number;
  entries: number;
  budgets: number;
}

export function summarizeBackup(backup: Backup): BackupSummary {
  const live = (rows: readonly { deletedAt: number | null }[]) =>
    rows.filter((row) => row.deletedAt === null).length;
  return {
    exportedAt: backup.exportedAt,
    name: backup.data.profile.name,
    currency: backup.data.profile.currency,
    accounts: live(backup.data.accounts),
    entries: live(backup.data.ledgerEntries),
    budgets: live(backup.data.budgets),
  };
}
