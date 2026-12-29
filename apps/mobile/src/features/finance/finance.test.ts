import { describe, expect, test } from "bun:test";
import type { LedgerEntry } from "@saporb/contracts";
import {
  displayKeypad,
  formatCompactMoney,
  keypadToMinor,
  minorToField,
  minorToKeypad,
  pressKey,
} from "../../lib/money";
import { type EntryForm, exceedsBalance, formFromEntry, isFormValid, toEntryInput } from "./entryForm";
import { wealthBreakdown } from "./wealth";

const type = (keys: string[], currency: string) =>
  keys.reduce((value, key) => pressKey(value, key, currency), "");

describe("keypad", () => {
  test("handles whole and decimal currencies", () => {
    expect(type(["5", "000"], "IDR")).toBe("5000");
    expect(type(["0", "000"], "IDR")).toBe("0");
    expect(type(["1", ".", "2", "5", "9"], "USD")).toBe("1.25");
    expect(type([".", "5"], "USD")).toBe("0.5");
    expect(type(["1", "2", "back"], "USD")).toBe("1");
  });

  test("round-trips minor units", () => {
    expect(keypadToMinor("1.25", "USD")).toBe(125);
    expect(keypadToMinor("5000", "IDR")).toBe(5000);
    expect(minorToKeypad(125, "USD")).toBe("1.25");
    expect(minorToKeypad(5, "USD")).toBe("0.05");
    expect(minorToKeypad(1000, "USD")).toBe("10");
    expect(minorToField(150, "USD", "id-ID")).toBe("1,5");
    expect(displayKeypad("1250.5", "en-US")).toBe("1,250.5");
  });

  test("formats compact amounts", () => {
    expect(formatCompactMoney(1_500_000, "IDR", "id-ID")).toBe("Rp 1,5jt");
    expect(formatCompactMoney(250_000, "USD", "en-US")).toBe("$2.5K");
  });
});

describe("entry form", () => {
  const form: EntryForm = {
    kind: "expense",
    amount: 500,
    accountId: "a",
    destinationId: "b",
    categoryId: "c",
    merchant: "",
    note: "",
    occurredAt: 1,
  };

  test("maps each kind to ledger accounts", () => {
    expect(toEntryInput(form)).toMatchObject({ fromAccountId: "a", toAccountId: null, categoryId: "c" });
    expect(toEntryInput({ ...form, kind: "income" })).toMatchObject({
      fromAccountId: null,
      toAccountId: "a",
    });
    expect(toEntryInput({ ...form, kind: "transfer" })).toMatchObject({
      fromAccountId: "a",
      toAccountId: "b",
      categoryId: null,
    });
    expect(isFormValid({ ...form, kind: "transfer", destinationId: "a" })).toBe(false);
  });

  test("restores a form from an entry", () => {
    const entry = { ...toEntryInput({ ...form, kind: "income" }), id: "e" } as LedgerEntry;
    expect(formFromEntry(entry)).toMatchObject({ kind: "income", accountId: "a" });
    const previous = { ...toEntryInput(form), id: "e" } as LedgerEntry;
    expect(exceedsBalance(form, 0, false, previous)).toBe(false);
    expect(exceedsBalance(form, 100, false)).toBe(true);
    expect(exceedsBalance(form, 100, true)).toBe(false);
  });
});

test("groups accounts for the wealth breakdown", () => {
  expect(
    wealthBreakdown([
      { kind: "wallet", subtype: "cash", balance: 100 },
      { kind: "wallet", subtype: "credit_card", balance: -20 },
      { kind: "goal", subtype: null, balance: 50 },
      { kind: "debt", subtype: "borrowed", balance: -10 },
    ]),
  ).toMatchObject({ cash: 100, credit: -20, savings: 50, borrowed: -10 });
});
