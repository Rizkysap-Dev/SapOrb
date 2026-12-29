import { z } from "zod";

export const idSchema = z.string().min(1).max(64);

/** Milliseconds since the Unix epoch. */
export const timestampSchema = z.number().int().nonnegative();

/** ISO 4217 currency code. */
export const currencySchema = z.string().regex(/^[A-Z]{3}$/);

/** An amount in the currency's minor units, such as cents. */
export const minorAmountSchema = z.number().int().safe();

export const syncFieldsSchema = z.object({
  id: idSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
});

export type SyncFields = z.infer<typeof syncFieldsSchema>;

export const PERMISSION_LEVELS = ["none", "read", "write"] as const;
export const permissionLevelSchema = z.enum(PERMISSION_LEVELS);
export type PermissionLevel = z.infer<typeof permissionLevelSchema>;
