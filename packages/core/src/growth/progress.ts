import type { ActivityCategory, NoteCategory, XpEvent, XpSource } from "@saporb/contracts";
import { shiftDateKey } from "./calendar";

export const XP_PER_LEVEL = 500;

export const XP_REWARDS: Record<Exclude<XpSource, "focus" | "imported">, number> = {
  agenda_item: 25,
  module: 50,
  step: 75,
  note: 30,
  finance: 25,
};

export function focusXp(minutes: number): number {
  return Math.max(25, minutes * 4);
}

export const ACTIVITY_EMOJI: Record<ActivityCategory, string> = {
  study: "📚",
  work: "💼",
  health: "🏃",
  personal: "🧘",
  rest: "😴",
};

export const NOTE_EMOJI: Record<NoteCategory, string> = {
  study: "📓",
  ideas: "💡",
  technical: "💻",
  work: "💼",
  journal: "✍️",
};

export const RANKS = [
  "novice",
  "apprentice",
  "ranger",
  "strategist",
  "architect",
  "vanguard",
  "ascendant",
  "grandmaster",
] as const;
export type Rank = (typeof RANKS)[number];

export function rankFor(level: number): Rank {
  if (level >= 10) return "grandmaster";
  if (level >= 8) return "ascendant";
  if (level >= 6) return "vanguard";
  return RANKS[Math.max(0, level - 1)] ?? "novice";
}

export interface GrowthProgress {
  xp: number;
  level: number;
  levelXp: number;
  rank: Rank;
  streak: number;
}

/** Derives level and streak. A streak stays alive until the end of the following day. */
export function computeProgress(events: readonly Pick<XpEvent, "points" | "date">[], today: string) {
  const xp = events.reduce((sum, event) => sum + event.points, 0);
  const level = 1 + Math.floor(xp / XP_PER_LEVEL);
  const days = new Set(events.map((event) => event.date));
  let day = days.has(today) ? today : shiftDateKey(today, -1);
  let streak = 0;
  while (days.has(day)) {
    streak++;
    day = shiftDateKey(day, -1);
  }
  return { xp, level, levelXp: xp % XP_PER_LEVEL, rank: rankFor(level), streak } satisfies GrowthProgress;
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.ceil(words / 180));
}

export function parseTags(text: string): string[] {
  const tags = text
    .split(",")
    .map((tag) => tag.trim().replace(/^#+/, "").trim().slice(0, 30).trim())
    .filter(Boolean);
  return [...new Set(tags)].slice(0, 20);
}
