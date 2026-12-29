import type { ThemePreference } from "@saporb/contracts";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useColorScheme } from "react-native";
import { type ColorScheme, type Colors, palettes } from "./tokens";

interface Theme {
  scheme: ColorScheme;
  colors: Colors;
}

const ThemeContext = createContext<Theme>({ scheme: "dark", colors: palettes.dark });

export function ThemeProvider({
  preference,
  children,
}: {
  preference: ThemePreference;
  children: ReactNode;
}) {
  const system = useColorScheme();
  const scheme: ColorScheme = preference === "system" ? (system === "light" ? "light" : "dark") : preference;
  const value = useMemo(() => ({ scheme, colors: palettes[scheme] }), [scheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
