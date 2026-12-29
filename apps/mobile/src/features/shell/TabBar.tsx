import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { House, type LucideIcon, Settings, Sparkles, Wallet, Zap } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useProfile } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { radius } from "../../theme/tokens";
import { tap } from "../../ui/components";

const ICONS: Record<string, { icon: LucideIcon; key: "home" | "finance" | "growth" | "settings" }> = {
  index: { icon: House, key: "home" },
  finance: { icon: Wallet, key: "finance" },
  growth: { icon: Zap, key: "growth" },
  settings: { icon: Settings, key: "settings" },
};

export function TabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const profile = useProfile();

  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: Math.max(insets.bottom, 8) }]}>
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          {
            backgroundColor: colors.bgCard,
            borderColor: colors.borderSubtle,
            boxShadow: `0 8px 20px rgba(0,0,0,${scheme === "dark" ? 0.53 : 0.1})`,
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const selected = state.index === index;
          if (route.name === "assistant") {
            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={t("tabs.assistant", { name: profile.assistantName })}
                accessibilityHint={t("voice.orbHint")}
                accessibilityActions={[{ name: "longpress", label: t("voice.title") }]}
                onAccessibilityAction={() => router.push("/voice")}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
                  navigateToTab(route.key);
                }}
                delayLongPress={450}
                onLongPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => undefined);
                  router.push("/voice");
                }}
                style={[
                  styles.orb,
                  {
                    backgroundColor: selected ? colors.accentLime : colors.pillActiveBg,
                    boxShadow: selected ? "0 3px 8px rgba(199,242,65,0.45)" : "0 3px 8px rgba(0,0,0,0.22)",
                  },
                ]}
              >
                <Sparkles
                  size={20}
                  strokeWidth={2.5}
                  color={selected ? colors.textOnAccent : colors.pillActiveText}
                />
              </Pressable>
            );
          }

          const item = ICONS[route.name];
          if (!item) return null;
          const Icon = item.icon;
          const title = t(`tabs.${item.key}`);
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={title}
              onPress={() => {
                tap();
                navigateToTab(route.key);
              }}
              style={[
                styles.tab,
                selected ? { backgroundColor: colors.accentLime, paddingHorizontal: 13 } : { flex: 1 },
              ]}
            >
              <Icon
                size={18}
                strokeWidth={selected ? 2.6 : 2}
                color={selected ? colors.textOnAccent : colors.textSecondary}
              />
              {selected && (
                <Text numberOfLines={1} style={[styles.label, { color: colors.textOnAccent }]}>
                  {title}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: "absolute", left: 16, right: 16 },
  bar: {
    height: 64,
    borderRadius: radius.tabBar,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  label: { fontSize: 11, fontWeight: "700" },
  orb: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
});
