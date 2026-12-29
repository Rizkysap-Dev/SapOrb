import {
  type EncryptionInfo,
  type EntityRecord,
  MAX_SYNC_RECORD,
  type SyncEntity,
  type SyncRecord,
} from "@saporb/contracts";
import { BACKUP_ITERATIONS, MIN_BACKUP_PASSWORD } from "../backup/format";
import {
  bytesToUtf8,
  type CryptoProvider,
  fromBase64,
  passwordBytes,
  toBase64,
  utf8ToBytes,
} from "../security/crypto";
import { parseEntity } from "./entities";

export interface SyncCodec {
  encode(entity: SyncEntity, record: EntityRecord): Promise<SyncRecord>;
  decode(record: SyncRecord): Promise<EntityRecord>;
}

export class SyncError extends Error {
  constructor(
    readonly code:
      | "network"
      | "unauthorized"
      | "reset"
      | "incompatible"
      | "invalid"
      | "wrong_passphrase"
      | "too_large"
      | "server",
    message: string,
  ) {
    super(message);
    this.name = "SyncError";
  }
}

function wrap(entity: SyncEntity, record: EntityRecord, data: string): SyncRecord {
  if (data.length > MAX_SYNC_RECORD) throw new SyncError("too_large", `${entity} ${record.id} is too large`);
  return { entity, id: record.id, updatedAt: record.updatedAt, data };
}

function unwrap(record: SyncRecord, json: string): EntityRecord {
  try {
    const value = parseEntity(record.entity, JSON.parse(json));
    if (value.id !== record.id) throw new Error("Record ID mismatch");
    return value;
  } catch (error) {
    throw new SyncError("invalid", error instanceof Error ? error.message : String(error));
  }
}

export const plainCodec: SyncCodec = {
  encode: async (entity, record) => wrap(entity, record, JSON.stringify(record)),
  decode: async (record) => unwrap(record, record.data),
};

const CHECK = "saporb-sync";

async function seal(crypto: CryptoProvider, key: Uint8Array, text: string, aad: string): Promise<string> {
  const nonce = crypto.randomBytes(12);
  const sealed = await crypto.encrypt(key, nonce, utf8ToBytes(text), utf8ToBytes(aad));
  const out = new Uint8Array(nonce.length + sealed.length);
  out.set(nonce);
  out.set(sealed, nonce.length);
  return toBase64(out);
}

async function open(crypto: CryptoProvider, key: Uint8Array, data: string, aad: string): Promise<string> {
  const bytes = fromBase64(data);
  return bytesToUtf8(await crypto.decrypt(key, bytes.slice(0, 12), bytes.slice(12), utf8ToBytes(aad)));
}

export async function createEncryption(
  crypto: CryptoProvider,
  passphrase: string,
  iterations = BACKUP_ITERATIONS,
): Promise<{ info: EncryptionInfo; key: Uint8Array }> {
  if ([...passphrase].length < MIN_BACKUP_PASSWORD) {
    throw new SyncError("wrong_passphrase", `Use at least ${MIN_BACKUP_PASSWORD} characters`);
  }
  const salt = crypto.randomBytes(16);
  const key = await crypto.pbkdf2(passwordBytes(passphrase), salt, iterations);
  const check = await seal(crypto, key, CHECK, CHECK);
  return { info: { salt: toBase64(salt), iterations, check }, key };
}

export async function unlockEncryption(
  crypto: CryptoProvider,
  info: EncryptionInfo,
  passphrase: string,
): Promise<Uint8Array> {
  if (!passphrase) throw new SyncError("wrong_passphrase", "Enter the passphrase");
  const key = await crypto.pbkdf2(passwordBytes(passphrase), fromBase64(info.salt), info.iterations);
  try {
    if ((await open(crypto, key, info.check, CHECK)) === CHECK) return key;
  } catch {
    // Reported below.
  }
  throw new SyncError("wrong_passphrase", "The passphrase is wrong");
}

export function encryptedCodec(crypto: CryptoProvider, key: Uint8Array): SyncCodec {
  const aad = (entity: SyncEntity, id: string, updatedAt: number) => `${entity}|${id}|${updatedAt}`;
  return {
    encode: async (entity, record) =>
      wrap(
        entity,
        record,
        await seal(crypto, key, JSON.stringify(record), aad(entity, record.id, record.updatedAt)),
      ),
    decode: async (record) => {
      let json: string;
      try {
        json = await open(crypto, key, record.data, aad(record.entity, record.id, record.updatedAt));
      } catch {
        throw new SyncError("invalid", "A synced record could not be decrypted");
      }
      return unwrap(record, json);
    },
  };
}
