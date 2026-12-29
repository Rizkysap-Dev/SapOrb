export const FOCUS_MODES = ["focus", "shortBreak", "longBreak"] as const;
export type FocusMode = (typeof FOCUS_MODES)[number];

export const FOCUS_PRESETS: Record<FocusMode, number[]> = {
  focus: [15, 25, 45, 60, 90],
  shortBreak: [5, 10, 15],
  longBreak: [15, 20, 30, 45],
};

export type FocusDurations = Record<FocusMode, number>;
export const DEFAULT_DURATIONS: FocusDurations = { focus: 25, shortBreak: 5, longBreak: 15 };

export interface FocusTarget {
  title: string;
  agendaItemId: string | null;
  subjectId: string | null;
  missionId: string | null;
}

export const NO_TARGET: FocusTarget = { title: "", agendaItemId: null, subjectId: null, missionId: null };

export interface TimerState {
  /** Identifies the session so it is logged once. */
  id: string;
  mode: FocusMode;
  minutes: number;
  /** Remaining milliseconds while paused. */
  remaining: number;
  /** End timestamp while running. */
  endsAt: number | null;
  target: FocusTarget;
}

export const clampMinutes = (value: number) => Math.max(1, Math.min(180, Math.round(value) || 1));

export function newTimer(id: string, mode: FocusMode, minutes: number, target: FocusTarget): TimerState {
  const length = clampMinutes(minutes);
  return { id, mode, minutes: length, remaining: length * 60_000, endsAt: null, target };
}

export function remainingAt(timer: TimerState, now: number): number {
  return timer.endsAt === null ? timer.remaining : Math.max(0, timer.endsAt - now);
}

export function startTimer(timer: TimerState, now: number): TimerState {
  return timer.endsAt === null ? { ...timer, endsAt: now + timer.remaining } : timer;
}

export function pauseTimer(timer: TimerState, now: number): TimerState {
  return timer.endsAt === null ? timer : { ...timer, remaining: remainingAt(timer, now), endsAt: null };
}

export function hasStarted(timer: TimerState): boolean {
  return timer.endsAt !== null || timer.remaining < timer.minutes * 60_000;
}

/** Whole minutes focused so far. */
export function elapsedMinutes(timer: TimerState, now: number): number {
  const left = remainingAt(timer, now);
  if (left <= 1000) return timer.minutes;
  return Math.floor((timer.minutes * 60_000 - left) / 60_000);
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function parse(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function readDurations(value: string | null): FocusDurations {
  const parsed = parse(value);
  const read = (mode: FocusMode) => {
    const minutes = parsed?.[mode];
    return typeof minutes === "number" ? clampMinutes(minutes) : DEFAULT_DURATIONS[mode];
  };
  return { focus: read("focus"), shortBreak: read("shortBreak"), longBreak: read("longBreak") };
}

export function readTimer(value: string | null): TimerState | null {
  const parsed = parse(value) as Partial<TimerState> | null;
  if (
    !parsed ||
    typeof parsed.id !== "string" ||
    !FOCUS_MODES.includes(parsed.mode as FocusMode) ||
    typeof parsed.minutes !== "number" ||
    typeof parsed.remaining !== "number"
  ) {
    return null;
  }
  return {
    id: parsed.id,
    mode: parsed.mode as FocusMode,
    minutes: clampMinutes(parsed.minutes),
    remaining: parsed.remaining,
    endsAt: typeof parsed.endsAt === "number" ? parsed.endsAt : null,
    target: { ...NO_TARGET, ...parsed.target },
  };
}
