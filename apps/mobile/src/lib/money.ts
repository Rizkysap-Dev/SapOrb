/** Splits off the trailing digit group so it can be shown in a muted color. */
export function splitMoney(formatted: string): { major: string; minor: string } {
  const index = Math.max(formatted.lastIndexOf("."), formatted.lastIndexOf(","));
  if (index === -1 || !/^\d{1,3}$/.test(formatted.slice(index + 1))) return { major: formatted, minor: "" };
  return { major: formatted.slice(0, index), minor: formatted.slice(index) };
}
