import { searchAll } from "@saporb/core";
import { router } from "expo-router";
import { BookOpen, CalendarDays, type LucideIcon, NotebookPen, Search, Target } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Field, Label, Section } from "../../ui/components";
import { EmptyState, FormScreen } from "../../ui/controls";
import { EntryRow } from "../finance/EntryRow";
import { useFinanceData } from "../finance/hooks";
import { useDateFormat } from "../growth/hooks";

export function SearchScreen() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  return (
    <FormScreen title={t("search.title")}>
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder={t("search.placeholder")}
        accessibilityLabel={t("search.placeholder")}
        maxLength={100}
        autoFocus
        returnKeyType="search"
      />
      {trimmed ? <Results query={trimmed} /> : null}
    </FormScreen>
  );
}

function Results({ query }: { query: string }) {
  const { t } = useTranslation();
  const format = useDateFormat();
  const data = useFinanceData();
  const results = useQuery(searchAll, { query });
  if (!results) return null;
  const empty = Object.values(results).every((rows) => rows.length === 0);
  if (empty) return <EmptyState icon={Search} title={t("search.empty")} />;
  return (
    <>
      {results.notes.length > 0 && (
        <Section title={t("modules.notes")}>
          {results.notes.map((note) => (
            <Result
              key={note.id}
              icon={NotebookPen}
              title={`${note.emoji} ${note.title}`}
              detail={note.summary}
              onPress={() => router.push({ pathname: "/note", params: { id: note.id } })}
            />
          ))}
        </Section>
      )}
      {results.agenda.length > 0 && (
        <Section title={t("modules.planning")}>
          {results.agenda.map((item) => (
            <Result
              key={item.id}
              icon={CalendarDays}
              title={item.title}
              detail={`${format(item.date)} • ${item.startTime}`}
              onPress={() => router.push({ pathname: "/agenda-item", params: { id: item.id } })}
            />
          ))}
        </Section>
      )}
      {results.subjects.length > 0 && (
        <Section title={t("modules.learning")}>
          {results.subjects.map((subject) => (
            <Result
              key={subject.id}
              icon={BookOpen}
              title={subject.name}
              detail={subject.description}
              onPress={() => router.push({ pathname: "/plan", params: { kind: "learning", id: subject.id } })}
            />
          ))}
        </Section>
      )}
      {results.missions.length > 0 && (
        <Section title={t("modules.goals")}>
          {results.missions.map((mission) => (
            <Result
              key={mission.id}
              icon={Target}
              title={mission.title}
              detail={mission.description}
              onPress={() => router.push({ pathname: "/plan", params: { kind: "mission", id: mission.id } })}
            />
          ))}
        </Section>
      )}
      {results.entries.length > 0 && (
        <Section title={t("modules.finance")}>
          {results.entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} data={data} />
          ))}
        </Section>
      )}
    </>
  );
}

function Result({
  icon: Icon,
  title,
  detail,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18 }}>
        <Icon size={18} color={colors.textSecondary} />
        <View style={{ flex: 1, gap: 2 }}>
          <Label size={13} weight="600" numberOfLines={1}>
            {title}
          </Label>
          {detail ? (
            <Label tone="secondary" size={11} numberOfLines={1}>
              {detail}
            </Label>
          ) : null}
        </View>
      </Card>
    </Pressable>
  );
}
