import { NOTE_CATEGORIES, type NoteCategory } from "@saporb/contracts";
import {
  type ActionOutput,
  deleteNote,
  getNote,
  getNoteStats,
  listNotes,
  listSubjects,
  readingMinutes,
  updateNote,
  XP_REWARDS,
} from "@saporb/core";
import { setStringAsync } from "expo-clipboard";
import { router } from "expo-router";
import {
  CalendarPlus,
  Copy,
  Ellipsis,
  NotebookPen,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { localeFor } from "../../i18n";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Chip, Label } from "../../ui/components";
import { EmptyState, PickerSheet } from "../../ui/controls";
import { growthStyles, useScheduleToday } from "./components";
import { noteMarkdown } from "./helpers";
import { useAskAssistant, useConfirmDelete, useQuickAction } from "./hooks";

type NoteSummary = ActionOutput<typeof listNotes>[number];
type Filter = "all" | "pinned" | NoteCategory;

export function useNoteColor() {
  const { colors } = useTheme();
  const map: Record<NoteCategory, string> = {
    study: colors.accentMint,
    ideas: "#E5A23C",
    technical: colors.accentIndigo,
    work: colors.accentLimeInk,
    journal: colors.accentCoral,
  };
  return (category: NoteCategory) => map[category];
}

export function NotesTab() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const profile = useProfile();
  const ask = useAskAssistant();
  const quick = useQuickAction();
  const confirmDelete = useConfirmDelete();
  const schedule = useScheduleToday();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [menu, setMenu] = useState<NoteSummary | null>(null);
  const stats = useQuery(getNoteStats, {});
  const subjects = useQuery(listSubjects, {});
  const query = search.trim();
  const notes = useQuery(listNotes, {
    limit: 200,
    ...(query ? { search: query } : {}),
    ...(filter === "pinned" ? { pinned: true } : filter === "all" ? {} : { category: filter }),
  });
  const subjectName = (id: string | null) =>
    profile.modules.includes("learning") ? subjects?.find((subject) => subject.id === id)?.name : undefined;
  const later = (task: () => void) => setTimeout(task, 350);

  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => void ask("notes", t("notes.askAllPrompt"))}>
        <Card style={[growthStyles.row, { padding: 14, borderColor: `${colors.accentIndigo}47` }]}>
          <Sparkles size={18} color={colors.accentIndigo} />
          <View style={{ flex: 1, gap: 2 }}>
            <Label size={13} weight="700">
              {t("notes.askAll", { name: profile.assistantName })}
            </Label>
            <Label tone="secondary" size={11}>
              {t("notes.stats", { count: stats?.count ?? 0, words: stats?.words ?? 0 })}
            </Label>
          </View>
        </Card>
      </Pressable>
      <View style={[styles.search, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
        <Search size={16} color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t("notes.search")}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t("notes.search")}
          maxLength={100}
          style={{ flex: 1, color: colors.textPrimary, fontSize: 13, paddingVertical: 10 }}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {(["all", "pinned", ...NOTE_CATEGORIES] as Filter[]).map((value) => (
          <Chip
            key={value}
            label={
              value === "all"
                ? t("notes.all")
                : value === "pinned"
                  ? t("notes.pinned")
                  : t(`growth.noteCategories.${value}`)
            }
            selected={filter === value}
            onPress={() => setFilter(value)}
          />
        ))}
      </ScrollView>
      {notes?.length === 0 &&
        (query || filter !== "all" ? (
          <EmptyState icon={Search} title={t("notes.noMatches")} />
        ) : (
          <EmptyState
            icon={NotebookPen}
            title={t("notes.emptyTitle")}
            body={t("notes.emptyBody")}
            action={
              <Button
                title={t("notes.writeFirst", { xp: XP_REWARDS.note })}
                onPress={() => router.push("/note")}
              />
            }
          />
        ))}
      {notes?.map((note) => (
        <NoteCard
          key={note.id}
          note={note}
          subject={subjectName(note.subjectId)}
          onMenu={() => setMenu(note)}
        />
      ))}
      <PickerSheet
        visible={menu !== null}
        title={menu?.title ?? ""}
        value={null}
        options={[
          { value: "ask", label: t("notes.discuss"), icon: Sparkles },
          {
            value: "pin",
            label: menu?.pinned ? t("notes.unpin") : t("notes.pin"),
            icon: menu?.pinned ? PinOff : Pin,
          },
          ...(profile.modules.includes("planning")
            ? [{ value: "schedule", label: t("growth.scheduleToday"), icon: CalendarPlus }]
            : []),
          { value: "copy", label: t("assistant.copy"), icon: Copy },
          { value: "delete", label: t("common.delete"), icon: Trash2 },
        ]}
        onSelect={(value) => {
          const note = menu;
          if (!note) return;
          if (value === "ask")
            later(
              () =>
                void ask(
                  "notes",
                  t("notes.discussPrompt", { title: note.title }),
                  `note "${note.title}" with id ${note.id}`,
                ),
            );
          if (value === "pin") quick(() => run(updateNote, { id: note.id, pinned: !note.pinned }));
          if (value === "schedule") later(() => void schedule(note.title));
          if (value === "copy")
            quick(async () => setStringAsync(noteMarkdown(await run(getNote, { id: note.id }))));
          if (value === "delete")
            later(() => confirmDelete(note.title, () => quick(() => run(deleteNote, { id: note.id }))));
        }}
        onClose={() => setMenu(null)}
      />
    </>
  );
}

function NoteCard({ note, subject, onMenu }: { note: NoteSummary; subject?: string; onMenu: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const color = useNoteColor()(note.category);
  const locale = localeFor(useProfile().language);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/note", params: { id: note.id } })}
    >
      <Card style={[growthStyles.card, note.pinned && { borderColor: `${colors.accentIndigo}73` }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={[styles.emoji, { backgroundColor: colors.bgCardElevated }]}>
            <Label size={16}>{note.emoji}</Label>
          </View>
          <View style={[styles.badge, { backgroundColor: `${color}26` }]}>
            <Label size={10} weight="700" style={{ color }} numberOfLines={1}>
              {t(`growth.noteCategories.${note.category}`)}
            </Label>
          </View>
          {subject ? (
            <View style={[styles.badge, { backgroundColor: colors.bgPill, flexShrink: 1 }]}>
              <Label size={10} weight="600" tone="secondary" numberOfLines={1}>
                {subject}
              </Label>
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {note.pinned && <Pin size={13} color={colors.accentIndigo} />}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("growth.more")}
            hitSlop={10}
            onPress={onMenu}
          >
            <Ellipsis size={18} color={colors.textSecondary} />
          </Pressable>
        </View>
        <Label size={15} weight="700" numberOfLines={2}>
          {note.title}
        </Label>
        {note.summary ? (
          <View style={[styles.summary, { backgroundColor: colors.bgCardElevated }]}>
            <Sparkles size={12} color={colors.accentIndigo} style={{ marginTop: 2 }} />
            <Label size={12} numberOfLines={2} style={{ flex: 1, lineHeight: 17 }}>
              {note.summary}
            </Label>
          </View>
        ) : note.excerpt ? (
          <Label tone="secondary" size={12} numberOfLines={3} style={{ lineHeight: 17 }}>
            {note.excerpt}
          </Label>
        ) : null}
        {note.tags.length > 0 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
            {note.tags.slice(0, 4).map((tag) => (
              <View key={tag} style={[styles.tag, { backgroundColor: `${colors.accentIndigo}1A` }]}>
                <Label size={10} weight="500" style={{ color: colors.accentIndigo }}>
                  #{tag}
                </Label>
              </View>
            ))}
          </View>
        )}
        <Label tone="muted" size={10}>
          {t("notes.words", { count: note.words })} •{" "}
          {t("notes.readTime", { count: readingMinutes(note.words) })} •{" "}
          {new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(note.updatedAt)}
        </Label>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  emoji: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  summary: { flexDirection: "row", gap: 6, padding: 8, borderRadius: 10 },
  tag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
});
