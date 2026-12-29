import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, bytesToUtf8, equalBytes, hexToBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

export { bytesToHex, bytesToUtf8, equalBytes, hexToBytes, utf8ToBytes };

/** Cryptographic primitives. Platforms can replace them with native implementations. */
export interface CryptoProvider {
  randomBytes(length: number): Uint8Array;
  /** PBKDF2-HMAC-SHA256 producing a 32-byte key. */
  pbkdf2(password: Uint8Array, salt: Uint8Array, iterations: number): Promise<Uint8Array>;
  /** AES-256-GCM. Returns the ciphertext followed by the 16-byte tag. */
  encrypt(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  decrypt(key: Uint8Array, nonce: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
}

export function createCryptoProvider(randomBytes: (length: number) => Uint8Array): CryptoProvider {
  return {
    randomBytes,
    pbkdf2: (password, salt, iterations) => pbkdf2Async(sha256, password, salt, { c: iterations, dkLen: 32 }),
    encrypt: async (key, nonce, plaintext, aad) => gcm(key, nonce, aad).encrypt(plaintext),
    decrypt: async (key, nonce, ciphertext, aad) => gcm(key, nonce, aad).decrypt(ciphertext),
  };
}

/** Normalizes a password so the same characters always produce the same bytes. */
export function passwordBytes(password: string): Uint8Array {
  return utf8ToBytes(password.normalize("NFKC"));
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i;

export function toBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let chunk = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const value = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    chunk +=
      ALPHABET[(value >> 18) & 63] +
      (ALPHABET[(value >> 12) & 63] as string) +
      (b === undefined ? "=" : ALPHABET[(value >> 6) & 63]) +
      (c === undefined ? "=" : ALPHABET[value & 63]);
    if (chunk.length >= 8192) {
      chunks.push(chunk);
      chunk = "";
    }
  }
  chunks.push(chunk);
  return chunks.join("");
}

export function fromBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0) throw new Error("Invalid base64");
  const padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((text.length / 4) * 3 - padding);
  const at = (index: number) => {
    const code = text.charCodeAt(index);
    if (code === 61 && index >= text.length - padding) return 0;
    const value = code < 128 ? (LOOKUP[code] as number) : -1;
    if (value < 0) throw new Error("Invalid base64");
    return value;
  };
  let offset = 0;
  for (let i = 0; i < text.length; i += 4) {
    const value = (at(i) << 18) | (at(i + 1) << 12) | (at(i + 2) << 6) | at(i + 3);
    out[offset++] = (value >> 16) & 255;
    if (offset < out.length) out[offset++] = (value >> 8) & 255;
    if (offset < out.length) out[offset++] = value & 255;
  }
  return out;
}
