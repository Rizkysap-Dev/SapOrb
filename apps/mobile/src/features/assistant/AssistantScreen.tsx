import type { ChatMessage } from "@saporb/contracts";
import { createNote, deleteChatMessage, getAssistantSettings, migrateLegacyChats } from "@saporb/core";
import { setStringAsync } from "expo-clipboard";
import { router, useFocusEffect } from "expo-router";
import {
  ArrowUp,
  AudioLines,
  Brain,
  Camera,
  Copy,
  Ellipsis,
  ImagePlus,
  KeyRound,
  Mic,
  NotebookPen,
  PanelLeft,
  Plus,
  Settings2,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraDeniedError, type PickedImage, pickImage } from "../../data/ai";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Label, tap } from "../../ui/components";
import { EmptyState, IconButton, PickerSheet } from "../../ui/controls";
import { useFinanceData } from "../finance/hooks";
import { joinTranscript } from "../voice/helpers";
import { useSpeech } from "../voice/useSpeech";
import { COMMANDS, type Command, chatTitle, matchCommands, starterCommands } from "./commands";
import { HistorySheet } from "./HistorySheet";
import { MessageView } from "./MessageView";
import { useChat } from "./useChat";

const mono = Platform.OS === "ios" ? "Menlo" : "monospace";

export function AssistantScreen({
  scan,
  prompt,
  about,
  request,
}: {
  scan?: string;
  prompt?: string;
  about?: string;
  request?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const app = useApp();
  const profile = useProfile();
  const { withoutLocking } = useLock();
  const chat = useChat();
  const data = useFinanceData();
  const settings = useQuery(getAssistantSettings, {});
  const [input, setInput] = useState("");
  const [image, setImage] = useState<PickedImage | null>(null);
  const [history, setHistory] = useState(false);
  const [menu, setMenu] = useState<"attach" | "more" | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const dictation = useRef("");
  const speech = useSpeech({ onResult: (spoken) => setInput(joinTranscript(dictation.current, spoken)) });
  useFocusEffect(useCallback(() => speech.cancel, [speech.cancel]));
  const openVoice = () => {
    speech.cancel();
    Keyboard.dismiss();
    router.push("/voice");
  };
  const name = profile.assistantName;
  const ready = Boolean(app.ai?.model);

  const commands = COMMANDS.filter(
    (command) =>
      profile.modules.includes(command.module) &&
      (settings?.permissions[command.module] ?? "none") !== "none",
  );
  const matches = matchCommands(input, commands);

  const { run } = app;
  useEffect(() => {
    void run(migrateLegacyChats, {}).catch(() => undefined);
  }, [run]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () =>
      setKeyboard(true),
    );
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () =>
      setKeyboard(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const attach = async (source: "camera" | "library") => {
    try {
      const picked = await withoutLocking(() => pickImage(source));
      if (picked) setImage(picked);
    } catch (cause) {
      Alert.alert(
        t("assistant.photo"),
        cause instanceof CameraDeniedError ? t("assistant.cameraDenied") : t("common.error"),
      );
    }
  };

  const handledScan = useRef<string | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each scan request opens the camera once.
  useEffect(() => {
    if (!scan || handledScan.current === scan || !ready) return;
    handledScan.current = scan;
    chat.open(null);
    setTimeout(() => void attach("camera"), 500);
  }, [scan, ready]);

  const handledPrompt = useRef<string | undefined>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each request starts one new chat.
  useEffect(() => {
    if (!prompt || !request || handledPrompt.current === request || !ready) return;
    handledPrompt.current = request;
    chat.open(null, about);
    setInput(prompt);
  }, [prompt, request, ready]);

  const send = (text = input) => {
    const command = commands.find((item) => item.slug === text.trim().toLowerCase());
    const prompt = command ? t(`assistant.commands.${command.id}.prompt`) : text.trim();
    if ((!prompt && !image) || chat.live) return;
    const attached = image ?? undefined;
    speech.cancel();
    setInput("");
    setImage(null);
    void chat.send(prompt || t("assistant.receiptPrompt"), attached).catch(() => {
      setInput(prompt);
      Alert.alert(t("common.error"));
    });
  };

  const runCommand = (command: Command) => send(command.slug);

  const [selected, setSelected] = useState<ChatMessage | null>(null);
  const messageMenu = (message: ChatMessage) => setSelected(message);

  const empty = chat.messages.length === 0 && !chat.live;
  const commandColors = [colors.accentMint, colors.accentIndigo, colors.accentLimeInk, colors.accentCoral];

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bgApp, paddingTop: insets.top + 8 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View style={styles.header}>
        <IconButton
          icon={PanelLeft}
          label={t("assistant.history")}
          onPress={() => setHistory(true)}
          size={40}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("assistant.chooseModel")}
          onPress={() => router.push("/ai-settings")}
          style={{ flex: 1, alignItems: "center", gap: 2 }}
        >
          <Label size={16} weight="700" numberOfLines={1}>
            {name}
          </Label>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: ready ? colors.accentLime : colors.textMuted,
              }}
            />
            <Label tone="secondary" size={10} weight="500" numberOfLines={1}>
              {app.ai?.model ?? t("assistant.notConnected")}
            </Label>
          </View>
        </Pressable>
        <IconButton icon={Ellipsis} label={t("assistant.more")} onPress={() => setMenu("more")} size={40} />
      </View>

      {!ready ? (
        <View style={{ flex: 1, justifyContent: "center", paddingBottom: 90 }}>
          <EmptyState
            icon={KeyRound}
            title={app.ai ? t("assistant.chooseModel") : t("assistant.connectTitle", { name })}
            body={t("assistant.connectBody")}
            action={
              <Button
                title={app.ai ? t("assistant.chooseModel") : t("assistant.connect")}
                onPress={() => router.push("/ai-settings")}
              />
            }
          />
        </View>
      ) : (
        <>
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, gap: 16, flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onContentSizeChange={() => {
              if (!empty) scroll.current?.scrollToEnd({ animated: true });
            }}
          >
            {empty ? (
              <View style={{ flex: 1, justifyContent: "center", gap: 18 }}>
                <View style={{ alignItems: "center", gap: 12 }}>
                  <View
                    style={[
                      styles.orb,
                      { backgroundColor: colors.accentLimeDark, borderColor: `${colors.accentLime}59` },
                    ]}
                  >
                    <Sparkles size={24} color={colors.accentLimeInk} />
                  </View>
                  <Label tone="secondary" size={13} style={{ textAlign: "center", paddingHorizontal: 24 }}>
                    {commands.length ? t("assistant.intro") : t("assistant.introPlain", { name })}
                  </Label>
                </View>
                <View style={styles.grid}>
                  {starterCommands(commands).map((command, index) => (
                    <Pressable
                      key={command.id}
                      accessibilityRole="button"
                      onPress={() => {
                        tap();
                        runCommand(command);
                      }}
                      style={({ pressed }) => [
                        styles.starter,
                        {
                          backgroundColor: colors.bgCard,
                          borderColor: colors.borderSubtle,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Label size={13} weight="700" numberOfLines={1}>
                        {t(`assistant.commands.${command.id}.title`)}
                      </Label>
                      <Label
                        size={11}
                        weight="600"
                        style={{ fontFamily: mono, color: commandColors[index % 4] }}
                      >
                        {command.slug}
                      </Label>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : (
              <>
                {chat.messages.map((message) => (
                  <MessageView
                    key={message.id}
                    message={message}
                    image={chat.images[message.id]}
                    data={data}
                    onDecide={async (action, decision) => {
                      await chat.decide(message, action, decision);
                    }}
                    onLongPress={() => messageMenu(message)}
                  />
                ))}
                {chat.live &&
                  (chat.live.text || chat.live.actions.length ? (
                    <MessageView
                      message={{
                        role: "assistant",
                        content: chat.live.text,
                        actions: chat.live.actions,
                        model: null,
                        hasImage: false,
                      }}
                      data={data}
                    />
                  ) : null)}
                {chat.live && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 }}>
                    <ActivityIndicator size="small" color={colors.textSecondary} />
                    <Label tone="secondary" size={12}>
                      {t("assistant.thinking", { name })}
                    </Label>
                  </View>
                )}
                {chat.error && (
                  <View style={[styles.error, { borderColor: `${colors.accentCoral}59` }]}>
                    <Label tone="danger" size={13} weight="600">
                      {t(`assistant.errors.${chat.error.code}`)}
                    </Label>
                    <Label tone="secondary" size={11} numberOfLines={3}>
                      {chat.error.detail}
                    </Label>
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void chat.retry()}>
                      <Label tone="accent" size={12} weight="600">
                        {t("common.retry")}
                      </Label>
                    </Pressable>
                  </View>
                )}
              </>
            )}
          </ScrollView>

          <View
            style={{
              paddingHorizontal: 20,
              paddingTop: 6,
              paddingBottom: keyboard ? 8 : Math.max(insets.bottom, 8) + 76,
              gap: 8,
            }}
          >
            {matches.length > 0 && (
              <View
                style={[
                  styles.palette,
                  { backgroundColor: colors.bgCard, borderColor: `${colors.accentLime}52` },
                ]}
              >
                {matches.map((command) => (
                  <Pressable
                    key={command.id}
                    accessibilityRole="button"
                    onPress={() => runCommand(command)}
                    style={styles.paletteRow}
                  >
                    <Label size={12} weight="500" style={{ flex: 1 }} numberOfLines={1}>
                      {t(`assistant.commands.${command.id}.title`)}
                    </Label>
                    <View style={[styles.slug, { backgroundColor: colors.accentLimeDark }]}>
                      <Label tone="accent" size={10} weight="700">
                        {command.slug}
                      </Label>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
            {speech.problem && !speech.listening && (
              <Label tone="danger" size={12}>
                {t(`voice.problems.${speech.problem}`)}
              </Label>
            )}
            {image && (
              <View
                style={[
                  styles.attachment,
                  { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle },
                ]}
              >
                <Image source={{ uri: image.uri }} style={{ width: 34, height: 34, borderRadius: 9 }} />
                <Label size={11} weight="600" style={{ flex: 1 }}>
                  {t("assistant.photoReady")}
                </Label>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("assistant.removePhoto")}
                  hitSlop={10}
                  onPress={() => setImage(null)}
                >
                  <X size={16} color={colors.textSecondary} />
                </Pressable>
              </View>
            )}
            <View
              style={[
                styles.composer,
                {
                  backgroundColor: colors.bgCard,
                  borderColor: input.startsWith("/") ? colors.accentLime : colors.borderSubtle,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("assistant.attach")}
                onPress={() => {
                  tap();
                  setMenu("attach");
                }}
                style={[styles.round, { backgroundColor: colors.bgPill }]}
              >
                <Plus size={16} color={colors.textPrimary} />
              </Pressable>
              <TextInput
                value={speech.listening ? joinTranscript(dictation.current, speech.transcript) : input}
                onChangeText={setInput}
                editable={!speech.listening}
                placeholder={
                  speech.listening ? t("voice.phases.listening") : t("assistant.placeholder", { name })
                }
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t("assistant.placeholder", { name })}
                multiline
                style={[styles.input, { color: colors.textPrimary }]}
              />
              {!chat.live && !input.trim() && !image && !speech.listening && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("voice.title")}
                  onPress={() => {
                    tap();
                    openVoice();
                  }}
                  style={styles.round}
                >
                  <AudioLines size={18} color={colors.accentLimeInk} />
                </Pressable>
              )}
              {!chat.live && (speech.listening || (!input.trim() && !image)) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={speech.listening ? t("voice.stopDictation") : t("voice.dictate")}
                  onPress={() => {
                    tap();
                    if (speech.listening) {
                      speech.stop();
                    } else {
                      dictation.current = input.trim();
                      void speech.start();
                    }
                  }}
                  style={[
                    styles.round,
                    { backgroundColor: speech.listening ? colors.accentCoral : colors.bgPill },
                  ]}
                >
                  <Mic size={17} color={speech.listening ? colors.textOnAccent : colors.textPrimary} />
                </Pressable>
              ) : chat.live ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("assistant.stop")}
                  onPress={chat.stop}
                  style={[styles.round, { backgroundColor: colors.textPrimary }]}
                >
                  <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: colors.bgApp }} />
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("assistant.send")}
                  disabled={!input.trim() && !image}
                  onPress={() => {
                    tap();
                    send();
                  }}
                  style={[
                    styles.round,
                    { backgroundColor: colors.accentLime, opacity: input.trim() || image ? 1 : 0.5 },
                  ]}
                >
                  <ArrowUp size={17} color={colors.textOnAccent} strokeWidth={2.6} />
                </Pressable>
              )}
            </View>
          </View>
        </>
      )}

      <HistorySheet
        visible={history}
        activeId={chat.sessionId}
        onSelect={(id) => {
          chat.open(id);
          setHistory(false);
        }}
        onClose={() => setHistory(false)}
      />
      <PickerSheet
        visible={menu === "attach"}
        title={t("assistant.attach")}
        value={null}
        options={[
          { value: "camera", label: t("assistant.takePhoto"), icon: Camera },
          { value: "library", label: t("assistant.choosePhoto"), icon: ImagePlus },
        ]}
        onSelect={(value) => setTimeout(() => void attach(value as "camera" | "library"), 350)}
        onClose={() => setMenu(null)}
      />
      <PickerSheet
        visible={selected !== null}
        title={t("assistant.message")}
        value={null}
        options={[
          ...(selected?.content ? [{ value: "copy", label: t("assistant.copy"), icon: Copy }] : []),
          ...(selected?.role === "assistant" && selected.content && profile.modules.includes("notes")
            ? [{ value: "note", label: t("assistant.saveNote"), icon: NotebookPen }]
            : []),
          ...(selected?.role === "user" && selected.content
            ? [{ value: "edit", label: t("assistant.editMessage"), icon: SquarePen }]
            : []),
          { value: "delete", label: t("common.delete"), icon: Trash2 },
        ]}
        onSelect={(value) => {
          if (!selected) return;
          if (value === "copy") void setStringAsync(selected.content);
          else if (value === "edit") setInput(selected.content);
          else if (value === "note") {
            run(createNote, {
              title: chatTitle(selected.content.replace(/[#*`]/g, "")) || name,
              content: selected.content,
            }).then(
              () => setTimeout(() => Alert.alert(t("assistant.noteSaved")), 350),
              () => Alert.alert(t("common.error")),
            );
          } else void run(deleteChatMessage, { id: selected.id });
        }}
        onClose={() => setSelected(null)}
      />
      <PickerSheet
        visible={menu === "more"}
        title={name}
        value={null}
        options={[
          { value: "new", label: t("assistant.newChat"), icon: SquarePen },
          { value: "voice", label: t("voice.title"), icon: AudioLines },
          { value: "memory", label: t("voice.memory"), icon: Brain },
          { value: "settings", label: t("assistant.settings"), icon: Settings2 },
        ]}
        onSelect={(value) => {
          if (value === "new") chat.open(null);
          else if (value === "voice") setTimeout(openVoice, 350);
          else if (value === "memory") setTimeout(() => router.push("/memory"), 350);
          else setTimeout(() => router.push("/ai-settings"), 350);
        }}
        onClose={() => setMenu(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingBottom: 8 },
  orb: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 4 },
  starter: { flexBasis: "47%", flexGrow: 1, padding: 14, borderRadius: 18, borderWidth: 1, gap: 5 },
  error: { padding: 14, borderRadius: 18, borderWidth: 1, gap: 6 },
  palette: { borderRadius: 20, borderWidth: 1, paddingVertical: 6 },
  paletteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  slug: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  attachment: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 24,
    borderWidth: 1,
  },
  round: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, fontSize: 14, maxHeight: 110, paddingTop: 8, paddingBottom: 8 },
});
