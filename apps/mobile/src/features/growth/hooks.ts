import type { AppModule } from "@saporb/contracts";
import { AiError, dateKey, type Generator, getAssistantSettings } from "@saporb/core";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { aiClient } from "../../data/ai";
import { localeFor } from "../../i18n";
import { useApp, useProfile } from "../../state/AppProvider";
import { localDate } from "./helpers";

export function useToday(): string {
  const { timeZone } = useProfile();
  return dateKey(Date.now(), timeZone);
}

export function useDateFormat() {
  const locale = localeFor(useProfile().language);
  return useCallback(
    (
      key: string,
      options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
    ) => new Intl.DateTimeFormat(locale, options).format(localDate(key)),
    [locale],
  );
}

export function useDuration() {
  const { t } = useTranslation();
  return useCallback(
    (minutes: number) => {
      if (minutes < 60) return t("growth.minutes", { count: minutes });
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest ? t("growth.hoursMinutes", { hours, minutes: rest }) : t("growth.hours", { count: hours });
    },
    [t],
  );
}

/** Runs a quick change and reports failures in an alert. */
export function useQuickAction() {
  const { t } = useTranslation();
  return useCallback(
    (task: () => Promise<unknown>) => {
      task().catch(() => Alert.alert(t("common.error")));
    },
    [t],
  );
}

export function useConfirmDelete() {
  const { t } = useTranslation();
  return useCallback(
    (name: string, onConfirm: () => void) =>
      Alert.alert(t("growth.deleteTitle"), t("growth.deleteBody", { name }), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("common.delete"), style: "destructive", onPress: onConfirm },
      ]),
    [t],
  );
}

/** Opens the assistant with a prepared question about an item. */
export function useAskAssistant() {
  const { t } = useTranslation();
  const { run } = useApp();
  const profile = useProfile();
  return useCallback(
    async (module: AppModule, prompt: string, about?: string) => {
      const settings = await run(getAssistantSettings, {});
      if ((settings.permissions[module] ?? "none") === "none") {
        Alert.alert(
          t("growth.noAccessTitle", { name: profile.assistantName }),
          t("growth.noAccessBody", { module: t(`modules.${module}`) }),
          [
            { text: t("common.cancel"), style: "cancel" },
            { text: t("assistant.settings"), onPress: () => router.push("/ai-settings") },
          ],
        );
        return;
      }
      if (router.canDismiss()) router.dismissAll();
      router.navigate({
        pathname: "/assistant",
        params: { prompt, about: about ?? "", at: String(Date.now()) },
      });
    },
    [run, t, profile.assistantName],
  );
}

/** Runs one-off AI requests and tracks their state. */
export function useGenerator() {
  const { t } = useTranslation();
  const { ai } = useApp();
  const profile = useProfile();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const generate = async <T>(task: (generator: Generator) => Promise<T>): Promise<T | null> => {
    if (!ai?.model) {
      router.push("/ai-settings");
      return null;
    }
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError(null);
    try {
      const result = await task({ client: aiClient(ai), model: ai.model, profile, signal: abort.signal });
      return abort.signal.aborted ? null : result;
    } catch (cause) {
      if (!abort.signal.aborted) {
        setError(t(`assistant.errors.${cause instanceof AiError ? cause.code : "unknown"}`));
      }
      return null;
    } finally {
      if (controller.current === abort) setBusy(false);
    }
  };

  return { ready: Boolean(ai?.model), busy, error, generate };
}
