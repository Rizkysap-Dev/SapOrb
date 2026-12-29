import { bytesToHex, utf8ToBytes } from "@saporb/core";

export function newToken(prefix: string): string {
  return `${prefix}_${bytesToHex(crypto.getRandomValues(new Uint8Array(32)))}`;
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", utf8ToBytes(token));
  return bytesToHex(new Uint8Array(digest));
}

export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([hashToken(a), hashToken(b)]);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}
