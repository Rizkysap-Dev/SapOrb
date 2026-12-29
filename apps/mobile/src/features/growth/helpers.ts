import type { AppModule } from "@saporb/contracts";
import { fromMinutes, parseDateKey, toMinutes } from "@saporb/core";

export const GROWTH_TABS = [
  { tab: "daily", module: "planning" },
  { tab: "learn", module: "learning" },
  { tab: "missions", module: "goals" },
  { tab: "notes", module: "notes" },
] as const satisfies readonly { tab: string; module: AppModule }[];

export type GrowthTab = (typeof GROWTH_TABS)[number]["tab"];

export function growthTabs(modules: readonly AppModule[]): GrowthTab[] {
  return GROWTH_TABS.filter((item) => modules.includes(item.module)).map((item) => item.tab);
}

/** A local Date for formatting a calendar date. */
export function localDate(key: string): Date {
  const { year, month, day } = parseDateKey(key);
  return new Date(year, month - 1, day, 12);
}

export function keyFromLocal(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Accepts inputs such as 8, 830, 8:30, or 08.30. */
export function parseClock(input: string): string | null {
  const value = input.trim().replace(/[.\s]/g, ":");
  const match = /^(\d{1,2})(?::?(\d{2}))?$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  if (hours > 23 || minutes > 59) return null;
  return fromMinutes(hours * 60 + minutes);
}

export function isValidRange(start: string | null, end: string | null): boolean {
  return start !== null && end !== null && toMinutes(end) > toMinutes(start);
}

/** The next half hour, with a one-hour slot that stays inside the day. */
export function nextSlot(now: Date, minutes = 60): { startTime: string; endTime: string } {
  const rounded = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30;
  const start = Math.min(rounded, 23 * 60 + 59 - minutes);
  return { startTime: fromMinutes(start), endTime: fromMinutes(start + minutes) };
}

export function progressOf(done: number, total: number): number {
  return total > 0 ? done / total : 0;
}

export function addMonthsToKey(key: string, months: number): string {
  const { year, month, day } = parseDateKey(key);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

export function noteMarkdown(note: { title: string; summary: string; content: string }): string {
  return [`# ${note.title}`, note.summary ? `> ${note.summary}` : "", note.content]
    .filter(Boolean)
    .join("\n\n");
}
