import { addDays, type CalendarDay, calendarDay } from "../finance/calendar";

const pad = (value: number) => String(value).padStart(2, "0");

export function formatDateKey({ year, month, day }: CalendarDay): string {
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

export function parseDateKey(key: string): CalendarDay {
  const [year = 1970, month = 1, day = 1] = key.split("-").map(Number);
  return { year, month, day };
}

/** The calendar date of a timestamp in a time zone. */
export function dateKey(timestamp: number, timeZone: string): string {
  return formatDateKey(calendarDay(timestamp, timeZone));
}

export function shiftDateKey(key: string, days: number): string {
  return formatDateKey(addDays(parseDateKey(key), days));
}

function utc(key: string): number {
  const { year, month, day } = parseDateKey(key);
  return Date.UTC(year, month - 1, day);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** 1 is Monday and 7 is Sunday. */
export function weekdayOf(key: string): number {
  return new Date(utc(key)).getUTCDay() || 7;
}

export function weekStart(key: string): string {
  return shiftDateKey(key, 1 - weekdayOf(key));
}

export function toMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

export function durationMinutes(item: { startTime: string; endTime: string }): number {
  return Math.max(0, toMinutes(item.endTime) - toMinutes(item.startTime));
}
