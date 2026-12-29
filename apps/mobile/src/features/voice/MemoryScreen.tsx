import { deleteMemory, listMemories, saveMemory } from "@saporb/core";
import { Trash2 } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { Button, Card, Field, Label, Section } from "../../ui/components";
import { FormScreen, IconButton } from "../../ui/controls";
import { useSubmit } from "../finance/hooks";

export function MemoryScreen() {
  const { t } = useTranslation();
  const profile = useProfile();
  const { run } = useApp();
  const memories = useQuery(listMemories, {});
  const [topic, setTopic] = useState("");
  const [content, setContent] = useState("");
  const { busy, error, submit } = useSubmit();

  return (
    <FormScreen title={t("voice.memory")}>
      <Label tone="secondary" size={13}>
        {t("voice.memoryBody", { name: profile.assistantName })}
      </Label>
      <Section title={t("voice.teach")}>
        <Field
          placeholder={t("voice.topic")}
          accessibilityLabel={t("voice.topic")}
          value={topic}
          onChangeText={setTopic}
          maxLength={80}
        />
        <Field
          placeholder={t("voice.fact")}
          accessibilityLabel={t("voice.fact")}
          value={content}
          onChangeText={setContent}
          maxLength={1000}
          multiline
          style={{ minHeight: 90, textAlignVertical: "top" }}
        />
        {error && <Label tone="danger">{error}</Label>}
        <Button
          title={t("voice.remember")}
          loading={busy}
          disabled={!topic.trim() || !content.trim()}
          onPress={() =>
            void submit(async () => {
              await run(saveMemory, { topic, content });
              setTopic("");
              setContent("");
            })
          }
        />
      </Section>
      {memories && memories.length > 0 && (
        <Section title={t("voice.memories", { count: memories.length })}>
          {memories.map((memory) => (
            <Card key={memory.id} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={t("voice.editMemory")}
                style={{ flex: 1, gap: 3 }}
                onPress={() => {
                  setTopic(memory.topic);
                  setContent(memory.content);
                }}
              >
                <Label weight="600">{memory.topic}</Label>
                <Label tone="secondary" size={13}>
                  {memory.content}
                </Label>
              </Pressable>
              <IconButton
                icon={Trash2}
                label={t("common.delete")}
                onPress={() => void submit(() => run(deleteMemory, { id: memory.id }))}
              />
            </Card>
          ))}
        </Section>
      )}
    </FormScreen>
  );
}
