import { profileInputSchema, walletTypeSchema } from "@saporb/contracts";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { accounts, categories, profiles } from "../db/schema";
import { DEFAULT_CATEGORIES } from "../finance/defaults";
import { findProfile, newSyncFields, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite } from "./registry";

export const getProfile = defineRead({
  name: "profile.get",
  description: "Get the user's profile and preferences.",
  scope: "profile",
  input: z.object({}),
  run: (ctx) => findProfile(ctx.db),
});

export const completeOnboarding = defineWrite({
  name: "profile.onboard",
  description: "Create the user's profile with default categories and wallets.",
  scope: "profile",
  localOnly: true,
  input: z.object({
    profile: profileInputSchema,
    wallets: z.array(z.object({ name: z.string().trim().min(1).max(60), type: walletTypeSchema })).max(20),
  }),
  run: async (ctx, input) => {
    if (await findProfile(ctx.tx)) throw new ActionError("conflict", "Profile already exists");

    const profile = { ...newSyncFields(ctx), ...input.profile };
    await ctx.tx.insert(profiles).values(profile);
    await ctx.track("profile", profile.id);

    for (const category of DEFAULT_CATEGORIES) {
      const row = { ...newSyncFields(ctx), ...category, name: null };
      await ctx.tx.insert(categories).values(row);
      await ctx.track("category", row.id);
    }

    for (const wallet of input.wallets) {
      const row = {
        ...newSyncFields(ctx),
        kind: "wallet" as const,
        name: wallet.name,
        subtype: wallet.type,
        currency: profile.currency,
        archived: false,
      };
      await ctx.tx.insert(accounts).values(row);
      await ctx.track("account", row.id);
    }

    return profile;
  },
});

export const updateProfile = defineWrite({
  name: "profile.update",
  description: "Update the user's profile and preferences.",
  scope: "profile",
  input: z.object({
    name: profileInputSchema.shape.name.optional(),
    avatarUri: profileInputSchema.shape.avatarUri.unwrap().optional(),
    language: profileInputSchema.shape.language.optional(),
    timeZone: profileInputSchema.shape.timeZone.optional(),
    theme: profileInputSchema.shape.theme.unwrap().optional(),
    modules: profileInputSchema.shape.modules.optional(),
    assistantName: profileInputSchema.shape.assistantName.unwrap().optional(),
    storageMode: profileInputSchema.shape.storageMode.unwrap().optional(),
  }),
  run: async (ctx, input) => {
    const current = await requireProfile(ctx.tx);
    const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
    const next = { ...current, ...changes, updatedAt: ctx.now() };
    await ctx.tx.update(profiles).set(next).where(eq(profiles.id, current.id));
    await ctx.track("profile", current.id);
    return next;
  },
});
