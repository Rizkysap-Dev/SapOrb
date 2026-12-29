import type { AiProviderId } from "@saporb/contracts";
import * as SecureStore from "expo-secure-store";

export const AI_PROVIDERS = [
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "OpenAI" },
  { id: "claude", label: "Claude" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "custom", label: "OpenAI-compatible" },
] as const satisfies readonly { id: AiProviderId; label: string }[];

export type AiProvider = AiProviderId;

export interface AiCredentials {
  provider: AiProvider;
  apiKey: string;
  baseUrl?: string;
  model?: string;
}

const KEY = "saporb.ai-credentials";

export async function loadAiCredentials(): Promise<AiCredentials | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AiCredentials;
  } catch {
    return null;
  }
}

export async function saveAiCredentials(credentials: AiCredentials): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(credentials), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function clearAiCredentials(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}

export const providerLabel = (id: AiProvider) => AI_PROVIDERS.find((p) => p.id === id)?.label ?? id;
