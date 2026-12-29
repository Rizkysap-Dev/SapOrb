import { describe, expect, test } from "bun:test";
import {
  DEFAULT_VOICE_SETTINGS,
  joinTranscript,
  plainText,
  readVoiceSettings,
  speechChunks,
  speechProblem,
  speechText,
  voiceCommand,
  wavePaths,
} from "./helpers";

describe("voice helpers", () => {
  test("reads saved settings", () => {
    expect(readVoiceSettings(null)).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(readVoiceSettings("nope")).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(readVoiceSettings('{"speak":false}')).toEqual({ handsFree: true, speak: false });
  });

  test("cleans replies for speech", () => {
    expect(speechText("# Done\n- **Coffee** saved ☕\n- [Note](https://x.y) added!")).toBe(
      "Done. Coffee saved. Note added!",
    );
    expect(plainText("## Hi\n**there**")).toBe("Hi\nthere");
  });

  test("splits long speech", () => {
    expect(speechChunks("One. Two. Three.", 10)).toEqual(["One. Two.", "Three."]);
    expect(speechChunks("")).toEqual([]);
  });

  test("recognizes short commands", () => {
    expect(voiceCommand("Confirm.")).toBe("confirm");
    expect(voiceCommand("Batal")).toBe("cancel");
    expect(voiceCommand("urungkan")).toBe("undo");
    expect(voiceCommand("yes and add coffee")).toBeNull();
  });

  test("handles recognition output", () => {
    expect(joinTranscript(" Hello ", " world")).toBe("Hello world");
    expect(joinTranscript("", "Hi")).toBe("Hi");
    expect(speechProblem("no-speech")).toBeNull();
    expect(speechProblem("not-allowed")).toBe("permission");
    expect(speechProblem("busy")).toBe("failed");
  });

  test("builds wave paths", () => {
    const { crest, fill } = wavePaths(300, 200, 1, 20, 4);
    expect(crest.startsWith("M")).toBe(true);
    expect(fill.endsWith("Z")).toBe(true);
  });
});
