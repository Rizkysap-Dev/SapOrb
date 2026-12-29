import { describe, expect, test } from "bun:test";
import { DEFAULT_CATEGORIES } from "@saporb/core";
import {
  canContinue,
  type OnboardingDraft,
  stepsFor,
  toggleModule,
  walletsFor,
} from "../features/onboarding/draft";
import en from "../i18n/locales/en.json";
import id from "../i18n/locales/id.json";
import { currencyOptions, greetingKey, initials, resolveCurrency, resolveLanguage } from "./locale";
import { splitMoney } from "./money";

function keys(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === "object" && child !== null ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

describe("translations", () => {
  test("every language has the same keys", () => {
    expect(keys(id).sort()).toEqual(keys(en).sort());
  });

  test("default categories are translated", () => {
    for (const category of DEFAULT_CATEGORIES) expect(Object.keys(en.categories)).toContain(category.key);
  });
});

describe("locale helpers", () => {
  test("falls back for unsupported values", () => {
    expect(resolveLanguage("id")).toBe("id");
    expect(resolveLanguage("fr")).toBe("en");
    expect(resolveCurrency(null)).toBe("USD");
    expect(currencyOptions("IDR")[0]).toBe("IDR");
    expect(new Set(currencyOptions("IDR")).size).toBe(currencyOptions("IDR").length);
  });

  test("builds initials and greetings", () => {
    expect(initials("Alex Kim")).toBe("AK");
    expect(initials("sam")).toBe("S");
    expect(greetingKey(8)).toBe("morning");
    expect(greetingKey(20)).toBe("evening");
  });

  test("splits money for two-tone display", () => {
    expect(splitMoney("$1,234.56")).toEqual({ major: "$1,234", minor: ".56" });
    expect(splitMoney("Rp 500")).toEqual({ major: "Rp 500", minor: "" });
  });
});

describe("onboarding draft", () => {
  const draft: OnboardingDraft = {
    language: "en",
    currency: "USD",
    name: " ",
    modules: ["finance"],
    wallets: [
      { name: "Bank", type: "bank" },
      { name: "bank ", type: "bank" },
      { name: "Cash", type: "cash" },
    ],
  };

  test("validates steps", () => {
    expect(canContinue("profile", draft)).toBe(false);
    expect(stepsFor(["notes"])).not.toContain("wallets");
    expect(toggleModule(["notes"], "finance")).toEqual(["finance", "notes"]);
  });

  test("deduplicates wallets", () => {
    expect(walletsFor(draft, "Cash").map((wallet) => wallet.name)).toEqual(["Cash", "Bank"]);
    expect(walletsFor({ ...draft, modules: ["notes"] }, "Cash")).toEqual([]);
  });
});
