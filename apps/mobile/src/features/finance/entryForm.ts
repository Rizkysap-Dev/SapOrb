import type { EntryKind, LedgerEntry } from "@saporb/contracts";

export type FormKind = Exclude<EntryKind, "adjustment">;

export interface EntryForm {
  kind: FormKind;
  amount: number;
  accountId: string | null;
  destinationId: string | null;
  categoryId: string | null;
  merchant: string;
  note: string;
  occurredAt: number;
}

export function formFromEntry(entry: LedgerEntry): EntryForm {
  const kind: FormKind = entry.kind === "adjustment" ? "expense" : entry.kind;
  return {
    kind,
    amount: entry.amount,
    accountId: kind === "income" ? entry.toAccountId : entry.fromAccountId,
    destinationId: kind === "transfer" ? entry.toAccountId : null,
    categoryId: entry.categoryId,
    merchant: entry.merchant,
    note: entry.note,
    occurredAt: entry.occurredAt,
  };
}

export function isFormValid(form: EntryForm): boolean {
  if (form.amount <= 0 || !form.accountId) return false;
  if (form.kind === "transfer") return Boolean(form.destinationId) && form.destinationId !== form.accountId;
  return true;
}

export function toEntryInput(form: EntryForm) {
  return {
    kind: form.kind,
    amount: form.amount,
    fromAccountId: form.kind === "income" ? null : form.accountId,
    toAccountId:
      form.kind === "income" ? form.accountId : form.kind === "transfer" ? form.destinationId : null,
    categoryId: form.kind === "transfer" ? null : form.categoryId,
    merchant: form.merchant,
    note: form.note,
    occurredAt: form.occurredAt,
  };
}

/** Warns when an expense is larger than the wallet balance. */
export function exceedsBalance(
  form: EntryForm,
  balance: number,
  isCredit: boolean,
  previous?: LedgerEntry,
): boolean {
  if (form.kind === "income" || isCredit) return false;
  const refund = previous && previous.fromAccountId === form.accountId ? previous.amount : 0;
  return form.amount > balance + refund;
}
