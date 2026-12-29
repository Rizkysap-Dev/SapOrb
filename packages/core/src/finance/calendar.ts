export interface CalendarDay {
  year: number;
  month: number; // 1-12
  day: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let value = formatters.get(timeZone);
  if (!value) {
    const options: Intl.DateTimeFormatOptions = {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    };
    try {
      value = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
    } catch {
      value = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
    }
    formatters.set(timeZone, value);
  }
  return value;
}

export function wallClock(timestamp: number, timeZone: string) {
  const parts: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(timestamp)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year ?? 1970,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: (parts.hour ?? 0) % 24,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

export function calendarDay(timestamp: number, timeZone: string): CalendarDay {
  const { year, month, day } = wallClock(timestamp, timeZone);
  return { year, month, day };
}

/** Timestamp of midnight at the start of a calendar day. Out-of-range days and months roll over. */
export function startOfDay({ year, month, day }: CalendarDay, timeZone: string): number {
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(guess, timeZone);
    const seen = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
    guess += target - seen;
  }
  return guess;
}

export function addDays({ year, month, day }: CalendarDay, amount: number): CalendarDay {
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function addMonths({ year, month }: CalendarDay, amount: number): CalendarDay {
  const date = new Date(Date.UTC(year, month - 1 + amount, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: 1 };
}

export function daysInMonth({ year, month }: CalendarDay): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthRange(timestamp: number, timeZone: string): { start: number; end: number } {
  const today = calendarDay(timestamp, timeZone);
  return {
    start: startOfDay({ ...today, day: 1 }, timeZone),
    end: startOfDay(addMonths(today, 1), timeZone),
  };
}
