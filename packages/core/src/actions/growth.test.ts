import { beforeEach, describe, expect, test } from "bun:test";
import { createTestApp } from "../../test/helpers";
import {
  extractJson,
  generateLearningPlan,
  generateMissionPlan,
  generateSchedule,
  generateWeeklyTemplate,
} from "../ai/generate";
import { actionSchema } from "../ai/tools";
import type { AiClient } from "../ai/types";
import { legacyImports } from "../db/schema";
import { dateKey, daysBetween, shiftDateKey, weekdayOf, weekStart } from "../growth/calendar";
import { computeProgress, parseTags, rankFor } from "../growth/progress";
import {
  actions,
  addMissionSteps,
  addModules,
  applyTemplate,
  completeOnboarding,
  createAgendaItem,
  createLearningPlan,
  createMissionPlan,
  createNote,
  createTemplate,
  deleteFocusSession,
  deleteSubject,
  executeUndoable,
  exportBackup,
  getAssistantSettings,
  getGrowthProgress,
  getNote,
  importPrototype,
  listAgenda,
  listFocusSessions,
  listMissions,
  listNotes,
  listSubjects,
  listTemplates,
  logFocusSession,
  migrateLegacyGrowth,
  planWeek,
  replaceTemplates,
  restoreBackup,
  searchAll,
  setAssistantSettings,
  undoChanges,
  updateAgendaItem,
  updateMissionStep,
  updateModule,
  updateNote,
} from ".";

const profile = {
  name: "Alex",
  language: "en" as const,
  currency: "USD",
  timeZone: "UTC",
  modules: ["finance" as const, "planning" as const, "learning" as const, "goals" as const, "notes" as const],
};
const today = dateKey(1_700_000_000_000, "UTC");
const slot = { title: "Read", startTime: "08:00", endTime: "09:00" };

describe("growth", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>;

  beforeEach(async () => {
    app = await createTestApp();
    await app.runner.execute(completeOnboarding, { profile, wallets: [] });
  });

  const xp = async () => (await app.runner.execute(getGrowthProgress, {})).xp;

  test("awards XP once per completed agenda item", async () => {
    const item = await app.runner.execute(createAgendaItem, { ...slot, category: "study" });
    expect(item).toMatchObject({ date: today, emoji: "📚", completed: false });
    await app.runner.execute(updateAgendaItem, { id: item.id, completed: true });
    await app.runner.execute(updateAgendaItem, { id: item.id, completed: true });
    expect(await app.runner.execute(getGrowthProgress, {})).toMatchObject({ xp: 25, streak: 1, level: 1 });
    await app.runner.execute(updateAgendaItem, { id: item.id, completed: false });
    expect(await xp()).toBe(0);
    await app.runner.execute(updateAgendaItem, { id: item.id, completed: true });
    expect(await xp()).toBe(25);
    await expect(app.runner.execute(updateAgendaItem, { id: item.id, endTime: "07:00" })).rejects.toThrow();
  });

  test("plans a week atomically and undoes it", async () => {
    const existing = await app.runner.execute(createAgendaItem, slot);
    const { changes } = await executeUndoable(app.runner, planWeek, {
      replace: true,
      items: [
        { ...slot, title: "A", date: today },
        { ...slot, title: "B", date: shiftDateKey(today, 2) },
      ],
    });
    const range = { from: today, to: shiftDateKey(today, 6) };
    expect((await app.runner.execute(listAgenda, range)).map((item) => item.title)).toEqual(["A", "B"]);
    await app.db.transaction((tx) => undoChanges(tx, changes, 1_800_000_000_000));
    expect((await app.runner.execute(listAgenda, range)).map((item) => item.id)).toEqual([existing.id]);

    await expect(
      app.runner.execute(planWeek, {
        items: [
          { ...slot, date: today },
          { ...slot, date: shiftDateKey(today, 7) },
        ],
      }),
    ).rejects.toThrow();
    await expect(
      app.runner.execute(planWeek, {
        items: [
          { ...slot, date: today },
          { ...slot, endTime: "08:00", date: today },
        ],
      }),
    ).rejects.toThrow();
    expect(await app.runner.execute(listAgenda, {})).toHaveLength(1);
  });

  test("applies and replaces the weekly template", async () => {
    await app.runner.execute(createTemplate, { ...slot, weekday: weekdayOf(today) });
    expect((await app.runner.execute(applyTemplate, {})).items).toHaveLength(1);
    expect((await app.runner.execute(applyTemplate, {})).items).toHaveLength(0);
    await app.runner.execute(replaceTemplates, { items: [{ ...slot, title: "New", weekday: 1 }] });
    expect((await app.runner.execute(listTemplates, {})).map((item) => item.title)).toEqual(["New"]);
  });

  test("tracks learning and mission plans", async () => {
    const subject = await app.runner.execute(createLearningPlan, {
      name: "Rust",
      modules: [{ title: "Basics" }, { title: "Ownership" }],
    });
    await app.runner.execute(addModules, { subjectId: subject.id, modules: [{ title: "Traits" }] });
    await app.runner.execute(updateModule, { id: subject.modules[0]?.id as string, completed: true });
    const [listed] = await app.runner.execute(listSubjects, {});
    expect(listed?.modules.map((module) => module.title)).toEqual(["Basics", "Ownership", "Traits"]);
    expect(listed?.completed).toBe(1);

    const mission = await app.runner.execute(createMissionPlan, {
      title: "Run a marathon",
      deadline: shiftDateKey(today, 30),
      steps: [{ title: "5k" }],
    });
    await app.runner.execute(addMissionSteps, { missionId: mission.id, steps: [{ title: "10k" }] });
    await app.runner.execute(updateMissionStep, { id: mission.steps[0]?.id as string, completed: true });
    const [goal] = await app.runner.execute(listMissions, {});
    expect(goal).toMatchObject({ completed: 1, daysLeft: 30 });
    expect(goal?.steps).toHaveLength(2);
    expect(await xp()).toBe(125);

    await app.runner.execute(deleteSubject, { id: subject.id });
    expect(await app.runner.execute(listSubjects, {})).toEqual([]);
  });

  test("stores and searches notes", async () => {
    const subject = await app.runner.execute(createLearningPlan, { name: "Go" });
    const note = await app.runner.execute(createNote, {
      title: "Channels",
      content: "Send values",
      tags: ["go", "go"],
      subjectId: subject.id,
    });
    await app.runner.execute(updateNote, { id: note.id, append: "Close them", pinned: true });
    expect(await app.runner.execute(getNote, { id: note.id })).toMatchObject({
      content: "Send values\n\nClose them",
      tags: ["go"],
      pinned: true,
    });
    expect(await app.runner.execute(listNotes, { search: "#go" })).toHaveLength(1);
    expect((await app.runner.execute(listNotes, { subjectId: subject.id }))[0]?.words).toBe(4);
    expect((await app.runner.execute(searchAll, { query: "chan" })).notes).toHaveLength(1);
    await expect(app.runner.execute(createNote, { title: "x", subjectId: "missing" })).rejects.toThrow();
  });

  test("links focus sessions and restores growth data from a backup", async () => {
    const subject = await app.runner.execute(createLearningPlan, { name: "Go" });
    const session = await app.runner.execute(logFocusSession, {
      title: "Go",
      minutes: 25,
      subjectId: subject.id,
    });
    expect(session.xp).toBe(100);
    expect(
      await app.runner.execute(listFocusSessions, { from: today, to: today, subjectId: subject.id }),
    ).toMatchObject({ totalMinutes: 25 });
    await app.runner.execute(createNote, { title: "N", subjectId: subject.id });
    await app.runner.execute(createMissionPlan, { title: "M", steps: [{ title: "S" }] });

    const backup = await app.runner.execute(exportBackup, {});
    const other = await createTestApp();
    await other.runner.execute(restoreBackup, { backup });
    expect((await other.runner.execute(exportBackup, {})).data).toEqual(backup.data);

    await app.runner.execute(deleteFocusSession, { id: session.id });
    expect(await xp()).toBe(30);
  });

  test("refuses to undo a subject that notes now use", async () => {
    const { result, changes } = await executeUndoable(app.runner, createLearningPlan, { name: "Go" });
    await app.runner.execute(createNote, { title: "N", subjectId: (result as { id: string }).id });
    await expect(app.db.transaction((tx) => undoChanges(tx, changes, 1_800_000_000_000))).rejects.toThrow();
  });

  test("imports prototype growth data", async () => {
    const fresh = await createTestApp();
    await fresh.runner.execute(importPrototype, {
      profile: { ...profile, currency: "IDR" },
      backup: {
        exportedAt: "2026-03-01T00:00:00Z",
        wallets: [],
        transactions: [],
        subjects: [
          {
            name: "Swift",
            subjectDescription: "iOS",
            modules: [
              { title: "Two", notes: "", isCompleted: false, order: 1 },
              { title: "One", notes: "", isCompleted: true, order: 0 },
            ],
          },
        ],
        missions: [
          {
            title: "Job",
            missionDescription: "",
            category: "Karir",
            deadline: "2027-01-01T00:00:00Z",
            tasks: [{ title: "CV", taskDescription: "", isCompleted: false, order: 0 }],
          },
        ],
        dailyActivities: [
          {
            date: "2026-03-02T00:00:00Z",
            startTime: "2026-03-02T07:30:00Z",
            endTime: "2026-03-02T08:30:00Z",
            title: "Study",
            category: "Belajar",
            notes: "",
            emoji: "📚",
            isCompleted: true,
          },
        ],
        notes: [{ title: "Idea", content: "Body", tagsString: "a, b", linkedSubjectName: "Swift" }],
        focusActivities: [{ name: "Focus", duration: 25, timestamp: "2026-03-02T09:00:00Z" }],
        growthProfile: { currentXP: 600, currentStreak: 3, lastFocusDate: today },
      },
    });
    const [subject] = await fresh.runner.execute(listSubjects, {});
    expect(subject?.modules.map((module) => module.title)).toEqual(["One", "Two"]);
    expect((await fresh.runner.execute(listMissions, {}))[0]?.category).toBe("career");
    expect((await fresh.runner.execute(listAgenda, { from: "2026-03-02" }))[0]).toMatchObject({
      startTime: "07:30",
      endTime: "08:30",
      category: "study",
      completed: true,
    });
    expect((await fresh.runner.execute(listNotes, {}))[0]).toMatchObject({
      subjectId: subject?.id,
      tags: ["a", "b"],
    });
    expect((await fresh.runner.execute(listFocusSessions, {})).totalMinutes).toBe(25);
    expect(await fresh.runner.execute(getGrowthProgress, {})).toMatchObject({ xp: 600, level: 2, streak: 3 });
    expect(await fresh.runner.execute(migrateLegacyGrowth, {})).toEqual({ imported: 0 });
    const backup = await fresh.runner.execute(exportBackup, {});
    await fresh.runner.execute(restoreBackup, { backup });
  });

  test("migrates growth data kept by older versions", async () => {
    await app.db.orm.insert(legacyImports).values({
      id: "legacy",
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null,
      source: "sapdevnexus",
      section: "notes",
      accountId: null,
      payload: JSON.stringify({ title: "", content: "x" }),
    });
    expect(await app.runner.execute(migrateLegacyGrowth, {})).toEqual({ imported: 1 });
    expect((await app.runner.execute(listNotes, {}))[0]?.title).toBe("Untitled");
  });

  test("gives new modules default assistant access", async () => {
    await app.runner.execute(setAssistantSettings, { permissions: { finance: "read", notes: "none" } });
    expect((await app.runner.execute(getAssistantSettings, {})).permissions).toMatchObject({
      finance: "read",
      notes: "none",
      learning: "write",
    });
  });

  test("every shared action has a tool schema", () => {
    for (const action of actions) {
      if (!action.localOnly) expect(actionSchema(action).type).toBe("object");
    }
  });
});

describe("growth helpers", () => {
  test("handles calendar dates", () => {
    expect(weekdayOf("2026-12-28")).toBe(1);
    expect(weekdayOf("2027-01-03")).toBe(7);
    expect(weekStart("2027-01-03")).toBe("2026-12-28");
    expect(shiftDateKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
  });

  test("derives level and streak", () => {
    const events = [
      { points: 500, date: "2026-12-27" },
      { points: 100, date: "2026-12-28" },
    ];
    expect(computeProgress(events, "2026-12-29")).toMatchObject({ level: 2, levelXp: 100, streak: 2 });
    expect(computeProgress(events, "2026-12-30").streak).toBe(0);
    expect(rankFor(1)).toBe("novice");
    expect(rankFor(7)).toBe("vanguard");
    expect(rankFor(12)).toBe("grandmaster");
    expect(parseTags("#a, b,, a")).toEqual(["a", "b"]);
  });

  const generator = (reply: unknown) => {
    const client: AiClient = {
      listModels: async () => [],
      complete: async () => ({
        text: `\`\`\`json\n${JSON.stringify(reply)}\n\`\`\``,
        toolCalls: [],
        raw: [],
      }),
    };
    return { client, model: "m", profile: { language: "en" as const, assistantName: "Sap" } };
  };

  test("parses generated plans", async () => {
    expect(extractJson('Sure: {"a":1}')).toEqual({ a: 1 });
    expect(() => extractJson("nope")).toThrow();
    const plan = await generateLearningPlan(
      generator({ name: "Go", modules: ["One", { title: "Two" }] }),
      "Go",
    );
    expect(plan.modules.map((module) => module.title)).toEqual(["One", "Two"]);
    const mission = await generateMissionPlan(
      generator({ title: "M", category: "unknown", months: "6", steps: ["S"] }),
      "M",
      today,
    );
    expect(mission).toMatchObject({ category: "personal", months: 6 });
    const schedule = await generateSchedule(
      generator({ items: [{ title: "Run", startTime: "7:00", endTime: "06:00", category: "health" }] }),
      "x",
      "",
    );
    expect(schedule.items[0]).toMatchObject({ startTime: "07:00", endTime: "08:00", category: "health" });
    const week = await generateWeeklyTemplate(
      generator({ items: [{ weekday: 2, title: "Run", startTime: "07:00", endTime: "08:00" }] }),
      "x",
    );
    expect(week[0]).toMatchObject({ weekday: 2, title: "Run", category: "personal" });
  });
});
