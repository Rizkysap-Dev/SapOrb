import { currencySchema, type Language, languageSchema } from "@saporb/contracts";

export const CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "IDR",
  "JPY",
  "SGD",
  "MYR",
  "AUD",
  "CAD",
  "CNY",
  "INR",
  "KRW",
  "SAR",
  "AED",
  "BRL",
] as const;

export function resolveLanguage(code: string | null | undefined): Language {
  const parsed = languageSchema.safeParse(code?.toLowerCase());
  return parsed.success ? parsed.data : "en";
}

export function resolveCurrency(code: string | null | undefined): string {
  const parsed = currencySchema.safeParse(code?.toUpperCase());
  return parsed.success ? parsed.data : "USD";
}

export function currencyOptions(preferred: string): string[] {
  return [preferred, ...CURRENCIES.filter((code) => code !== preferred)];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters
    .map((part) => Array.from(part ?? "")[0] ?? "")
    .join("")
    .toUpperCase();
}

export function greetingKey(hour: number): "morning" | "afternoon" | "evening" {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}
