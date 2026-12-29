export type ColorScheme = "dark" | "light";

const dark = {
  bgApp: "#0B0C0E",
  bgCard: "#151619",
  bgCardElevated: "#1C1E22",
  bgPill: "#222428",
  borderSubtle: "#26282C",
  accentLime: "#C7F241",
  accentLimeInk: "#C7F241",
  accentLimeDark: "#1A2210",
  accentMint: "#4BC292",
  accentMintDark: "#1C3B2E",
  mintMuted: "#254F3E",
  accentIndigo: "#8FA8FF",
  accentCoral: "#E5735C",
  textPrimary: "#FFFFFF",
  textSecondary: "#8A8D93",
  textMuted: "#686B70",
  textOnAccent: "#0B0C0E",
  textOnMint: "#0B0C0E",
  pillActiveBg: "#FFFFFF",
  pillActiveText: "#0B0C0E",
  chartCardGlow: "#182D24",
  chartLineStroke: "#C7F241",
  avatarInk: "#0B0C0E",
};

export type Colors = typeof dark;

const light: Colors = {
  bgApp: "#F2F4F7",
  bgCard: "#FFFFFF",
  bgCardElevated: "#EFF1F5",
  bgPill: "#E5E8EE",
  borderSubtle: "#E2E5EC",
  accentLime: "#C7F241",
  accentLimeInk: "#4D7C0F",
  accentLimeDark: "#ECFCCB",
  accentMint: "#059669",
  accentMintDark: "#DCFCE7",
  mintMuted: "#7FC8AA",
  accentIndigo: "#4F46E5",
  accentCoral: "#DC2626",
  textPrimary: "#111315",
  textSecondary: "#5C616B",
  textMuted: "#9CA3AF",
  textOnAccent: "#0B0C0E",
  textOnMint: "#FFFFFF",
  pillActiveBg: "#111315",
  pillActiveText: "#FFFFFF",
  chartCardGlow: "#D1FAE5",
  chartLineStroke: "#65A30D",
  avatarInk: "#FFFFFF",
};

export const palettes: Record<ColorScheme, Colors> = { dark, light };

export const radius = { card: 20, pill: 999, tabBar: 32 } as const;
export const spacing = { screen: 20, card: 16 } as const;
