import { type AssistantSettings, PERMISSION_LEVELS } from "@saporb/contracts";
import {
  AiError,
  type AiModel,
  assistantModules,
  getAssistantSettings,
  normalizeBaseUrl,
  setAssistantSettings,
} from "@saporb/core";
import { router } from "expo-router";
import { Brain, ChevronDown, ShieldCheck } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";
import { aiClient } from "../../data/ai";
import { getActions } from "../../data/database";
import { AI_PROVIDERS, type AiCredentials, type AiProvider, providerLabel } from "../../data/secrets";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Chip, ChipRow, Field, Label, Section } from "../../ui/components";
import { FormScreen, PickerSheet, Segmented } from "../../ui/controls";
import { SettingsRow } from "../settings/SettingsRow";

export function AiSettingsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const app = useApp();
  const profile = useProfile();
  const settings = useQuery(getAssistantSettings, {});
  const [provider, setProvider] = useState<AiProvider>(app.ai?.provider ?? "gemini");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(app.ai?.baseUrl ?? "");
  const [models, setModels] = useState<AiModel[]>([]);
  const [model, setModel] = useState(app.ai?.model ?? "");
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modules, setModules] = useState<ReturnType<typeof assistantModules>>([]);
  const [instructions, setInstructions] = useState<string | null>(null);

  useEffect(() => {
    void getActions().then((runner) => setModules(assistantModules(runner)));
  }, []);

  const describe = (cause: unknown) =>
    cause instanceof AiError ? `${t(`assistant.errors.${cause.code}`)} ${cause.message}` : t("common.error");

  const loadModels = async (credentials: AiCredentials) => {
    setBusy(true);
    setError(null);
    try {
      const list = await aiClient(credentials).listModels();
      setModels(list);
      return list;
    } catch (cause) {
      setModels([]);
      setError(describe(cause));
      return null;
    } finally {
      setBusy(false);
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads models once for the saved key.
  useEffect(() => {
    if (app.ai) void loadModels(app.ai);
  }, []);

  const connect = async () => {
    setError(null);
    let credentials: AiCredentials;
    try {
      credentials = {
        provider,
        apiKey: apiKey.trim(),
        ...(provider === "custom" ? { baseUrl: normalizeBaseUrl(baseUrl) } : {}),
      };
    } catch (cause) {
      setError(describe(cause));
      return;
    }
    setBusy(true);
    try {
      const list = await aiClient(credentials).listModels();
      setModels(list);
      const ordered = provider !== "openrouter" && provider !== "custom";
      const next = { ...credentials, model: ordered || list.length === 1 ? list[0]?.id : undefined };
      setModel(next.model ?? "");
      await app.setAi(next);
      setApiKey("");
    } catch (cause) {
      if (cause instanceof AiError && cause.code === "auth") {
        setError(describe(cause));
        return;
      }
      // Some compatible servers do not list models, so the user can type one.
      if (provider === "custom") {
        await app.setAi(credentials);
        setApiKey("");
      }
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const pendingModel = useRef({ model, ai: app.ai, setAi: app.setAi });
  pendingModel.current = { model, ai: app.ai, setAi: app.setAi };
  useEffect(
    () => () => {
      const { model: value, ai, setAi } = pendingModel.current;
      const next = value.trim();
      if (ai && next && next !== ai.model) void setAi({ ...ai, model: next });
    },
    [],
  );

  const saveModel = async (value: string) => {
    const next = value.trim();
    setModel(next);
    if (app.ai && next && next !== app.ai.model) await app.setAi({ ...app.ai, model: next });
  };

  const saveSettings = (changes: Partial<AssistantSettings>) => {
    if (!settings) return;
    setAssistant(changes).catch(() => setError(t("common.error")));
  };
  const setAssistant = (changes: Partial<AssistantSettings>) =>
    app.run(setAssistantSettings, { ...(settings as AssistantSettings), ...changes });

  const canConnect = provider === "custom" ? baseUrl.trim().length > 0 : apiKey.trim().length > 0;

  return (
    <FormScreen title={t("assistant.settings")}>
      <Section title={t("settings.ai")}>
        {app.ai ? (
          <Card>
            <Label weight="600">
              {providerLabel(app.ai.provider)} • {t("settings.keySaved")}
            </Label>
            {app.ai.baseUrl ? (
              <Label tone="secondary" size={12}>
                {app.ai.baseUrl}
              </Label>
            ) : null}
            <Button
              variant="secondary"
              title={t("settings.removeKey")}
              onPress={() => {
                setModels([]);
                setModel("");
                void app.setAi(null);
              }}
            />
          </Card>
        ) : (
          <>
            <ChipRow>
              {AI_PROVIDERS.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  selected={provider === item.id}
                  onPress={() => setProvider(item.id)}
                />
              ))}
            </ChipRow>
            {provider === "custom" && (
              <Field
                value={baseUrl}
                onChangeText={setBaseUrl}
                placeholder="https://example.com/v1"
                accessibilityLabel={t("assistant.baseUrl")}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            )}
            <Field
              value={apiKey}
              onChangeText={setApiKey}
              placeholder={t("onboarding.apiKeyPlaceholder")}
              accessibilityLabel={t("onboarding.apiKeyPlaceholder")}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Button
              title={t("assistant.connect")}
              disabled={!canConnect}
              loading={busy}
              onPress={() => void connect()}
            />
          </>
        )}
      </Section>

      {error && (
        <Label tone="danger" size={12}>
          {error}
        </Label>
      )}

      {app.ai && (
        <Section title={t("assistant.model")}>
          {models.length > 0 && (
            <Pressable accessibilityRole="button" onPress={() => setPicking(true)}>
              <Card style={{ flexDirection: "row", alignItems: "center" }}>
                <Label weight="600" style={{ flex: 1 }} numberOfLines={1}>
                  {models.find((item) => item.id === app.ai?.model)?.label ??
                    app.ai.model ??
                    t("assistant.chooseModel")}
                </Label>
                <ChevronDown size={16} color={colors.textSecondary} />
              </Card>
            </Pressable>
          )}
          <Field
            value={model}
            onChangeText={setModel}
            onBlur={() => void saveModel(model)}
            onSubmitEditing={() => void saveModel(model)}
            placeholder={t("assistant.modelPlaceholder")}
            accessibilityLabel={t("assistant.modelPlaceholder")}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {models.length === 0 && (
            <Button
              variant="secondary"
              title={t("assistant.loadModels")}
              loading={busy}
              onPress={() => app.ai && void loadModels(app.ai)}
            />
          )}
        </Section>
      )}

      {settings && (
        <>
          {modules
            .filter((module) => profile.modules.includes(module))
            .map((module) => (
              <Section key={module} title={t("assistant.access", { module: t(`modules.${module}`) })}>
                <Segmented
                  value={settings.permissions[module] ?? "none"}
                  onChange={(level) =>
                    saveSettings({ permissions: { ...settings.permissions, [module]: level } })
                  }
                  options={PERMISSION_LEVELS.map((value) => ({ value, label: t(`sync.levels.${value}`) }))}
                />
              </Section>
            ))}
          <Card>
            <SettingsRow
              icon={ShieldCheck}
              title={t("assistant.confirmAll")}
              detail={t("assistant.confirmAllBody")}
              toggle={{ value: settings.confirmAll, onChange: (confirmAll) => saveSettings({ confirmAll }) }}
            />
            <SettingsRow
              icon={Brain}
              title={t("voice.memory")}
              detail={t("voice.memoryDetail")}
              onPress={() => router.push("/memory")}
            />
          </Card>
          <Section title={t("assistant.instructions")}>
            <Field
              value={instructions ?? settings.instructions}
              onChangeText={setInstructions}
              onBlur={() => {
                if (instructions !== null) saveSettings({ instructions: instructions.trim() });
              }}
              placeholder={t("assistant.instructionsPlaceholder")}
              accessibilityLabel={t("assistant.instructions")}
              multiline
              maxLength={2000}
              style={{ minHeight: 90, paddingTop: 14, textAlignVertical: "top" }}
            />
          </Section>
        </>
      )}

      <PickerSheet
        visible={picking}
        title={t("assistant.model")}
        value={app.ai?.model ?? null}
        options={models.map((item) => ({ value: item.id, label: item.label }))}
        onSelect={(value) => void saveModel(value)}
        onClose={() => setPicking(false)}
      />
    </FormScreen>
  );
}
