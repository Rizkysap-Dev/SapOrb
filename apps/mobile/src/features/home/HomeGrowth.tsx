import {
  briefingContext,
  generateBriefing,
  getAssistantSettings,
  getDeviceSetting,
  getGrowthProgress,
  getNoteStats,
  listAgenda,
  listSubjects,
  setDeviceSetting,
  XP_REWARDS,
} from "@saporb/core";
import { router, useFocusEffect } from "expo-router";
import { CirclePlus, Flame, Sparkles, Timer } from "lucide-react-native";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { getActions } from "../../data/database";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Label, tap } from "../../ui/components";
import { ProgressBar } from "../../ui/controls";
import { AgendaCard, growthStyles, openFocus } from "../growth/components";
import { type GrowthTab, progressOf } from "../growth/helpers";
import { useGenerator, useToday } from "../growth/hooks";
import { formatCountdown, readTimer, remainingAt, type TimerState } from "../growth/timer";

const openGrowth = (tab: GrowthTab) =>
  router.navigate({ pathname: "/growth", params: { tab, at: String(Date.now()) } });

export function LevelPill() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const progress = useQuery(getGrowthProgress, {});
  if (!progress) return null;
  return (
    <View style={[styles.level, { backgroundColor: colors.accentLimeDark }]}>
      <Label tone="accent" size={10} weight="700">
        {t("growth.level", { level: progress.level })} •
      </Label>
      <Flame size={10} color={colors.accentLimeInk} />
      <Label tone="accent" size={10} weight="700">
        {t("growth.streakShort", { count: progress.streak })}
      </Label>
    </View>
  );
}

export function ActiveTimer() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [now, setNow] = useState(Date.now());
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getActions()
        .then((actions) => actions.execute(getDeviceSetting, { key: "focus_timer" }))
        .then((value) => active && setTimer(readTimer(value)))
        .catch(console.error);
      const interval = setInterval(() => setNow(Date.now()), 1000);
      return () => {
        active = false;
        clearInterval(interval);
      };
    }, []),
  );
  if (!timer) return null;
  const left = remainingAt(timer, now);
  return (
    <Pressable accessibilityRole="button" onPress={() => openFocus()}>
      <Card style={[growthStyles.row, { padding: 14, borderRadius: 18, borderColor: colors.accentLime }]}>
        <Timer size={18} color={colors.accentLimeInk} />
        <Label size={13} weight="600" style={{ flex: 1 }} numberOfLines={1}>
          {timer.target.title || t(`focus.modes.${timer.mode}`)}
        </Label>
        <Label tone="accent" size={13} weight="700">
          {left <= 0 ? t("focus.finished") : formatCountdown(left)}
        </Label>
      </Card>
    </Pressable>
  );
}

export function BriefingCard() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run, ai, privacy } = useApp();
  const profile = useProfile();
  const today = useToday();
  const generator = useGenerator();
  const stored = useQuery(getDeviceSetting, { key: "daily_briefing" });
  let briefing: string | null = null;
  try {
    const parsed = stored ? JSON.parse(stored) : null;
    if (parsed?.date === today && typeof parsed.text === "string") briefing = parsed.text;
  } catch {
    briefing = null;
  }

  const refresh = async () => {
    const text = await generator.generate(async (client) => {
      const runner = await getActions();
      const settings = await runner.execute(getAssistantSettings, {});
      return generateBriefing(client, await briefingContext(runner, profile, settings, Date.now()));
    });
    if (text)
      await run(setDeviceSetting, { key: "daily_briefing", value: JSON.stringify({ date: today, text }) });
  };

  return (
    <View style={[styles.briefing, { backgroundColor: colors.accentLime }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={[styles.spark, { backgroundColor: colors.textOnAccent }]}>
          <Sparkles size={12} color={colors.accentLime} />
        </View>
        <Text style={{ color: colors.textOnAccent, fontSize: 12, fontWeight: "700", flex: 1 }}>
          {t("home.briefing", { name: profile.assistantName })}
        </Text>
        {generator.busy && <ActivityIndicator size="small" color={colors.textOnAccent} />}
      </View>
      <Text style={{ color: colors.textOnAccent, fontSize: 13, fontWeight: "600", lineHeight: 19 }}>
        {generator.error ??
          (briefing && privacy ? t("home.briefingHidden") : briefing) ??
          (ai?.model ? t("home.briefingIdle") : t("home.briefingOffline"))}
      </Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap();
            if (ai?.model) router.navigate("/assistant");
            else router.push("/ai-settings");
          }}
          style={[styles.briefingButton, { backgroundColor: colors.textOnAccent }]}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>
            {ai?.model ? t("home.openAssistant") : t("assistant.connect")}
          </Text>
        </Pressable>
        {ai?.model && (
          <Pressable
            accessibilityRole="button"
            disabled={generator.busy}
            onPress={() => {
              tap();
              void refresh();
            }}
            style={[styles.briefingButton, { borderWidth: 1.5, borderColor: "rgba(11,12,14,0.28)" }]}
          >
            <Text style={{ color: colors.textOnAccent, fontSize: 12, fontWeight: "600" }}>
              {briefing ? t("home.refreshBriefing") : t("home.getBriefing")}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function TodayAgenda() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const today = useToday();
  const agenda = useQuery(listAgenda, { from: today, to: today });
  if (!agenda) return null;
  if (agenda.length === 0) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: "/agenda-item", params: { date: today } })}
      >
        <Card style={[growthStyles.row, { padding: 14, borderRadius: 18 }]}>
          <View style={[styles.ring, { borderColor: colors.accentLime }]} />
          <View style={{ flex: 1, gap: 2 }}>
            <Label size={13} weight="600">
              {t("home.noAgenda")}
            </Label>
            <Label tone="secondary" size={11} numberOfLines={1}>
              {t("home.noAgendaBody", { xp: XP_REWARDS.agenda_item })}
            </Label>
          </View>
          <CirclePlus size={22} color={colors.accentLimeInk} />
        </Card>
      </Pressable>
    );
  }
  const ordered = [...agenda.filter((item) => !item.completed), ...agenda.filter((item) => item.completed)];
  return (
    <View style={{ gap: 8 }}>
      <View style={growthStyles.between}>
        <Label size={15} weight="700">
          {t("home.today")}
        </Label>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => openGrowth("daily")}>
          <Label tone="accent" size={12} weight="600">
            {t("home.seeAll")}
          </Label>
        </Pressable>
      </View>
      {ordered.slice(0, 2).map((item) => (
        <AgendaCard key={item.id} item={item} />
      ))}
    </View>
  );
}

export function GrowthBento() {
  const { modules } = useProfile();
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {modules.includes("learning") && <LearningTile />}
      {modules.includes("notes") && <NotesTile />}
    </View>
  );
}

function LearningTile() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const subjects = useQuery(listSubjects, {});
  const subject = subjects?.find((item) => item.completed < item.modules.length) ?? subjects?.[0];
  const progress = subject ? progressOf(subject.completed, subject.modules.length) : 0;
  return (
    <Pressable accessibilityRole="button" style={{ flex: 1 }} onPress={() => openGrowth("learn")}>
      <Card style={styles.tile}>
        <Label size={10} weight="700" style={{ color: colors.accentIndigo }} numberOfLines={1}>
          {t("home.curriculum", { percent: Math.round(progress * 100) })}
        </Label>
        <Label size={13} weight="600" numberOfLines={1}>
          {subject?.name ?? t("home.startCurriculum")}
        </Label>
        <ProgressBar value={progress} color={colors.accentIndigo} height={5} />
      </Card>
    </Pressable>
  );
}

function NotesTile() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const stats = useQuery(getNoteStats, {});
  return (
    <Pressable accessibilityRole="button" style={{ flex: 1 }} onPress={() => openGrowth("notes")}>
      <Card style={styles.tile}>
        <Label size={10} weight="700" style={{ color: colors.accentMint }} numberOfLines={1}>
          {t("home.secondBrain")}
        </Label>
        <Label size={13} weight="600" numberOfLines={1}>
          {stats?.count ? t("home.noteCount", { count: stats.count }) : t("home.startNotes")}
        </Label>
        {stats?.count ? (
          <Label tone="secondary" size={10}>
            {t("notes.words", { count: stats.words })}
          </Label>
        ) : null}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  level: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  briefing: { padding: 16, borderRadius: 22, gap: 10 },
  spark: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  briefingButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  tile: { flex: 1, minHeight: 84, padding: 12, gap: 6, borderRadius: 18, justifyContent: "center" },
});
