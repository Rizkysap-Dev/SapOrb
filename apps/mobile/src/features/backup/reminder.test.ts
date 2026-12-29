import { describe, expect, test } from "bun:test";
import { exportName, isBackupDue, parseTimestamp } from "./reminder";

describe("backup helpers", () => {
  test("names export files", () => {
    expect(exportName("saporb-backup", "json", new Date(2026, 0, 5, 9, 7))).toBe(
      "saporb-backup-2026-01-05-0907.json",
    );
  });

  test("reminds after a week", () => {
    const week = 7 * 24 * 60 * 60_000;
    expect(isBackupDue(null, 0, week - 1)).toBe(false);
    expect(isBackupDue(null, 0, week)).toBe(true);
    expect(isBackupDue(10, 0, week)).toBe(false);
    expect(parseTimestamp("123")).toBe(123);
    expect(parseTimestamp(null)).toBeNull();
  });
});
