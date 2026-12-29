export type VoicePhase = "idle" | "listening" | "thinking" | "speaking";

export interface VoiceSettings {
  handsFree: boolean;
  speak: boolean;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = { handsFree: true, speak: true };

export function readVoiceSettings(value: string | null): VoiceSettings {
  try {
    const parsed = value ? JSON.parse(value) : {};
    return {
      handsFree: typeof parsed.handsFree === "boolean" ? parsed.handsFree : DEFAULT_VOICE_SETTINGS.handsFree,
      speak: typeof parsed.speak === "boolean" ? parsed.speak : DEFAULT_VOICE_SETTINGS.speak,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

/** Strips Markdown and emoji so a reply reads well aloud. */
export function speechText(source: string): string {
  return source
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]|\uFE0F|\u200D/gu, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/^(#{1,6}\s+|[-*•>]\s+|\d+[.)]\s+)/, "")
        .replace(/^\[[ xX]\]\s*/, ""),
    )
    .filter(Boolean)
    .map((line) => line.replace(/[*`~#]+/g, "").trim())
    .filter(Boolean)
    .map((line) => (/[.!?:;,]$/.test(line) ? line : `${line}.`))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Removes Markdown markers while keeping the reply's wording for display. */
export function plainText(source: string): string {
  return source
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*|__|`/g, "")
    .trim();
}

/** Splits long text at sentence boundaries for speech engines with a length limit. */
export function speechChunks(text: string, max = 3000): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const head = rest.slice(0, max);
    const cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
    const at = cut > 0 ? cut + 1 : head.lastIndexOf(" ") > 0 ? head.lastIndexOf(" ") : max;
    chunks.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export type VoiceCommand = "confirm" | "cancel" | "undo";

const COMMANDS: Record<VoiceCommand, string[]> = {
  confirm: [
    "yes",
    "confirm",
    "yes confirm",
    "go ahead",
    "do it",
    "ya",
    "iya",
    "konfirmasi",
    "ya konfirmasi",
    "lanjutkan",
  ],
  cancel: ["no", "cancel", "don't", "tidak", "batal", "batalkan", "jangan"],
  undo: ["undo", "undo that", "undo it", "urungkan", "urungkan itu", "batalkan tadi"],
};

/** Recognizes short spoken commands that control the last turn. */
export function voiceCommand(text: string): VoiceCommand | null {
  const value = text
    .toLowerCase()
    .replace(/[.,!?]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  for (const [command, phrases] of Object.entries(COMMANDS)) {
    if (phrases.includes(value)) return command as VoiceCommand;
  }
  return null;
}

/** Joins finalized and in-progress recognition segments. */
export function joinTranscript(done: string, current: string): string {
  return [done.trim(), current.trim()].filter(Boolean).join(" ");
}

export type SpeechProblem = "permission" | "unavailable" | "language" | "network" | "failed";

export function speechProblem(code: string): SpeechProblem | null {
  switch (code) {
    case "aborted":
    case "no-speech":
    case "speech-timeout":
      return null;
    case "not-allowed":
      return "permission";
    case "service-not-allowed":
      return "unavailable";
    case "language-not-supported":
      return "language";
    case "network":
      return "network";
    default:
      return "failed";
  }
}

export const WAVE = {
  idle: { amplitude: 18, speed: 0.9, colors: ["#8FA8FF", "#A855F7", "#EC4899", "#22D3EE"] },
  listening: { amplitude: 36, speed: 2.8, colors: ["#C7F241", "#22D3EE", "#8FA8FF", "#F472B6"] },
  thinking: { amplitude: 28, speed: 3.6, colors: ["#22D3EE", "#6366F1", "#D946EF", "#C7F241"] },
  speaking: { amplitude: 34, speed: 2.4, colors: ["#EC4899", "#A855F7", "#22D3EE", "#C7F241"] },
} as const satisfies Record<VoicePhase, { amplitude: number; speed: number; colors: readonly string[] }>;

export function waveY(x: number, width: number, height: number, time: number, amplitude: number): number {
  const n = x / width;
  const primary = Math.sin(n * Math.PI * 1.85 + time) * amplitude;
  const secondary = Math.cos(n * Math.PI * 3.1 - time * 0.72) * amplitude * 0.42;
  return height * 0.42 + primary + secondary;
}

export function wavePaths(width: number, height: number, time: number, amplitude: number, steps = 32) {
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = -16 + ((width + 32) * i) / steps;
    points.push(`${x.toFixed(1)} ${waveY(x, width, height, time, amplitude).toFixed(1)}`);
  }
  const crest = `M${points.join(" L")}`;
  return { crest, fill: `${crest} L${width + 16} ${height} L-16 ${height} Z` };
}
