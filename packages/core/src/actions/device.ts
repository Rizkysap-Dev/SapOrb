import { eq } from "drizzle-orm";
import { z } from "zod";
import { deviceSettings } from "../db/schema";
import { defineRead, defineWrite } from "./registry";

const keySchema = z.enum([
  "privacy_mode",
  "last_backup_at",
  "focus_timer",
  "focus_durations",
  "daily_briefing",
  "daily_reminder",
  "voice_settings",
  "voice_chat",
]);

export const getDeviceSetting = defineRead({
  name: "device.get_setting",
  description: "Read a device-only setting.",
  scope: "profile",
  localOnly: true,
  input: z.object({ key: keySchema }),
  run: async (ctx, input) => {
    const row = await ctx.db.select().from(deviceSettings).where(eq(deviceSettings.key, input.key)).get();
    return row?.value ?? null;
  },
});

export const setDeviceSetting = defineWrite({
  name: "device.set_setting",
  description: "Store a device-only setting.",
  scope: "profile",
  localOnly: true,
  input: z.object({ key: keySchema, value: z.string().max(4000) }),
  run: async (ctx, input) => {
    await ctx.tx
      .insert(deviceSettings)
      .values(input)
      .onConflictDoUpdate({ target: deviceSettings.key, set: { value: input.value } });
    return input;
  },
});
