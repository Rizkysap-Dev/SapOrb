import {
  ActionError,
  deleteFocusSession,
  focusXp,
  getDeviceSetting,
  listAgenda,
  listFocusSessions,
  listMissions,
  listSubjects,
  logFocusSession,
  setDeviceSetting,
} from "@saporb/core";
import * as Haptics from "expo-haptics";
import { Minus, Plus, RotateCcw, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { getActions, runtime } from "../../data/database";
import { cancelFocusAlert, scheduleFocusAlert } from "../../data/notifications";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Field, Label, Section, tap } from "../../ui/components";
import { FormScreen, IconButton, PickerSheet, Segmented } from "../../ui/controls";
import { growthStyles, PillButton, StatCard } from "./components";
import { useConfirmDelete, useDuration, useQuickAction, useToday } from "./hooks";
import {
  clampMinutes,
  DEFAULT_DURATIONS,
  elapsedMinutes,
  FOCUS_MODES,
  FOCUS_PRESETS,
  type FocusDurations,
  type FocusMode,
  type FocusTarget,
  formatCountdown,
  hasStarted,
  NO_TARGET,
  newTimer,
  pauseTimer,
  readDurations,
  readTimer,
  remainingAt,
  startTimer,
  type TimerState,
} from "./timer";

const SIZE = 240;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Stores timer state without reloading every screen. */
async function store(key: "focus_timer" | "focus_durations", value: unknown) {
  const actions = await getActions();
  await actions.execute(setDeviceSetting, { key, value: value === null ? "" : JSON.stringify(value) });
}

export function FocusScreen({ initial, minutes }: { initial: FocusTarget; minutes?: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const profile = useProfile();
  const { withoutLocking } = useLock();
  const today = useToday();
  const duration = useDuration();
  const quick = useQuickAction();
  const confirmDelete = useConfirmDelete();
  const [durations, setDurations] = useState<FocusDurations>(DEFAULT_DURATIONS);
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [picking, setPicking] = useState(false);
  const [result, setResult] = useState<{ mode: FocusMode; minutes: number; xp: number } | null>(null);
  const finishing = useRef(false);
  const sessions = useQuery(listFocusSessions, { from: today, to: today, limit: 100 });

  const update = useCallback((next: TimerState) => {
    setTimer(next);
    setNow(Date.now());
    store("focus_timer", hasStarted(next) ? next : null).catch(console.error);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the timer is restored once.
  useEffect(() => {
    (async () => {
      const actions = await getActions();
      const saved = readDurations(await actions.execute(getDeviceSetting, { key: "focus_durations" }));
      const active = readTimer(await actions.execute(getDeviceSetting, { key: "focus_timer" }));
      setDurations(saved);
      setTimer(active ?? newTimer(runtime.newId(), "focus", minutes ?? saved.focus, initial));
    })().catch(console.error);
  }, []);

  const reset = useCallback(
    (mode: FocusMode, target: FocusTarget) =>
      update(newTimer(runtime.newId(), mode, durations[mode], target)),
    [durations, update],
  );

  const finish = useCallback(
    async (state: TimerState) => {
      if (finishing.current) return;
      finishing.current = true;
      const at = Date.now();
      const spent = elapsedMinutes(state, at);
      void cancelFocusAlert();
      try {
        if (state.mode === "focus" && spent >= 1) {
          const { title, ...links } = state.target;
          const input = {
            title: title.trim().slice(0, 120) || t("focus.general"),
            minutes: spent,
            endedAt: Math.min(at, state.endsAt ?? at),
          };
          const actions = await getActions();
          const options = { requestId: `focus-${state.id}` };
          try {
            await actions.execute(logFocusSession, { ...input, ...links }, options);
          } catch (cause) {
            // The linked item may have been deleted while the timer ran.
            if (!(cause instanceof ActionError && cause.code === "not_found")) throw cause;
            await actions.execute(logFocusSession, input, options);
          }
          await run(setDeviceSetting, { key: "focus_timer", value: "" });
          setResult({ mode: "focus", minutes: spent, xp: focusXp(spent) });
        } else if (state.mode !== "focus") {
          setResult({ mode: state.mode, minutes: spent, xp: 0 });
        }
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        reset(state.mode, state.target);
      } catch {
        update(pauseTimer(state, at));
        Alert.alert(t("common.error"));
      } finally {
        finishing.current = false;
      }
    },
    [reset, run, t, update],
  );

  const running = timer?.endsAt != null;
  useEffect(() => {
    if (!timer || timer.endsAt === null) return;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (remainingAt(timer, current) <= 0) void finish(timer);
    };
    tick();
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [timer, finish]);

  if (!timer) return <FormScreen title={t("focus.title")}>{null}</FormScreen>;

  const left = remainingAt(timer, now);
  const total = timer.minutes * 60_000;
  const started = hasStarted(timer);
  const accent = timer.mode === "focus" ? colors.accentLime : colors.accentMint;
  const ink = timer.mode === "focus" ? colors.accentLimeInk : colors.accentMint;

  const setLength = (value: number) => {
    const length = clampMinutes(value);
    const next = { ...durations, [timer.mode]: length };
    setDurations(next);
    store("focus_durations", next).catch(console.error);
    update(newTimer(runtime.newId(), timer.mode, length, timer.target));
  };

  const toggle = () => {
    setResult(null);
    if (running) {
      void cancelFocusAlert();
      update(pauseTimer(timer, Date.now()));
      return;
    }
    const next = startTimer(timer, Date.now());
    update(next);
    const focus = timer.mode === "focus";
    void withoutLocking(() =>
      scheduleFocusAlert(timer.remaining / 1000, {
        title: focus ? t("focus.doneTitle") : t("focus.breakDoneTitle"),
        body: focus ? t("focus.doneBody", { duration: duration(timer.minutes) }) : t("focus.breakDoneBody"),
        channel: t("focus.title"),
      }),
    );
  };

  const setTarget = (target: FocusTarget) => update({ ...timer, target });

  return (
    <FormScreen title={t("focus.title")}>
      <View style={growthStyles.row}>
        <StatCard
          value={sessions?.sessions.length ?? 0}
          label={t("focus.sessionsToday")}
          color={colors.accentLimeInk}
        />
        <StatCard
          value={duration(sessions?.totalMinutes ?? 0)}
          label={t("focus.timeToday")}
          color={colors.accentMint}
        />
      </View>
      <Segmented
        value={timer.mode}
        onChange={(mode) => {
          if (mode === timer.mode) return;
          const change = () => {
            void cancelFocusAlert();
            setResult(null);
            reset(mode, timer.target);
          };
          if (!started) return change();
          Alert.alert(t("focus.discardTitle"), t("focus.discardBody"), [
            { text: t("common.cancel"), style: "cancel" },
            { text: t("focus.discard"), style: "destructive", onPress: change },
          ]);
        }}
        options={FOCUS_MODES.map((value) => ({ value, label: t(`focus.modes.${value}`) }))}
      />

      {timer.mode === "focus" && (
        <Section title={t("focus.target")}>
          <Field
            value={timer.target.title}
            onChangeText={(title) => setTarget({ ...NO_TARGET, title })}
            placeholder={t("focus.general")}
            accessibilityLabel={t("focus.target")}
            maxLength={120}
          />
          <PillButton title={t("focus.pick")} onPress={() => setPicking(true)} />
        </Section>
      )}

      <View
        style={{
          alignSelf: "center",
          alignItems: "center",
          justifyContent: "center",
          width: SIZE,
          height: SIZE,
        }}
      >
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke={colors.bgPill}
            strokeWidth={STROKE}
            fill="none"
          />
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke={accent}
            strokeWidth={STROKE}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - left / total)}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        </Svg>
        <View style={{ alignItems: "center", gap: 8 }}>
          <Label size={11} weight="700" style={{ color: ink, letterSpacing: 1.2 }}>
            {t(`focus.modes.${timer.mode}`).toUpperCase()}
          </Label>
          <Text
            accessibilityRole="timer"
            style={{
              color: colors.textPrimary,
              fontSize: 40,
              fontWeight: "700",
              fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
            }}
          >
            {formatCountdown(left)}
          </Text>
          {timer.mode === "focus" ? (
            <View style={[styles.xp, { backgroundColor: colors.accentLime }]}>
              <Text style={{ color: colors.textOnAccent, fontSize: 11, fontWeight: "700" }}>
                +{focusXp(timer.minutes)} XP
              </Text>
            </View>
          ) : (
            <Label tone="secondary" size={11}>
              {t("focus.relax")}
            </Label>
          )}
        </View>
      </View>

      {!started && (
        <>
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>
            <IconButton
              icon={Minus}
              label={t("focus.shorter")}
              onPress={() => setLength(timer.minutes - 1)}
            />
            <IconButton icon={Plus} label={t("focus.longer")} onPress={() => setLength(timer.minutes + 1)} />
          </View>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {FOCUS_PRESETS[timer.mode].map((value) => {
              const selected = value === timer.minutes;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    tap();
                    setLength(value);
                  }}
                  style={[
                    styles.preset,
                    {
                      backgroundColor: selected ? colors.pillActiveBg : colors.bgCard,
                      borderColor: selected ? colors.pillActiveBg : colors.borderSubtle,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: selected ? colors.pillActiveText : colors.textSecondary,
                    }}
                  >
                    {duration(value)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {result && (
        <Card style={{ borderColor: `${colors.accentLime}59` }}>
          <Label weight="700">
            {result.mode === "focus" ? t("focus.doneTitle") : t("focus.breakDoneTitle")}
          </Label>
          <Label tone="secondary" size={12}>
            {result.mode === "focus"
              ? t("focus.result", { duration: duration(result.minutes), xp: result.xp })
              : t("focus.breakDoneBody")}
          </Label>
          <PillButton
            variant="soft"
            title={result.mode === "focus" ? t("focus.takeBreak") : t("focus.focusAgain")}
            onPress={() => {
              setResult(null);
              reset(result.mode === "focus" ? "shortBreak" : "focus", timer.target);
            }}
          />
        </Card>
      )}

      <View style={growthStyles.row}>
        <View style={{ flex: 1 }}>
          <Button
            title={running ? t("focus.pause") : started ? t("focus.resume") : t("focus.start")}
            onPress={toggle}
          />
        </View>
        {started && (
          <>
            <Button
              variant="secondary"
              title={t("focus.finish")}
              onPress={() => {
                if (timer.mode === "focus" && elapsedMinutes(timer, Date.now()) < 1) {
                  Alert.alert(t("focus.tooShort"));
                  return;
                }
                void finish(timer);
              }}
            />
            <IconButton
              icon={RotateCcw}
              size={50}
              label={t("focus.discard")}
              onPress={() => {
                void cancelFocusAlert();
                reset(timer.mode, timer.target);
              }}
            />
          </>
        )}
      </View>

      {sessions && sessions.sessions.length > 0 && (
        <Section title={t("focus.history")}>
          {sessions.sessions.map((session) => (
            <Card key={session.id} style={[growthStyles.row, { padding: 12, borderRadius: 16 }]}>
              <Label size={12} weight="600" numberOfLines={1} style={{ flex: 1 }}>
                {session.title}
              </Label>
              <Label tone="secondary" size={11}>
                {duration(session.minutes)}
              </Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.delete")}
                hitSlop={10}
                onPress={() =>
                  confirmDelete(session.title, () => quick(() => run(deleteFocusSession, { id: session.id })))
                }
              >
                <Trash2 size={14} color={colors.textMuted} />
              </Pressable>
            </Card>
          ))}
        </Section>
      )}

      {picking && (
        <TargetPicker modules={profile.modules} onSelect={setTarget} onClose={() => setPicking(false)} />
      )}
    </FormScreen>
  );
}

function TargetPicker({
  modules,
  onSelect,
  onClose,
}: {
  modules: readonly string[];
  onSelect: (target: FocusTarget) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const today = useToday();
  const agenda = useQuery(listAgenda, { from: today, to: today });
  const subjects = useQuery(listSubjects, {});
  const missions = useQuery(listMissions, {});
  const options: { value: string; label: string; detail?: string; target: FocusTarget }[] = [
    { value: "none", label: t("focus.general"), target: NO_TARGET },
    ...(agenda ?? [])
      .filter((item) => !item.completed)
      .map((item) => ({
        value: `a${item.id}`,
        label: item.title,
        detail: t("growth.tabs.daily"),
        target: { ...NO_TARGET, title: item.title, agendaItemId: item.id },
      })),
    ...(modules.includes("learning") ? (subjects ?? []) : []).map((subject) => ({
      value: `s${subject.id}`,
      label: subject.name,
      detail: t("growth.tabs.learn"),
      target: { ...NO_TARGET, title: subject.name, subjectId: subject.id },
    })),
    ...(modules.includes("goals") ? (missions ?? []) : []).map((mission) => ({
      value: `m${mission.id}`,
      label: mission.title,
      detail: t("growth.tabs.missions"),
      target: { ...NO_TARGET, title: mission.title, missionId: mission.id },
    })),
  ];
  return (
    <PickerSheet
      visible
      title={t("focus.target")}
      value={null}
      options={options}
      onSelect={(value) => {
        const option = options.find((item) => item.value === value);
        if (option) onSelect(option.target);
      }}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({
  xp: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  preset: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
});
