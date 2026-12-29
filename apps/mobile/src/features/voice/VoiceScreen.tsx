import { getDeviceSetting, listChatMessages, listChats, listMemories, setDeviceSetting } from "@saporb/core";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { router, useFocusEffect } from "expo-router";
import {
  Brain,
  ChevronUp,
  Hand,
  Infinity as InfinityIcon,
  KeyRound,
  type LucideIcon,
  MessagesSquare,
  Mic,
  Pointer,
  Volume2,
  VolumeX,
  X,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getActions } from "../../data/database";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Label, tap } from "../../ui/components";
import { EmptyState, IconButton } from "../../ui/controls";
import { ActionCard } from "../assistant/MessageView";
import { type ChatReply, useChat } from "../assistant/useChat";
import { useFinanceData } from "../finance/hooks";
import {
  DEFAULT_VOICE_SETTINGS,
  plainText,
  readVoiceSettings,
  type VoicePhase,
  type VoiceSettings,
  voiceCommand,
} from "./helpers";
import { useSpeaker } from "./useSpeaker";
import { useSpeech } from "./useSpeech";
import { Wave } from "./Wave";

async function store(key: "voice_settings" | "voice_chat", value: string) {
  const actions = await getActions();
  await actions.execute(setDeviceSetting, { key, value });
}

export function VoiceScreen() {
  useKeepAwake();
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const app = useApp();
  const profile = useProfile();
  const { locked } = useLock();
  const chat = useChat({ voice: true });
  const speaker = useSpeaker();
  const data = useFinanceData();
  const memories = useQuery(listMemories, {});
  const [settings, setSettings] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [holding, setHolding] = useState(false);
  const [thread, setThread] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [working, setWorking] = useState(false);
  const [turn, setTurn] = useState<string | null>(null);
  const ready = Boolean(app.ai?.model);
  const background = scheme === "dark" ? "#060708" : "#F2F4F7";

  const mounted = useRef(true);
  const focused = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdRef = useRef(false);
  const busy = useRef(false);
  const turnRef = useRef<string | null>(null);

  const vocabulary = [
    profile.assistantName,
    ...data.accounts.filter((account) => !account.archived).map((account) => account.name),
  ];

  const speech = useSpeech({
    vocabulary,
    onResult: (text) => {
      void handle(text);
    },
    onEmpty: () => {
      holdRef.current = false;
      setHolding(false);
    },
  });
  const speechRef = useRef(speech);
  speechRef.current = speech;

  const phase: VoicePhase = speech.listening
    ? "listening"
    : chat.live || working
      ? "thinking"
      : speaker.speaking
        ? "speaking"
        : "idle";

  const clearResume = () => {
    if (resume.current) clearTimeout(resume.current);
    resume.current = null;
  };

  const listen = async (manual = false) => {
    clearResume();
    speaker.stop();
    const started = await speechRef.current.start({ manual });
    if (started && (!mounted.current || !focused.current)) {
      speechRef.current.cancel();
      return;
    }
    // The hold may have ended while permission was being checked.
    if (manual && (!started || !holdRef.current)) {
      holdRef.current = false;
      setHolding(false);
      if (started) speechRef.current.cancel();
    }
  };
  const listenRef = useRef(listen);
  listenRef.current = listen;

  const say = (text: string) => {
    setReply(text);
    if (!mounted.current || !focused.current || AppState.currentState === "background") return;
    const next = () => {
      if (!settingsRef.current.handsFree || !mounted.current || !focused.current) return;
      clearResume();
      resume.current = setTimeout(() => {
        if (mounted.current && focused.current && settingsRef.current.handsFree && !chatRef.current.live) {
          void listenRef.current();
        }
      }, 550);
    };
    if (settingsRef.current.speak) void speaker.speak(text, next);
    else {
      clearResume();
      // Leave time to read the reply before listening again.
      resume.current = setTimeout(next, Math.min(6000, 1500 + text.length * 40));
    }
  };

  const finishTurn = async (result: ChatReply | null) => {
    if (!mounted.current) return;
    const id = chatRef.current.currentSession();
    const rows = id ? await app.run(listChatMessages, { sessionId: id }) : [];
    const last = rows.at(-1);
    const messageId = last?.role === "assistant" ? last.id : null;
    turnRef.current = messageId;
    setTurn(messageId);
    if (!result) return;
    if (result.stopped) {
      setReply(result.text);
      return;
    }
    if (result.actions.some((action) => action.status === "applied")) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    }
    const pending = result.actions.some((action) => action.status === "pending");
    const spoken = result.text || (result.actions.length ? t("voice.done") : t("voice.noReply"));
    say(pending ? `${spoken}\n${t("voice.confirmHint")}` : spoken);
  };

  const runTurn = async (task: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      await task();
    } catch {
      setReply(t("common.error"));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  const handle = (text: string) => {
    setHolding(false);
    holdRef.current = false;
    if (busy.current) return;
    setHeard(text);
    setReply("");
    return runTurn(async () => {
      const current = chatRef.current;
      const command = voiceCommand(text);
      const id = current.currentSession();
      if (command && id && turnRef.current) {
        const rows = await app.run(listChatMessages, { sessionId: id });
        const previous = rows.find((message) => message.id === turnRef.current);
        const pending = previous?.actions.filter((action) => action.status === "pending") ?? [];
        const applied =
          previous?.actions.filter((action) => action.status === "applied" && action.changes.length) ?? [];
        const targets = command === "undo" ? [...applied].reverse() : pending;
        if (previous && targets.length) {
          try {
            let ok = true;
            for (const action of targets) ok = (await current.decide(previous, action, command)) && ok;
            say(ok ? t(`voice.results.${command}`) : t("common.error"));
          } catch {
            say(t("assistant.undoFailedBody"));
          }
          return;
        }
      }
      turnRef.current = null;
      setTurn(null);
      await finishTurn(await current.send(text));
    });
  };

  // Restore settings and the previous voice conversation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once.
  useEffect(() => {
    mounted.current = true;
    (async () => {
      const actions = await getActions();
      const saved = readVoiceSettings(await actions.execute(getDeviceSetting, { key: "voice_settings" }));
      const id = await actions.execute(getDeviceSetting, { key: "voice_chat" });
      if (!mounted.current) return;
      setSettings(saved);
      if (id && (await actions.execute(listChats, {})).some((item) => item.id === id)) chat.open(id);
      setLoaded(true);
    })().catch(() => setLoaded(true));
    return () => {
      mounted.current = false;
      clearResume();
    };
  }, []);

  useEffect(() => {
    if (chat.sessionId) store("voice_chat", chat.sessionId).catch(console.error);
  }, [chat.sessionId]);

  const quiet = useCallback(() => {
    if (resume.current) clearTimeout(resume.current);
    speechRef.current.cancel();
    speaker.stop();
    holdRef.current = false;
    setHolding(false);
  }, [speaker.stop]);

  const started = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = !locked;
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (loaded && ready && !locked && !started.current) {
        timer = setTimeout(() => {
          started.current = true;
          void listenRef.current();
        }, 400);
      }
      return () => {
        focused.current = false;
        clearTimeout(timer);
        quiet();
      };
    }, [loaded, ready, locked, quiet]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "background") return;
      // An Android permission prompt also backgrounds the app.
      if (speechRef.current.listening) quiet();
      else {
        if (resume.current) clearTimeout(resume.current);
        speaker.stop();
      }
    });
    return () => subscription.remove();
  }, [quiet, speaker.stop]);

  const update = (changes: Partial<VoiceSettings>) => {
    const next = { ...settings, ...changes };
    setSettings(next);
    settingsRef.current = next;
    if (!next.speak) speaker.stop();
    if (!next.handsFree) clearResume();
    store("voice_settings", JSON.stringify(next)).catch(console.error);
  };

  const onWave = () => {
    tap();
    if (phase === "listening") speech.stop();
    else if (phase === "thinking") chat.stop();
    else void listen();
  };

  const accent = {
    idle: colors.accentIndigo,
    listening: colors.accentLimeInk,
    thinking: colors.accentMint,
    speaking: "#EC4899",
  }[phase];

  const latest = turn ? chat.messages.find((message) => message.id === turn) : undefined;
  const actions = chat.live?.actions ?? latest?.actions ?? [];
  const waveHeight = Math.min(270, height * 0.32);
  const shown =
    phase === "listening" ? speech.transcript : phase === "thinking" ? (chat.live?.text ?? "") : reply;

  return (
    <View style={{ flex: 1, backgroundColor: background, paddingTop: insets.top + 12 }}>
      <View style={styles.header}>
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.pill,
            { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle, flexShrink: 1 },
          ]}
        >
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: accent }} />
          <Label tone="secondary" size={11} weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
            {t(`voice.phases.${phase}`)}
          </Label>
        </View>
        <View style={{ flex: 1 }} />
        <HeaderPill
          icon={Brain}
          label={String(memories?.length ?? 0)}
          accessibilityLabel={t("voice.memory")}
          color={memories?.length ? colors.accentIndigo : colors.textSecondary}
          onPress={() => router.push("/memory")}
        />
        <HeaderPill
          icon={settings.speak ? Volume2 : VolumeX}
          accessibilityLabel={t("voice.speakReplies")}
          color={settings.speak ? colors.accentLimeInk : colors.textSecondary}
          active={settings.speak}
          onPress={() => update({ speak: !settings.speak })}
        />
        <HeaderPill
          icon={settings.handsFree ? InfinityIcon : Pointer}
          label={width >= 380 ? (settings.handsFree ? t("voice.auto") : t("voice.manual")) : undefined}
          accessibilityLabel={t("voice.handsFree")}
          color={settings.handsFree ? colors.accentLimeInk : colors.textSecondary}
          active={settings.handsFree}
          onPress={() => update({ handsFree: !settings.handsFree })}
        />
        <IconButton icon={X} label={t("voice.close")} onPress={() => router.back()} size={36} />
      </View>

      {!ready ? (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <EmptyState
            icon={KeyRound}
            title={t("assistant.connectTitle", { name: profile.assistantName })}
            body={t("assistant.connectBody")}
            action={<Button title={t("assistant.connect")} onPress={() => router.push("/ai-settings")} />}
          />
        </View>
      ) : (
        <>
          {chat.messages.length > 0 && (
            <View style={{ alignItems: "center", paddingTop: 10, paddingHorizontal: 22, gap: 8 }}>
              <HeaderPill
                icon={thread ? ChevronUp : MessagesSquare}
                label={t("voice.thread", { count: Math.ceil(chat.messages.length / 2) })}
                accessibilityLabel={t("assistant.history")}
                color={colors.textSecondary}
                onPress={() => setThread(!thread)}
              />
              {thread && (
                <View
                  style={[
                    styles.thread,
                    { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle },
                  ]}
                >
                  <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }}>
                    {chat.messages.slice(-10).map((message) => (
                      <View key={message.id} style={{ flexDirection: "row", gap: 6 }}>
                        <Label
                          size={11}
                          weight="700"
                          style={{
                            width: 40,
                            color: message.role === "user" ? colors.accentIndigo : colors.accentLimeInk,
                          }}
                          numberOfLines={1}
                        >
                          {message.role === "user" ? t("voice.you") : profile.assistantName}
                        </Label>
                        <Label size={12} style={{ flex: 1 }}>
                          {message.content}
                        </Label>
                      </View>
                    ))}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        quiet();
                        chat.open(null);
                        turnRef.current = null;
                        setTurn(null);
                        setHeard("");
                        setReply("");
                        setThread(false);
                        store("voice_chat", "").catch(console.error);
                      }}
                    >
                      <Label tone="accent" size={12} weight="600">
                        {t("assistant.newChat")}
                      </Label>
                    </Pressable>
                  </ScrollView>
                </View>
              )}
            </View>
          )}

          <View style={styles.center}>
            {speech.problem && !speech.listening && (
              <Pressable
                disabled={speech.problem !== "permission"}
                onPress={() => void Linking.openSettings()}
              >
                <Label tone="danger" size={14} weight="500" style={styles.text}>
                  {t(`voice.problems.${speech.problem}`)}
                </Label>
              </Pressable>
            )}
            {chat.error && (
              <View style={{ alignItems: "center", gap: 6 }}>
                <Label tone="danger" size={14} weight="500" style={styles.text}>
                  {t(`assistant.errors.${chat.error.code}`)}
                </Label>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    quiet();
                    void runTurn(async () => finishTurn(await chatRef.current.retry()));
                  }}
                >
                  <Label tone="accent" size={13} weight="600">
                    {t("common.retry")}
                  </Label>
                </Pressable>
              </View>
            )}
            {phase === "idle" && !heard && !reply ? (
              <>
                <Text style={[styles.big, styles.text, { color: colors.textSecondary, fontWeight: "300" }]}>
                  {t("voice.greeting", { name: profile.name })}
                </Text>
                <Text style={[styles.big, styles.text, { color: colors.textPrimary }]}>
                  {t("voice.prompt")}
                </Text>
              </>
            ) : phase === "listening" && !speech.transcript ? (
              <Text style={[styles.big, styles.text, { color: colors.textSecondary, fontWeight: "300" }]}>
                {holding ? t("voice.holdSpeak") : t("voice.phases.listening")}
              </Text>
            ) : (
              <>
                {heard && phase !== "listening" ? (
                  <Label tone="secondary" size={13} weight="500" numberOfLines={2} style={styles.text}>
                    “{heard}”
                  </Label>
                ) : null}
                {shown ? (
                  <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 28 }}>
                    <Text style={[styles.reply, styles.text, { color: colors.textPrimary }]}>
                      {phase === "listening" ? shown : plainText(shown) || shown}
                    </Text>
                  </ScrollView>
                ) : phase === "thinking" ? (
                  <Text style={[styles.reply, styles.text, { color: colors.textPrimary, fontWeight: "300" }]}>
                    {t("voice.thinking", { name: profile.assistantName })}
                  </Text>
                ) : null}
                {phase !== "listening" && actions.length > 0 && (
                  <ScrollView
                    style={{ flexGrow: 0, alignSelf: "stretch", maxHeight: 200 }}
                    contentContainerStyle={{ paddingHorizontal: 22, gap: 8 }}
                  >
                    {actions.map((action) => (
                      <ActionCard
                        key={action.id}
                        action={action}
                        data={data}
                        onDecide={
                          !chat.live && latest
                            ? async (decision) => {
                                quiet();
                                await chat.decide(latest, action, decision);
                              }
                            : undefined
                        }
                      />
                    ))}
                  </ScrollView>
                )}
              </>
            )}
          </View>

          <View style={{ height: waveHeight }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(`voice.hints.${phase}`)}
              onPress={onWave}
              style={StyleSheet.absoluteFill}
            >
              <Wave
                phase={phase}
                level={speech.level}
                width={width}
                height={waveHeight}
                background={background}
              />
            </Pressable>
            <View style={[styles.controls, { bottom: insets.bottom + 16 }]} pointerEvents="box-none">
              <View pointerEvents="none" style={{ flexShrink: 1 }}>
                <Label tone="secondary" size={11} weight="500">
                  {holding ? t("voice.release") : t(`voice.hints.${phase}`)}
                </Label>
              </View>
              {phase !== "thinking" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("voice.hold")}
                  accessibilityHint={t("voice.holdHint")}
                  pressRetentionOffset={40}
                  onPressIn={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
                    speech.cancel();
                    holdRef.current = true;
                    setHolding(true);
                    void listen(true);
                  }}
                  onPressOut={() => {
                    holdRef.current = false;
                    setHolding(false);
                    speechRef.current.stop();
                  }}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: holding ? colors.accentLimeDark : colors.bgCard,
                      borderColor: holding ? colors.accentLime : colors.borderSubtle,
                    },
                  ]}
                >
                  {holding ? (
                    <Mic size={12} color={colors.accentLimeInk} />
                  ) : (
                    <Hand size={12} color={colors.textPrimary} />
                  )}
                  <Label size={11} weight="700" tone={holding ? "accent" : "primary"}>
                    {t("voice.hold")}
                  </Label>
                </Pressable>
              )}
            </View>
          </View>
        </>
      )}
    </View>
  );
}

function HeaderPill({
  icon: Icon,
  label,
  accessibilityLabel,
  color,
  active,
  onPress,
}: {
  icon: LucideIcon;
  label?: string;
  accessibilityLabel: string;
  color: string;
  active?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      hitSlop={4}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[
        styles.pill,
        {
          backgroundColor: active ? colors.accentLimeDark : colors.bgCard,
          borderColor: active ? `${colors.accentLime}59` : colors.borderSubtle,
        },
      ]}
    >
      <Icon size={13} color={color} />
      {label ? (
        <Label size={11} weight="600" style={{ color }}>
          {label}
        </Label>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 20 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  thread: { alignSelf: "stretch", maxHeight: 150, borderRadius: 16, borderWidth: 1 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: 12, paddingVertical: 12 },
  text: { textAlign: "center", paddingHorizontal: 20 },
  big: { fontSize: 26, lineHeight: 34 },
  reply: { fontSize: 21, lineHeight: 29, paddingHorizontal: 0 },
  controls: {
    position: "absolute",
    left: 20,
    right: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
});
