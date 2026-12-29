import { describe, expect, test } from "bun:test";
import { COMMANDS, chatTitle, matchCommands, parseInline, parseMarkdown, starterCommands } from "./commands";

describe("assistant helpers", () => {
  test("matches slash commands", () => {
    expect(matchCommands("/", COMMANDS)).toHaveLength(COMMANDS.length);
    expect(matchCommands("/bu", COMMANDS).map((command) => command.id)).toEqual(["budget"]);
    expect(matchCommands("hello", COMMANDS)).toEqual([]);
  });

  test("shortens chat titles", () => {
    expect(chatTitle("  Hello\nthere ")).toBe("Hello there");
    expect(chatTitle("a".repeat(60))).toHaveLength(48);
  });

  test("parses simple Markdown", () => {
    expect(parseMarkdown("# Title\n\n- one\n1. two\ntext\n```\ncode\n```")).toEqual([
      { kind: "heading", text: "Title" },
      { kind: "bullet", marker: "•", text: "one" },
      { kind: "bullet", marker: "1.", text: "two" },
      { kind: "paragraph", text: "text" },
      { kind: "code", text: "code" },
    ]);
    expect(parseInline("a **b** `c`")).toEqual([
      { text: "a " },
      { text: "b", bold: true },
      { text: " " },
      { text: "c", code: true },
    ]);
  });
});

test("starter commands cover several modules", () => {
  expect(starterCommands(COMMANDS).map((command) => command.id)).toEqual([
    "audit",
    "today",
    "learn",
    "goals",
  ]);
});
