import { describe, expect, test } from "bun:test";
import {
  addMonthsToKey,
  growthTabs,
  isValidRange,
  keyFromLocal,
  localDate,
  nextSlot,
  noteMarkdown,
  parseClock,
} from "./helpers";
import {
  DEFAULT_DURATIONS,
  elapsedMinutes,
  formatCountdown,
  hasStarted,
  NO_TARGET,
  newTimer,
  pauseTimer,
  readDurations,
  readTimer,
  remainingAt,
  startTimer,
} from "./timer";

describe("growth helpers", () => {
  test("shows tabs for enabled modules", () => {
    expect(growthTabs(["notes", "finance", "planning"])).toEqual(["daily", "notes"]);
  });

  test("parses clock input", () => {
    expect(parseClock("8")).toBe("08:00");
    expect(parseClock("830")).toBe("08:30");
    expect(parseClock("08.30")).toBe("08:30");
    expect(parseClock("23:59")).toBe("23:59");
    expect(parseClock("24:00")).toBeNull();
    expect(parseClock("abc")).toBeNull();
    expect(isValidRange("09:00", "08:00")).toBe(false);
  });

  test("handles dates", () => {
    expect(keyFromLocal(localDate("2026-02-28").getTime())).toBe("2026-02-28");
    expect(addMonthsToKey("2026-01-31", 1)).toBe("2026-02-28");
    expect(nextSlot(new Date(2026, 0, 1, 9, 10))).toEqual({ startTime: "09:30", endTime: "10:30" });
    expect(nextSlot(new Date(2026, 0, 1, 23, 50))).toEqual({ startTime: "22:59", endTime: "23:59" });
  });

  test("exports a note as Markdown", () => {
    expect(noteMarkdown({ title: "T", summary: "S", content: "C" })).toBe("# T\n\n> S\n\nC");
  });
});

describe("focus timer", () => {
  test("tracks elapsed time across pauses", () => {
    let timer = newTimer("t", "focus", 25, NO_TARGET);
    expect(hasStarted(timer)).toBe(false);
    timer = startTimer(timer, 0);
    timer = pauseTimer(timer, 5 * 60_000);
    expect(remainingAt(timer, 99 * 60_000)).toBe(20 * 60_000);
    expect(elapsedMinutes(timer, 99 * 60_000)).toBe(5);
    timer = startTimer(timer, 10 * 60_000);
    expect(elapsedMinutes(timer, 40 * 60_000)).toBe(25);
    expect(readTimer(JSON.stringify(timer))).toEqual(timer);
  });

  test("formats and restores state", () => {
    expect(formatCountdown(25 * 60_000)).toBe("25:00");
    expect(formatCountdown(90 * 60_000)).toBe("1:30:00");
    expect(readTimer("nope")).toBeNull();
    expect(readDurations(null)).toEqual(DEFAULT_DURATIONS);
    expect(readDurations('{"focus":500}').focus).toBe(180);
  });
});
