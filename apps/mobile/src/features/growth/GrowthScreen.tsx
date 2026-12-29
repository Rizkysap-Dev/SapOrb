import { getGrowthProgress, XP_PER_LEVEL } from "@saporb/core";
import { router } from "expo-router";
import { CalendarDays, Flame, SquarePen, Timer, Zap } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { spacing } from "../../theme/tokens";
import { Card, Label, tap } from "../../ui/components";
import { EmptyState, IconButton, ProgressBar, SubTabs } from "../../ui/controls";
import { growthStyles, openFocus } from "./components";
import { DailyTab } from "./DailyTab";
import { type GrowthTab, growthTabs } from "./helpers";
import { NotesTab } from "./NotesTab";
import { PlansTab } from "./PlansTab";

export function GrowthScreen({ initialTab, request }: { initialTab?: GrowthTab; request?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const tabs = growthTabs(profile.modules);
  const [selected, setSelected] = useState<GrowthTab | undefined>(initialTab);
  const [seen, setSeen] = useState(request);
  if (request !== seen) {
    setSeen(request);
    if (initialTab) setSelected(initialTab);
  }
  const tab = selected && tabs.includes(selected) ? selected : tabs[0];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgApp, paddingTop: insets.top + 8 }}>
      <View style={styles.header}>
        <Label size={24} weight="700" style={{ flex: 1 }}>
          {t("growth.title")}
        </Label>
        {profile.modules.includes("planning") && (
          <IconButton icon={Timer} label={t("focus.title")} onPress={() => openFocus()} />
        )}
        {tab === "daily" && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              tap();
              router.push("/templates");
            }}
            style={[styles.action, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}
          >
            <CalendarDays size={13} color={colors.accentIndigo} />
            <Label size={11} weight="600">
              {t("growth.template")}
            </Label>
          </Pressable>
        )}
        {tab === "notes" && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              tap();
              router.push("/note");
            }}
            style={[
              styles.action,
              { backgroundColor: colors.accentIndigo, borderColor: colors.accentIndigo },
            ]}
          >
            <SquarePen size={13} color={colors.avatarInk} />
            <Text style={{ color: colors.avatarInk, fontSize: 11, fontWeight: "700" }}>{t("notes.new")}</Text>
          </Pressable>
        )}
      </View>
      {tab ? (
        <>
          {tabs.length > 1 && (
            <View style={{ paddingHorizontal: spacing.screen, paddingBottom: 12 }}>
              <SubTabs
                value={tab}
                onChange={setSelected}
                options={tabs.map((value) => ({ value, label: t(`growth.tabs.${value}`) }))}
              />
            </View>
          )}
          <ScrollView
            contentContainerStyle={{
              paddingHorizontal: spacing.screen,
              paddingBottom: insets.bottom + 110,
              gap: 14,
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <LevelCard />
            {tab === "daily" && <DailyTab />}
            {tab === "learn" && <PlansTab kind="learning" />}
            {tab === "missions" && <PlansTab kind="mission" />}
            {tab === "notes" && <NotesTab />}
          </ScrollView>
        </>
      ) : (
        <EmptyState icon={Zap} title={t("growth.noModules")} body={t("growth.noModulesBody")} />
      )}
    </View>
  );
}

function LevelCard() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const progress = useQuery(getGrowthProgress, {});
  if (!progress) return null;
  return (
    <Card style={growthStyles.card}>
      <View style={growthStyles.between}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label size={13} weight="700" numberOfLines={1}>
            {t("growth.level", { level: progress.level })} • {t(`growth.ranks.${progress.rank}`)}
          </Label>
          <Label tone="secondary" size={11}>
            {progress.levelXp} / {XP_PER_LEVEL} XP
          </Label>
        </View>
        <View style={[styles.streak, { backgroundColor: colors.accentLimeDark }]}>
          <Flame size={12} color={colors.accentLimeInk} />
          <Label tone="accent" size={11} weight="700">
            {t("growth.streak", { count: progress.streak })}
          </Label>
        </View>
      </View>
      <ProgressBar value={progress.levelXp / XP_PER_LEVEL} color={colors.accentLime} height={6} />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.screen,
    paddingBottom: 12,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  streak: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
});
