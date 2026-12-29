import { NOTE_CATEGORIES, type Note, type NoteCategory } from "@saporb/contracts";
import {
  createNote,
  deleteNote,
  getNote,
  listSubjects,
  NOTE_EMOJI,
  type NoteTask,
  parseTags,
  runNoteTask,
  updateNote,
  wordCount,
} from "@saporb/core";
import { setStringAsync } from "expo-clipboard";
import { router } from "expo-router";
import { Copy, Ellipsis, Pin, PinOff, Share2, Sparkles, Trash2, Undo2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, View } from "react-native";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, IconButton, PickerSheet, Segmented } from "../../ui/controls";
import { Markdown } from "../assistant/MessageView";
import { useSubmit } from "../finance/hooks";
import { growthStyles, PillButton, TextArea } from "./components";
import { noteMarkdown } from "./helpers";
import { useAskAssistant, useConfirmDelete, useGenerator } from "./hooks";

const SNIPPETS = [
  { key: "heading", text: "## " },
  { key: "bullet", text: "- " },
  { key: "task", text: "- [ ] " },
  { key: "code", text: "```\n\n```" },
  { key: "quote", text: "> " },
] as const;

const TASKS: NoteTask[] = ["polish", "summarize", "expand", "quiz"];

export function NoteScreen({ id, title, subjectId }: { id?: string; title?: string; subjectId?: string }) {
  const { t } = useTranslation();
  const { run } = useApp();
  const [note, setNote] = useState<Note | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!id) return;
    run(getNote, { id }).then(setNote, () => setMissing(true));
  }, [id, run]);
  if (id && !note) {
    return (
      <FormScreen title="">
        {missing ? <Label tone="secondary">{t("growth.missing")}</Label> : null}
      </FormScreen>
    );
  }
  return <NoteEditor note={note} initialTitle={title} initialSubject={subjectId} />;
}

function NoteEditor({
  note,
  initialTitle,
  initialSubject,
}: {
  note: Note | null;
  initialTitle?: string;
  initialSubject?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const profile = useProfile();
  const { withoutLocking } = useLock();
  const confirmDelete = useConfirmDelete();
  const ask = useAskAssistant();
  const generator = useGenerator();
  const { busy, error, submit } = useSubmit();
  const subjects = useQuery(listSubjects, {});

  const [mode, setMode] = useState<"read" | "write">(note ? "read" : "write");
  const [title, setTitle] = useState(note?.title ?? initialTitle ?? "");
  const [content, setContent] = useState(note?.content ?? "");
  const [summary, setSummary] = useState(note?.summary ?? "");
  const [category, setCategory] = useState<NoteCategory>(note?.category ?? "study");
  const [emoji, setEmoji] = useState(note?.emoji ?? NOTE_EMOJI.study);
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [subjectId, setSubjectId] = useState<string | null>(note?.subjectId ?? initialSubject ?? null);
  const [sheet, setSheet] = useState<"menu" | "subject" | null>(null);
  const [previous, setPrevious] = useState<{ content: string; summary: string } | null>(null);
  const [quiz, setQuiz] = useState<string | null>(null);

  const tagsList = parseTags(tags);
  const dirty =
    !note ||
    title !== note.title ||
    content !== note.content ||
    summary !== note.summary ||
    category !== note.category ||
    emoji !== note.emoji ||
    pinned !== note.pinned ||
    subjectId !== note.subjectId ||
    tagsList.join(",") !== note.tags.join(",");

  const save = async () => {
    const fields = { title, content, summary, category, emoji, tags: tagsList, pinned, subjectId };
    const ok = await submit(() =>
      note ? run(updateNote, { id: note.id, ...fields }) : run(createNote, fields),
    );
    if (ok) router.back();
  };

  const assist = async (task: NoteTask) => {
    const result = await generator.generate((ai) => runNoteTask(ai, task, title, content));
    if (result === null) return;
    if (task === "quiz") {
      setQuiz(result);
      return;
    }
    setPrevious({ content, summary });
    if (task === "polish") setContent(result.slice(0, 100_000));
    if (task === "summarize") setSummary(result.slice(0, 1000));
    if (task === "expand") setContent(`${content}\n\n${result}`.slice(0, 100_000));
  };

  const insert = (snippet: string) =>
    setContent((value) => `${value}${value && !value.endsWith("\n") ? "\n" : ""}${snippet}`);

  const linked = subjects?.find((subject) => subject.id === subjectId);
  const markdown = noteMarkdown({ title, summary, content });

  return (
    <FormScreen
      title={note ? t("notes.note") : t("notes.new")}
      right={
        note ? (
          <IconButton icon={Ellipsis} label={t("growth.more")} onPress={() => setSheet("menu")} />
        ) : undefined
      }
      footer={
        dirty ? (
          <GradientButton
            title={t("common.save")}
            disabled={!title.trim() || generator.busy}
            loading={busy}
            onPress={() => void save()}
          />
        ) : undefined
      }
    >
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: "write", label: t("notes.write") },
          { value: "read", label: t("notes.read") },
        ]}
      />
      {mode === "read" ? (
        <>
          <Label size={22} weight="700">
            {emoji} {title || t("notes.untitled")}
          </Label>
          {summary ? (
            <Card style={{ padding: 14, gap: 6 }}>
              <Label size={11} weight="700" style={{ color: colors.accentIndigo }}>
                {t("notes.summary")}
              </Label>
              <Label size={13} style={{ lineHeight: 19 }}>
                {summary}
              </Label>
            </Card>
          ) : null}
          {content.trim() ? (
            <Markdown source={content} />
          ) : (
            <Label tone="secondary">{t("notes.noContent")}</Label>
          )}
        </>
      ) : (
        <>
          <View style={growthStyles.row}>
            <Field
              value={emoji}
              onChangeText={setEmoji}
              maxLength={16}
              accessibilityLabel={t("growth.emoji")}
              style={{ width: 64, textAlign: "center", fontSize: 20, paddingHorizontal: 4 }}
            />
            <Field
              value={title}
              onChangeText={setTitle}
              placeholder={t("notes.titlePlaceholder")}
              accessibilityLabel={t("notes.titlePlaceholder")}
              maxLength={120}
              style={{ flex: 1 }}
            />
          </View>
          <ChipRow>
            {NOTE_CATEGORIES.map((value) => (
              <Chip
                key={value}
                label={t(`growth.noteCategories.${value}`)}
                selected={category === value}
                onPress={() => {
                  if (!emoji || emoji === NOTE_EMOJI[category]) setEmoji(NOTE_EMOJI[value]);
                  setCategory(value);
                }}
              />
            ))}
          </ChipRow>
          <Section title={`${t("notes.content")} • ${t("notes.words", { count: wordCount(content) })}`}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {SNIPPETS.map((snippet) => (
                <Chip
                  key={snippet.key}
                  label={t(`notes.snippets.${snippet.key}`)}
                  selected={false}
                  onPress={() => insert(snippet.text)}
                />
              ))}
            </ScrollView>
            <TextArea
              value={content}
              onChangeText={setContent}
              placeholder={t("notes.contentPlaceholder")}
              accessibilityLabel={t("notes.content")}
              maxLength={100_000}
              minHeight={240}
            />
          </Section>
          <Section title={t("notes.summary")}>
            <TextArea
              value={summary}
              onChangeText={setSummary}
              placeholder={t("notes.summaryPlaceholder")}
              accessibilityLabel={t("notes.summary")}
              maxLength={1000}
              minHeight={70}
            />
          </Section>
          <Section title={t("notes.tags")}>
            <Field
              value={tags}
              onChangeText={setTags}
              placeholder={t("notes.tagsPlaceholder")}
              accessibilityLabel={t("notes.tags")}
              autoCapitalize="none"
            />
          </Section>
          {profile.modules.includes("learning") && subjects && subjects.length > 0 && (
            <Section title={t("notes.subject")}>
              <Pressable accessibilityRole="button" onPress={() => setSheet("subject")}>
                <Card style={{ padding: 14, borderRadius: 16 }}>
                  <Label weight="600" tone={linked ? "primary" : "secondary"}>
                    {linked?.name ?? t("notes.noSubject")}
                  </Label>
                </Card>
              </Pressable>
            </Section>
          )}
        </>
      )}

      {content.trim() ? (
        <Section title={profile.assistantName}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {TASKS.map((task) => (
              <PillButton
                key={task}
                icon={Sparkles}
                title={t(`notes.tasks.${task}`)}
                disabled={generator.busy}
                onPress={() => void assist(task)}
              />
            ))}
          </View>
          {generator.busy && <ActivityIndicator color={colors.accentLimeInk} />}
          {generator.error && (
            <Label tone="danger" size={12}>
              {generator.error}
            </Label>
          )}
          {previous && (
            <PillButton
              icon={Undo2}
              variant="soft"
              title={t("notes.undoAi")}
              onPress={() => {
                setContent(previous.content);
                setSummary(previous.summary);
                setPrevious(null);
              }}
            />
          )}
          {quiz && (
            <Card>
              <Markdown source={quiz} />
              <PillButton title={t("growth.close")} onPress={() => setQuiz(null)} />
            </Card>
          )}
        </Section>
      ) : null}
      {error && <Label tone="danger">{error}</Label>}

      <PickerSheet
        visible={sheet === "subject"}
        title={t("notes.subject")}
        value={subjectId ?? ""}
        options={[
          { value: "", label: t("notes.noSubject") },
          ...(subjects ?? []).map((subject) => ({ value: subject.id, label: subject.name })),
        ]}
        onSelect={(value) => setSubjectId(value || null)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={sheet === "menu"}
        title={title}
        value={null}
        options={[
          { value: "pin", label: pinned ? t("notes.unpin") : t("notes.pin"), icon: pinned ? PinOff : Pin },
          { value: "ask", label: t("notes.discuss"), icon: Sparkles },
          { value: "copy", label: t("assistant.copy"), icon: Copy },
          { value: "share", label: t("notes.share"), icon: Share2 },
          { value: "delete", label: t("common.delete"), icon: Trash2 },
        ]}
        onSelect={(value) => {
          if (!note) return;
          if (value === "pin") setPinned(!pinned);
          if (value === "copy") void setStringAsync(markdown);
          setTimeout(() => {
            if (value === "ask")
              void ask(
                "notes",
                t("notes.discussPrompt", { title: note.title }),
                `note "${note.title}" with id ${note.id}`,
              );
            if (value === "share") {
              withoutLocking(() => Share.share({ message: markdown })).catch(() =>
                Alert.alert(t("common.error")),
              );
            }
            if (value === "delete") {
              confirmDelete(note.title, async () => {
                if (await submit(() => run(deleteNote, { id: note.id }))) router.back();
              });
            }
          }, 350);
        }}
        onClose={() => setSheet(null)}
      />
    </FormScreen>
  );
}
