import { z } from "zod";
import { currencySchema, idSchema, minorAmountSchema, syncFieldsSchema, timestampSchema } from "./common";

export const ACCOUNT_KINDS = ["wallet", "vault", "goal", "investment", "debt"] as const;
export const accountKindSchema = z.enum(ACCOUNT_KINDS);
export type AccountKind = z.infer<typeof accountKindSchema>;

export const WALLET_TYPES = ["cash", "bank", "e_wallet", "credit_card"] as const;
export const walletTypeSchema = z.enum(WALLET_TYPES);
export type WalletType = z.infer<typeof walletTypeSchema>;

export const accountSchema = syncFieldsSchema.extend({
  kind: accountKindSchema,
  name: z.string().trim().min(1).max(60),
  subtype: z.string().max(40).nullable(),
  currency: currencySchema,
  archived: z.boolean(),
});
export type Account = z.infer<typeof accountSchema>;

export const ENTRY_KINDS = ["income", "expense", "transfer", "adjustment"] as const;
export const entryKindSchema = z.enum(ENTRY_KINDS);
export type EntryKind = z.infer<typeof entryKindSchema>;

/**
 * A movement of money. Money leaves `fromAccountId` and arrives in `toAccountId`.
 * Income has no source account and expenses have no destination account.
 */
export const ledgerEntrySchema = syncFieldsSchema.extend({
  kind: entryKindSchema,
  amount: minorAmountSchema.positive(),
  currency: currencySchema,
  fromAccountId: idSchema.nullable(),
  toAccountId: idSchema.nullable(),
  categoryId: idSchema.nullable(),
  merchant: z.string().max(120),
  note: z.string().max(1000),
  occurredAt: timestampSchema,
});
export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;

export const CATEGORY_KINDS = ["income", "expense"] as const;
export const categoryKindSchema = z.enum(CATEGORY_KINDS);
export type CategoryKind = z.infer<typeof categoryKindSchema>;

export const categorySchema = syncFieldsSchema.extend({
  kind: categoryKindSchema,
  /** Translation key for built-in categories. Custom categories use `name`. */
  key: z.string().max(40).nullable(),
  name: z.string().trim().max(60).nullable(),
  icon: z.string().max(40),
});
export type Category = z.infer<typeof categorySchema>;

export const budgetSchema = syncFieldsSchema.extend({
  name: z.string().trim().min(1).max(60),
  monthlyLimit: minorAmountSchema.positive(),
  currency: currencySchema,
  active: z.boolean(),
  note: z.string().max(500),
});
export type Budget = z.infer<typeof budgetSchema>;

export const categoryLimitSchema = syncFieldsSchema.extend({
  categoryId: idSchema,
  monthlyLimit: minorAmountSchema.positive(),
  currency: currencySchema,
});
export type CategoryLimit = z.infer<typeof categoryLimitSchema>;
