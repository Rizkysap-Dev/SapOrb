import { z } from "zod";
import { currencySchema, syncFieldsSchema } from "./common";

export const LANGUAGES = ["en", "id"] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const THEMES = ["dark", "light", "system"] as const;
export const themeSchema = z.enum(THEMES);
export type ThemePreference = z.infer<typeof themeSchema>;

export const MODULES = ["finance", "planning", "learning", "goals", "notes", "news"] as const;
export const moduleSchema = z.enum(MODULES);
export type AppModule = z.infer<typeof moduleSchema>;

export const STORAGE_MODES = ["local", "backup", "sync"] as const;
export const storageModeSchema = z.enum(STORAGE_MODES);
export type StorageMode = z.infer<typeof storageModeSchema>;

export const profileInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  avatarUri: z.string().max(2048).nullable().default(null),
  language: languageSchema,
  currency: currencySchema,
  timeZone: z.string().min(1).max(64),
  theme: themeSchema.default("dark"),
  modules: z.array(moduleSchema).min(1),
  storageMode: storageModeSchema.default("local"),
  assistantName: z.string().trim().min(1).max(30).default("Sap"),
});
export type ProfileInput = z.input<typeof profileInputSchema>;

export const profileSchema = syncFieldsSchema.extend(profileInputSchema.shape);
export type Profile = z.infer<typeof profileSchema>;
