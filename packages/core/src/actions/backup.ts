import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type Backup,
  backupDataSchema,
  backupSchema,
  ENTRY_KINDS,
  MODULES,
  profileInputSchema,
} from "@saporb/contracts";
import { eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { CSV_COLUMNS, entriesToCsv } from "../backup/csv";
import { validateBackupData } from "../backup/format";
import { importLegacyChats } from "../backup/legacyChats";
import { importLegacyFinance } from "../backup/legacyFinance";
import { importLegacyGrowth } from "../backup/legacyGrowth";
import { convertPrototype, PROTOTYPE_CURRENCY, parsePrototypeBackup } from "../backup/prototype";
import { replaceAll, replaceFinance } from "../backup/store";
import {
  accountDetails,
  accounts,
  agendaItems,
  billPayments,
  bills,
  budgets,
  categories,
  categoryLimits,
  chatMessages,
  chatSessions,
  focusSessions,
  learningModules,
  ledgerEntries,
  legacyImports,
  memories,
  missionSteps,
  missions,
  notes,
  profiles,
  subjects,
  templateActivities,
  xpEvents,
} from "../db/schema";
import { markReplaced } from "../sync/client";
import { findProfile, newSyncFields, requireProfile } from "./helpers";
import { ActionError, defineRead, defineWrite } from "./registry";

export const exportBackup = defineRead({
  name: "backup.export",
  description: "Export all user data as a backup.",
  scope: "profile",
  localOnly: true,
  input: z.object({}),
  run: async (ctx): Promise<Backup> => ({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: ctx.now(),
    data: {
      profile: await requireProfile(ctx.db),
      accounts: await ctx.db.select().from(accounts),
      categories: await ctx.db.select().from(categories),
      ledgerEntries: await ctx.db.select().from(ledgerEntries),
      budgets: await ctx.db.select().from(budgets),
      categoryLimits: await ctx.db.select().from(categoryLimits),
      accountDetails: await ctx.db.select().from(accountDetails),
      bills: await ctx.db.select().from(bills),
      billPayments: await ctx.db.select().from(billPayments),
      legacyImports: await ctx.db.select().from(legacyImports),
      chatSessions: await ctx.db.select().from(chatSessions),
      chatMessages: await ctx.db.select().from(chatMessages),
      memories: await ctx.db.select().from(memories),
      subjects: await ctx.db.select().from(subjects),
      learningModules: await ctx.db.select().from(learningModules),
      missions: await ctx.db.select().from(missions),
      missionSteps: await ctx.db.select().from(missionSteps),
      agendaItems: await ctx.db.select().from(agendaItems),
      templateActivities: await ctx.db.select().from(templateActivities),
      notes: await ctx.db.select().from(notes),
      focusSessions: await ctx.db.select().from(focusSessions),
      xpEvents: await ctx.db.select().from(xpEvents),
    },
  }),
});

export const restoreBackup = defineWrite({
  name: "backup.restore",
  description: "Replace all user data with a backup.",
  scope: "profile",
  localOnly: true,
  input: z.object({ backup: backupSchema }),
  run: async (ctx, { backup }) => {
    try {
      validateBackupData(backup.data);
    } catch (error) {
      throw new ActionError("invalid_input", error instanceof Error ? error.message : String(error));
    }
    await replaceAll(ctx, backup.data);
    await importLegacyFinance(ctx);
    await importLegacyGrowth(ctx);
    await markReplaced(ctx.tx);
    return backup.data.profile;
  },
});

const label = z.string().trim().min(1).max(60);

export const importPrototype = defineWrite({
  name: "backup.import_prototype",
  description: "Replace finance data and add growth data from a SapDevNexus prototype backup.",
  scope: "profile",
  localOnly: true,
  input: z.object({
    backup: z.unknown(),
    /** Creates the profile when importing during onboarding. */
    profile: profileInputSchema.optional(),
    labels: z
      .object({
        monthlyVault: label,
        yearlyVault: label,
        permanentVault: label,
        unknownAccount: label,
        budget: label,
      })
      .optional(),
  }),
  run: async (ctx, input) => {
    let profile = await findProfile(ctx.tx);
    if (!profile) {
      if (!input.profile) throw new ActionError("not_found", "Profile has not been created");
      profile = { ...newSyncFields(ctx), ...input.profile };
      await ctx.tx.insert(profiles).values(profile);
      await ctx.track("profile", profile.id);
    }
    if (profile.currency !== PROTOTYPE_CURRENCY || !profile.modules.includes("finance")) {
      const modules = profile.modules;
      profile = {
        ...profile,
        currency: PROTOTYPE_CURRENCY,
        modules: MODULES.filter((module) => module === "finance" || modules.includes(module)),
        updatedAt: ctx.now(),
      };
      await ctx.tx.update(profiles).set(profile).where(eq(profiles.id, profile.id));
      await ctx.track("profile", profile.id);
    }
    const converted = convertPrototype(
      parsePrototypeBackup(input.backup),
      profile.currency,
      ctx,
      input.labels,
    );
    const data = backupDataSchema.parse({ profile, ...converted, categoryLimits: [] });
    validateBackupData(data);
    await replaceFinance(ctx, data);
    await importLegacyChats(ctx);
    await importLegacyFinance(ctx);
    await importLegacyGrowth(ctx);
    await markReplaced(ctx.tx);
    return { profile, skipped: converted.skipped };
  },
});

export const exportEntriesCsv = defineRead({
  name: "finance.export_csv",
  description: "Export all ledger entries as CSV.",
  scope: "finance",
  localOnly: true,
  input: z.object({
    labels: z
      .object({
        columns: z.record(z.enum(CSV_COLUMNS), z.string()),
        kinds: z.record(z.enum(ENTRY_KINDS), z.string()),
        categories: z.record(z.string(), z.string()),
      })
      .optional(),
  }),
  run: async (ctx, input) => {
    const profile = await requireProfile(ctx.db);
    const entries = await ctx.db.select().from(ledgerEntries).where(isNull(ledgerEntries.deletedAt));
    const csv = entriesToCsv(
      entries,
      await ctx.db.select().from(accounts),
      await ctx.db.select().from(categories),
      profile.timeZone,
      input.labels,
    );
    return { csv, count: entries.length };
  },
});
