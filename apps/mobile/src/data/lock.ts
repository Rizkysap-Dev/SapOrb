import { type LockConfig, lockConfigSchema } from "@saporb/core";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

const KEY = "saporb.app-lock";

/** Throws when stored lock data is unreadable, so a damaged record never unlocks the app. */
export async function loadLock(): Promise<LockConfig | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return null;
  return lockConfigSchema.parse(JSON.parse(raw));
}

export async function saveLock(config: LockConfig): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(config), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearLock(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}

export type BiometricKind = "face" | "fingerprint";

export async function availableBiometrics(): Promise<BiometricKind | null> {
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    if (!hardware || !enrolled) return null;
    return types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION) ? "face" : "fingerprint";
  } catch {
    return null;
  }
}

export async function authenticateBiometrics(promptMessage: string, cancelLabel: string): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel,
      disableDeviceFallback: true,
      fallbackLabel: "",
      requireConfirmation: false,
    });
    return result.success;
  } catch {
    return false;
  }
}
