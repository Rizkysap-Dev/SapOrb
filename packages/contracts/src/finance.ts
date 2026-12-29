import { z } from "zod";
import { currencySchema, idSchema, minorAmountSchema, syncFieldsSchema, timestampSchema } from "./common";
import { dateKeySchema } from "./growth";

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

export const VAULT_TIERS = ["monthly", "yearly", "permanent"] as const;
export type VaultTier = (typeof VAULT_TIERS)[number];

export const SWEEP_PERIODS = ["monthly", "yearly"] as const;
export const sweepPeriodSchema = z.enum(SWEEP_PERIODS);
export type SweepPeriod = z.infer<typeof sweepPeriodSchema>;

export const INVESTMENT_TYPES = ["stocks", "funds", "crypto", "gold", "deposit", "other"] as const;
export const investmentTypeSchema = z.enum(INVESTMENT_TYPES);
export type InvestmentType = z.infer<typeof investmentTypeSchema>;

export const DEBT_TYPES = ["lent", "borrowed"] as const;
export const debtTypeSchema = z.enum(DEBT_TYPES);
export type DebtType = z.infer<typeof debtTypeSchema>;

/** Extra details for a vault, goal, investment, or debt. Shares its ID with the account. */
export const accountDetailSchema = syncFieldsSchema.extend({
  /** Savings target for a goal, or the original amount of a debt. */
  targetAmount: minorAmountSchema.nonnegative().nullable(),
  deadline: dateKeySchema.nullable(),
  note: z.string().max(500),
  sweepToId: idSchema.nullable(),
  sweepEvery: sweepPeriodSchema.nullable(),
  lastSweep: dateKeySchema.nullable(),
  /** Investment cost basis for entries created up to `basisAt`. */
  basis: minorAmountSchema.nonnegative().nullable(),
  basisAt: timestampSchema.nullable(),
});
export type AccountDetail = z.infer<typeof accountDetailSchema>;

export const BILL_FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export const billFrequencySchema = z.enum(BILL_FREQUENCIES);
export type BillFrequency = z.infer<typeof billFrequencySchema>;

export const billSchema = syncFieldsSchema.extend({
  name: z.string().trim().min(1).max(60),
  amount: minorAmountSchema.positive(),
  currency: currencySchema,
  accountId: idSchema,
  categoryId: idSchema.nullable(),
  frequency: billFrequencySchema,
  /** The date the schedule repeats from. */
  anchorDate: dateKeySchema,
  nextDue: dateKeySchema,
  autoPay: z.boolean(),
  remind: z.boolean(),
  active: z.boolean(),
});
export type Bill = z.infer<typeof billSchema>;

/** Links a bill occurrence to the expense that paid it. Shares its ID with the ledger entry. */
export const billPaymentSchema = syncFieldsSchema.extend({
  billId: idSchema,
  dueDate: dateKeySchema,
});
export type BillPayment = z.infer<typeof billPaymentSchema>;
