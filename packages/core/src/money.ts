const ZERO_DECIMAL = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "IDR",
  "ISK",
  "JPY",
  "KMF",
  "KRW",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

/**
 * Number of minor-unit digits SapOrb stores for a currency.
 * This table is fixed on purpose: changing a value would rescale stored amounts.
 */
export function currencyDigits(currency: string): number {
  if (ZERO_DECIMAL.has(currency)) return 0;
  if (THREE_DECIMAL.has(currency)) return 3;
  return 2;
}

export function toMinorUnits(major: number, currency: string): number {
  const value = Math.round(major * 10 ** currencyDigits(currency));
  if (!Number.isSafeInteger(value)) throw new RangeError("Amount is out of range");
  return value;
}

export function fromMinorUnits(minor: number, currency: string): number {
  return minor / 10 ** currencyDigits(currency);
}

export function formatMoney(minor: number, currency: string, locale: string): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(fromMinorUnits(minor, currency));
}

/**
 * Parses user input into minor units. Accepts `.` or `,` as the decimal separator
 * and ignores grouping separators. Returns null when the input is not a valid amount.
 */
export function parseMoney(input: string, currency: string): number | null {
  const cleaned = input.replace(/[\s ']/g, "");
  if (!/^\d[\d.,]*$/.test(cleaned)) return null;

  const digits = currencyDigits(currency);
  const lastSeparator = Math.max(cleaned.lastIndexOf("."), cleaned.lastIndexOf(","));
  let whole = cleaned;
  let fraction = "";

  if (lastSeparator !== -1) {
    const tail = cleaned.slice(lastSeparator + 1);
    const separator = cleaned[lastSeparator] as string;
    const occurrences = cleaned.split(separator).length - 1;
    const isDecimal = digits > 0 && occurrences === 1 && tail.length > 0 && tail.length <= digits;
    if (isDecimal) {
      whole = cleaned.slice(0, lastSeparator);
      fraction = tail;
    }
  }

  const groups = whole.split(/[.,]/);
  if (groups.length > 1 && groups.slice(1).some((group) => group.length !== 3)) return null;

  const value = Number(groups.join("") + fraction.padEnd(digits, "0"));
  return Number.isSafeInteger(value) ? value : null;
}
