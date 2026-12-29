import { bytesToHex, type CryptoProvider, hexToBytes } from "@saporb/core";
import { requireNativeModule } from "expo";
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  getRandomBytes,
} from "expo-crypto";

interface KdfModule {
  pbkdf2Sha256(passwordHex: string, saltHex: string, iterations: number): Promise<string>;
}

let kdf: KdfModule | null = null;

/** Native implementations, since key derivation is too slow in JavaScript on a phone. */
export const deviceCrypto: CryptoProvider = {
  randomBytes: (length) => getRandomBytes(length),
  pbkdf2: async (password, salt, iterations) => {
    kdf ??= requireNativeModule<KdfModule>("SapOrbKdf");
    return hexToBytes(await kdf.pbkdf2Sha256(bytesToHex(password), bytesToHex(salt), iterations));
  },
  encrypt: async (key, nonce, plaintext, aad) => {
    const sealed = await aesEncryptAsync(plaintext, await AESEncryptionKey.import(key), {
      nonce: { bytes: nonce },
      additionalData: aad,
    });
    return (await sealed.combined()).slice(nonce.length);
  },
  decrypt: async (key, nonce, ciphertext, aad) => {
    const combined = new Uint8Array(nonce.length + ciphertext.length);
    combined.set(nonce);
    combined.set(ciphertext, nonce.length);
    return aesDecryptAsync(AESSealedData.fromCombined(combined), await AESEncryptionKey.import(key), {
      additionalData: aad,
    });
  },
};
