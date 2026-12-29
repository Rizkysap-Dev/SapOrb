import { deleteChat, listChats, updateChat } from "@saporb/core";
import { Pin, PinOff, SquarePen, Trash2 } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { localeFor } from "../../i18n";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Label, tap } from "../../ui/components";

export function HistorySheet({
  visible,
  activeId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  activeId: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { run } = useApp();
  const profile = useProfile();
  const chats = useQuery(listChats, {});
  const format = new Intl.DateTimeFormat(localeFor(profile.language), { day: "numeric", month: "short" });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bgApp, padding: 20, gap: 14 }}>
        <View style={styles.between}>
          <Label size={18} weight="700">
            {t("assistant.history")}
          </Label>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={onClose}>
            <Label tone="accent" weight="600">
              {t("sync.done")}
            </Label>
          </Pressable>
        </View>
        <Button title={t("assistant.newChat")} onPress={() => onSelect(null)} />
        <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: insets.bottom + 12 }}>
          {chats?.length === 0 && (
            <View style={{ alignItems: "center", gap: 8, paddingVertical: 32 }}>
              <SquarePen size={24} color={colors.textMuted} />
              <Label tone="secondary">{t("assistant.noHistory")}</Label>
            </View>
          )}
          {chats?.map((chat) => (
            <Pressable
              key={chat.id}
              accessibilityRole="button"
              accessibilityState={{ selected: chat.id === activeId }}
              onPress={() => {
                tap();
                onSelect(chat.id);
              }}
              style={[
                styles.row,
                {
                  backgroundColor: colors.bgCard,
                  borderColor: chat.id === activeId ? colors.accentLimeInk : colors.borderSubtle,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Label weight="600" numberOfLines={1}>
                  {chat.title || t("assistant.newChat")}
                </Label>
                <Label tone="secondary" size={11}>
                  {format.format(chat.updatedAt)}
                </Label>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={chat.pinned ? t("assistant.unpin") : t("assistant.pin")}
                hitSlop={8}
                onPress={() => void run(updateChat, { id: chat.id, pinned: !chat.pinned })}
              >
                {chat.pinned ? (
                  <PinOff size={16} color={colors.accentLimeInk} />
                ) : (
                  <Pin size={16} color={colors.textSecondary} />
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.delete")}
                hitSlop={8}
                onPress={() =>
                  Alert.alert(t("assistant.deleteChat"), chat.title, [
                    { text: t("common.cancel"), style: "cancel" },
                    {
                      text: t("common.delete"),
                      style: "destructive",
                      onPress: () => {
                        void run(deleteChat, { id: chat.id });
                        if (chat.id === activeId) onSelect(null);
                      },
                    },
                  ])
                }
              >
                <Trash2 size={16} color={colors.textSecondary} />
              </Pressable>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 16, borderWidth: 1 },
});
