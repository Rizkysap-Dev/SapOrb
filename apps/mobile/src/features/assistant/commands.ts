export const COMMANDS = [
  { id: "audit", slug: "/audit", module: "finance" },
  { id: "budget", slug: "/budget", module: "finance" },
  { id: "week", slug: "/week", module: "finance" },
  { id: "save", slug: "/save", module: "finance" },
  { id: "today", slug: "/today", module: "planning" },
  { id: "learn", slug: "/learn", module: "learning" },
  { id: "goals", slug: "/goals", module: "goals" },
  { id: "notes", slug: "/notes", module: "notes" },
] as const;

export type Command = (typeof COMMANDS)[number];

/** Picks up to four starter commands, one per module first. */
export function starterCommands(commands: readonly Command[]): Command[] {
  const first = commands.filter(
    (command, index) => commands.findIndex((c) => c.module === command.module) === index,
  );
  return [...first, ...commands.filter((command) => !first.includes(command))].slice(0, 4);
}

export function matchCommands(input: string, commands: readonly Command[]): Command[] {
  if (!input.startsWith("/") || input.includes(" ")) return [];
  const query = input.toLowerCase();
  return commands.filter((command) => command.slug.startsWith(query));
}

export function chatTitle(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
}

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "bullet"; marker: string; text: string }
  | { kind: "code"; text: string }
  | { kind: "paragraph"; text: string };

/** Splits the simple Markdown that models produce into blocks. */
export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let code: string[] | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };
  for (const line of source.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      if (code) {
        blocks.push({ kind: "code", text: code.join("\n") });
        code = null;
      } else {
        flush();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", text: heading[1] ?? "" });
    } else if (bullet) {
      flush();
      const marker = bullet[1] ?? "-";
      blocks.push({ kind: "bullet", marker: /\d/.test(marker) ? marker : "•", text: bullet[2] ?? "" });
    } else if (!line.trim()) {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  if (code) blocks.push({ kind: "code", text: code.join("\n") });
  flush();
  return blocks;
}

export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

export function parseInline(source: string): Span[] {
  const spans: Span[] = [];
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`|\*([^*\s][^*]*?)\*/g;
  let index = 0;
  for (const match of source.matchAll(pattern)) {
    if (match.index > index) spans.push({ text: source.slice(index, match.index) });
    if (match[1] !== undefined) spans.push({ text: match[1], bold: true });
    else if (match[2] !== undefined) spans.push({ text: match[2], code: true });
    else spans.push({ text: match[3] ?? "", italic: true });
    index = match.index + match[0].length;
  }
  if (index < source.length) spans.push({ text: source.slice(index) });
  return spans;
}
