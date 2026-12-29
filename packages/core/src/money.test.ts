import { describe, expect, test } from "bun:test";
import { computeBalances, validateMovement } from "./finance/ledger";
import { formatMoney, parseMoney, toMinorUnits } from "./money";

describe("money", () => {
  test("converts to minor units", () => {
    expect(toMinorUnits(12.34, "USD")).toBe(1234);
    expect(toMinorUnits(25_000, "IDR")).toBe(25_000);
    expect(toMinorUnits(1.5, "KWD")).toBe(1500);
  });

  test("parses localized input", () => {
    expect(parseMoney("25.000", "IDR")).toBe(25_000);
    expect(parseMoney("1,250.50", "USD")).toBe(125_050);
    expect(parseMoney("1.250,50", "EUR")).toBe(125_050);
    expect(parseMoney("12.5", "USD")).toBe(1250);
    expect(parseMoney("1,000", "USD")).toBe(100_000);
    expect(parseMoney("abc", "USD")).toBeNull();
    expect(parseMoney("1.2.3", "IDR")).toBeNull();
  });

  test("formats with the currency's digits", () => {
    expect(formatMoney(123_456, "USD", "en-US")).toBe("$1,234.56");
    expect(formatMoney(25_000, "IDR", "id-ID")).toMatch(/25\.000$/);
  });
});

describe("ledger", () => {
  test("ignores deleted entries", () => {
    const balances = computeBalances([
      { fromAccountId: null, toAccountId: "a", amount: 100, deletedAt: null },
      { fromAccountId: "a", toAccountId: "b", amount: 40, deletedAt: null },
      { fromAccountId: "a", toAccountId: null, amount: 999, deletedAt: 1 },
    ]);
    expect(balances.get("a")).toBe(60);
    expect(balances.get("b")).toBe(40);
  });

  test("validates movement shapes", () => {
    expect(validateMovement("transfer", "a", "a")).not.toBeNull();
    expect(validateMovement("adjustment", null, "a")).toBeNull();
    expect(validateMovement("expense", "a", "b")).not.toBeNull();
  });
});
