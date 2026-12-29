import * as SecureStore from "expo-secure-store";

export const AI_PROVIDERS = [
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "OpenAI" },
  { id: "claude", label: "Claude" },
  { id: "openrouter", label: "OpenRouter" },
] as const;

export type AiProvider = (typeof AI_PROVIDERS)[number]["id"];

export interface AiCredentials {
  provider: AiProvider;
  apiKey: string;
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
