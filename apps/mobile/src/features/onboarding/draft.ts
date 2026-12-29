import { type AppModule, type Language, MODULES, type WalletType } from "@saporb/contracts";

export interface WalletDraft {
  name: string;
  type: WalletType;
}

export interface OnboardingDraft {
  language: Language;
  currency: string;
  name: string;
  modules: AppModule[];
  wallets: WalletDraft[];
}

const SUGGESTIONS: Record<string, WalletDraft[]> = {
  IDR: [
    { name: "BCA", type: "bank" },
    { name: "Mandiri", type: "bank" },
    { name: "BRI", type: "bank" },
    { name: "BNI", type: "bank" },
    { name: "GoPay", type: "e_wallet" },
    { name: "OVO", type: "e_wallet" },
    { name: "DANA", type: "e_wallet" },
  ],
  USD: [
    { name: "PayPal", type: "e_wallet" },
    { name: "Venmo", type: "e_wallet" },
    { name: "Cash App", type: "e_wallet" },
  ],
  EUR: [
    { name: "Revolut", type: "bank" },
    { name: "N26", type: "bank" },
    { name: "PayPal", type: "e_wallet" },
  ],
  GBP: [
    { name: "Monzo", type: "bank" },
    { name: "Revolut", type: "bank" },
    { name: "PayPal", type: "e_wallet" },
  ],
  INR: [
    { name: "Paytm", type: "e_wallet" },
    { name: "PhonePe", type: "e_wallet" },
  ],
  MYR: [
    { name: "Maybank", type: "bank" },
    { name: "Touch 'n Go", type: "e_wallet" },
  ],
};

export const walletSuggestions = (currency: string): WalletDraft[] => SUGGESTIONS[currency] ?? [];

export type Step = "welcome" | "profile" | "modules" | "wallets" | "storage" | "ai";

export const DEFAULT_MODULES: AppModule[] = MODULES.filter((module) => module !== "news");

export function stepsFor(modules: readonly AppModule[]): Step[] {
  const steps: Step[] = ["welcome", "profile", "modules", "wallets", "storage", "ai"];
  return modules.includes("finance") ? steps : steps.filter((step) => step !== "wallets");
}

export function canContinue(step: Step, draft: OnboardingDraft): boolean {
  if (step === "profile") return draft.name.trim().length > 0;
  if (step === "modules") return draft.modules.length > 0;
  return true;
}

export function toggleModule(modules: readonly AppModule[], module: AppModule): AppModule[] {
  return modules.includes(module)
    ? modules.filter((item) => item !== module)
    : MODULES.filter((item) => item === module || modules.includes(item));
}

export function walletsFor(draft: OnboardingDraft, cashName: string): WalletDraft[] {
  if (!draft.modules.includes("finance")) return [];
  const seen = new Set([cashName.toLowerCase()]);
  const extra = draft.wallets
    .map((wallet) => ({ ...wallet, name: wallet.name.trim() }))
    .filter((wallet) => {
      const key = wallet.name.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return [{ name: cashName, type: "cash" }, ...extra];
}
