import type { ChatAction, ChatMessage } from "@saporb/contracts";
import { listGrowthNames } from "@saporb/core";
import { Check, Cpu, ImageIcon, Undo2 } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import en from "../../i18n/locales/en.json";
import { useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Label, tap } from "../../ui/components";
import { useMoney } from "../../ui/Money";
import { type FinanceData, useCategoryName } from "../finance/hooks";
import { actionLabel, activityIds, describeActivity } from "../sync/helpers";
import { parseInline, parseMarkdown } from "./commands";

const mono = Platform.OS === "ios" ? "Menlo" : "monospace";

function Inline({ text, bold }: { text: string; bold?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text
      selectable
      style={{ color: colors.textPrimary, fontSize: 14, lineHeight: 21, fontWeight: bold ? "700" : "400" }}
    >
      {parseInline(text).map((span, index) => (
        <Text
          // biome-ignore lint/suspicious/noArrayIndexKey: spans have no identity.
          key={index}
          style={{
            fontWeight: span.bold ? "700" : undefined,
            fontStyle: span.italic ? "italic" : undefined,
            fontFamily: span.code ? mono : undefined,
            backgroundColor: span.code ? colors.bgPill : undefined,
          }}
        >
          {span.text}
        </Text>
      ))}
    </Text>
  );
}

export function Markdown({ source }: { source: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {parseMarkdown(source).map((block, index) => {
        const key = `${index}`;
        if (block.kind === "heading") return <Inline key={key} text={block.text} bold />;
        if (block.kind === "code") {
          return (
            <Text
              key={key}
              selectable
              style={[styles.code, { backgroundColor: colors.bgApp, color: colors.textPrimary }]}
            >
              {block.text}
            </Text>
          );
        }
        if (block.kind === "bullet") {
          return (
            <View key={key} style={{ flexDirection: "row", gap: 6 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 21 }}>
                {block.marker}
              </Text>
              <View style={{ flex: 1 }}>
                <Inline text={block.text} />
              </View>
            </View>
          );
        }
        return <Inline key={key} text={block.text} />;
      })}
    </View>
  );
}

type Decision = "confirm" | "cancel" | "undo";

export function ActionCard({
  action,
  data,
  onDecide,
}: {
  action: ChatAction;
  data: FinanceData;
  onDecide?: (decision: Decision) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const money = useMoney();
  const categoryName = useCategoryName();
  const [busy, setBusy] = useState(false);
  const names = useQuery(listGrowthNames, { ids: activityIds(action) });
  const summary = describeActivity(
    action,
    (id) => {
      const account = data.accountById.get(id);
      if (account) return account.name;
      const category = data.categoryById.get(id);
      return category ? categoryName(category) : names?.[id];
    },
    money.format,
  );
  const title = actionLabel(action.action, (key) =>
    key in en.sync.actions ? t(`sync.actions.${key as keyof typeof en.sync.actions}`) : null,
  );
  const decide = async (decision: Decision) => {
    if (!onDecide) return;
    tap();
    setBusy(true);
    try {
      await onDecide(decision);
    } catch {
      Alert.alert(t("assistant.undoFailed"), t("assistant.undoFailedBody"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.action, { backgroundColor: colors.bgApp, borderColor: colors.borderSubtle }]}>
      <View style={styles.between}>
        <Label weight="700" size={12} style={{ flex: 1 }}>
          {title}
        </Label>
        <Label tone={action.status === "failed" ? "danger" : "secondary"} size={11}>
          {t(`assistant.status.${action.status}`)}
        </Label>
      </View>
      {summary ? (
        <Label tone="secondary" size={12}>
          {summary}
        </Label>
      ) : null}
      {action.error ? (
        <Label tone="danger" size={11}>
          {action.error}
        </Label>
      ) : null}
      {onDecide && action.status === "pending" && (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void decide("confirm")}
            style={[styles.pill, { flex: 1, backgroundColor: colors.accentLime }]}
          >
            <Check size={13} color={colors.textOnAccent} strokeWidth={3} />
            <Text style={{ color: colors.textOnAccent, fontSize: 12, fontWeight: "700" }}>
              {t("assistant.confirm")}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void decide("cancel")}
            style={[styles.pill, { backgroundColor: colors.bgPill }]}
          >
            <Label tone="secondary" size={12} weight="600">
              {t("common.cancel")}
            </Label>
          </Pressable>
        </View>
      )}
      {onDecide && action.status === "applied" && action.changes.length > 0 && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          hitSlop={8}
          onPress={() => void decide("undo")}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" }}
        >
          <Undo2 size={12} color={colors.accentLimeInk} />
          <Label tone="accent" size={11} weight="600">
            {t("sync.undo")}
          </Label>
        </Pressable>
      )}
    </View>
  );
}

export function MessageView({
  message,
  image,
  data,
  onDecide,
  onLongPress,
}: {
  message: Pick<ChatMessage, "role" | "content" | "model" | "actions" | "hasImage">;
  image?: string;
  data: FinanceData;
  onDecide?: (action: ChatAction, decision: Decision) => Promise<void>;
  onLongPress?: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  if (message.role === "user") {
    return (
      <Pressable onLongPress={onLongPress} style={{ alignItems: "flex-end", gap: 6, paddingLeft: 48 }}>
        {image ? (
          <Image source={{ uri: image }} style={styles.image} accessibilityLabel={t("assistant.photo")} />
        ) : message.hasImage ? (
          <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
            <ImageIcon size={12} color={colors.textMuted} />
            <Label tone="muted" size={11}>
              {t("assistant.photo")}
            </Label>
          </View>
        ) : null}
        {message.content ? (
          <View style={[styles.user, { backgroundColor: colors.bgPill, borderColor: colors.borderSubtle }]}>
            <Label size={13} weight="500" style={{ lineHeight: 19 }}>
              {message.content}
            </Label>
          </View>
        ) : null}
      </Pressable>
    );
  }

  const pending = message.actions.some((action) => action.status === "pending");
  return (
    <View style={{ alignItems: "flex-start", gap: 4, paddingRight: 24 }}>
      <Pressable
        onLongPress={onLongPress}
        style={[
          styles.assistant,
          {
            backgroundColor: colors.bgCard,
            borderColor: pending ? `${colors.accentLime}52` : colors.borderSubtle,
            alignSelf: message.actions.length ? "stretch" : "flex-start",
          },
        ]}
      >
        {message.content ? <Markdown source={message.content} /> : null}
        {message.actions.map((action) => (
          <ActionCard
            key={action.id}
            action={action}
            data={data}
            onDecide={onDecide ? (decision) => onDecide(action, decision) : undefined}
          />
        ))}
      </Pressable>
      {message.model ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 6 }}>
          <Cpu size={9} color={colors.textMuted} />
          <Label tone="muted" size={10}>
            {message.model}
          </Label>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  user: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, borderWidth: 1 },
  assistant: { padding: 14, borderRadius: 22, borderWidth: 1, gap: 10, maxWidth: "100%" },
  image: { width: 200, height: 200, borderRadius: 16 },
  code: { fontFamily: mono, fontSize: 12, padding: 10, borderRadius: 10, overflow: "hidden" },
  action: { padding: 10, borderRadius: 14, borderWidth: 1, gap: 6 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
});
