import { currencyDigits, formatMoney, fromMinorUnits, toMinorUnits } from "@saporb/core";

/** Splits off the trailing digit group so it can be shown in a muted color. */
export function splitMoney(formatted: string): { major: string; minor: string } {
  const index = Math.max(formatted.lastIndexOf("."), formatted.lastIndexOf(","));
  if (index === -1 || !/^\d{1,3}$/.test(formatted.slice(index + 1))) return { major: formatted, minor: "" };
  return { major: formatted.slice(0, index), minor: formatted.slice(index) };
}

export function formatCompactMoney(minor: number, currency: string, locale: string): string {
  const major = fromMinorUnits(minor, currency);
  if (Math.abs(major) < 1000) return formatMoney(minor, currency, locale);
  const units: [number, string][] = locale.startsWith("id")
    ? [
        [1e12, "T"],
        [1e9, "M"],
        [1e6, "jt"],
        [1e3, "rb"],
      ]
    : [
        [1e12, "T"],
        [1e9, "B"],
        [1e6, "M"],
        [1e3, "K"],
      ];
  const [size, suffix] = units.find(([limit]) => Math.abs(major) >= limit) ?? [1, ""];
  const scaled = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(major) / size);
  const sign = major < 0 ? "-" : "";
  return `${sign}${currencySymbol(currency, locale)}${locale.startsWith("id") ? " " : ""}${scaled}${suffix}`;
}

export function currencySymbol(currency: string, locale: string): string {
  const parts = new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(0);
  return parts.find((part) => part.type === "currency")?.value ?? currency;
}

export function decimalSeparator(locale: string): string {
  return (
    new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === "decimal")?.value ?? "."
  );
}

/**
 * Keypad input is kept as a plain string with "." as the decimal point, such as "1250.5".
 */
export function pressKey(value: string, key: string, currency: string): string {
  const digits = currencyDigits(currency);
  if (key === "back") return value.slice(0, -1);
  if (key === ".") {
    if (digits === 0 || value.includes(".")) return value;
    return `${value || "0"}.`;
  }
  const [whole = "", fraction] = value.split(".");
  if (fraction !== undefined) {
    return fraction.length + key.length <= digits ? value + key : value;
  }
  const next = (whole === "0" || whole === "" ? key.replace(/^0+/, "") : whole + key) || "0";
  return next.length > 12 ? value : next;
}

export function keypadToMinor(value: string, currency: string): number {
  if (!value) return 0;
  const digits = currencyDigits(currency);
  const [whole = "0", fraction = ""] = value.split(".");
  return Number((whole || "0") + fraction.padEnd(digits, "0").slice(0, digits));
}

export function minorToKeypad(minor: number, currency: string): string {
  if (minor === 0) return "";
  const digits = currencyDigits(currency);
  const text = String(Math.abs(minor)).padStart(digits + 1, "0");
  if (digits === 0) return text;
  const whole = text.slice(0, -digits);
  const fraction = text.slice(-digits).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function displayKeypad(value: string, locale: string): string {
  const [whole = "0", fraction] = (value || "0").split(".");
  const grouped = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Number(whole || "0"));
  return fraction === undefined ? grouped : `${grouped}${decimalSeparator(locale)}${fraction}`;
}

/** Converts keypad text into an editable field value for the locale. */
export function minorToField(minor: number, currency: string, locale: string): string {
  return minorToKeypad(minor, currency).replace(".", decimalSeparator(locale));
}

const QUICK_AMOUNTS: Record<string, number[]> = {
  IDR: [50_000, 125_000, 250_000, 500_000],
  JPY: [500, 1_000, 2_500, 5_000],
  KRW: [5_000, 10_000, 25_000, 50_000],
  INR: [100, 250, 500, 1_000],
  VND: [50_000, 100_000, 250_000, 500_000],
};

export function quickAmounts(currency: string): number[] {
  const values =
    QUICK_AMOUNTS[currency] ??
    (currencyDigits(currency) === 0 ? [500, 1_000, 2_500, 5_000] : [5, 10, 25, 50]);
  return values.map((value) => toMinorUnits(value, currency));
}
