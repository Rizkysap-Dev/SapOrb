import { LANGUAGES, MODULES, THEMES } from "@saporb/contracts";
import { type ActionInput, createWallet, listAccounts, type updateProfile } from "@saporb/core";
import { router } from "expo-router";
import { Sparkles } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { providerLabel } from "../../data/secrets";
import { useApp, useProfile } from "../../state/AppProvider";
import { Card, Chip, ChipRow, Field, Label, Screen, Section } from "../../ui/components";
import { BackupSettings } from "../backup/BackupScreens";
import { toggleModule } from "../onboarding/draft";
import { SecuritySettings } from "../security/SecuritySettings";
import { SyncSettings } from "../sync/SyncScreen";
import { SettingsRow } from "./SettingsRow";

export function SettingsScreen() {
  const { t } = useTranslation();
  const app = useApp();
  const profile = useProfile();
  const [name, setName] = useState(profile.name);
  const [assistantName, setAssistantName] = useState(profile.assistantName);
  const [failed, setFailed] = useState(false);

  const attempt = async (task: () => Promise<void>) => {
    setFailed(false);
    try {
      await task();
    } catch {
      setFailed(true);
    }
  };
  const save = (changes: ActionInput<typeof updateProfile>) => attempt(() => app.updateProfile(changes));

  const commitName = () => {
    if (name.trim() && name.trim() !== profile.name) void save({ name });
    else setName(profile.name);
  };
  const commitAssistant = () => {
    if (assistantName.trim() && assistantName.trim() !== profile.assistantName) void save({ assistantName });
    else setAssistantName(profile.assistantName);
  };

  return (
    <Screen>
      <Label size={24} weight="700">
        {t("settings.title")}
      </Label>
      {failed && <Label tone="danger">{t("common.error")}</Label>}

      <Section title={t("settings.profile")}>
        <Field
          value={name}
          onChangeText={setName}
          onBlur={commitName}
          accessibilityLabel={t("settings.name")}
          placeholder={t("settings.name")}
          maxLength={60}
        />
        <Label tone="secondary" size={12} weight="600">
          {t("settings.assistantName")}
        </Label>
        <Field
          value={assistantName}
          onChangeText={setAssistantName}
          onBlur={commitAssistant}
          accessibilityLabel={t("settings.assistantName")}
          maxLength={30}
        />
      </Section>

      <Section title={t("settings.language")}>
        <ChipRow>
          {LANGUAGES.map((language) => (
            <Chip
              key={language}
              label={t(`languages.${language}`)}
              selected={profile.language === language}
              onPress={() => void save({ language })}
            />
          ))}
        </ChipRow>
      </Section>

      <Section title={t("settings.theme")}>
        <ChipRow>
          {THEMES.map((theme) => (
            <Chip
              key={theme}
              label={t(`themes.${theme}`)}
              selected={profile.theme === theme}
              onPress={() => void save({ theme })}
            />
          ))}
        </ChipRow>
      </Section>

      <Section title={t("settings.currency")}>
        <Card>
          <Label weight="600">{profile.currency}</Label>
        </Card>
      </Section>

      <Section title={t("settings.modules")}>
        <ChipRow>
          {MODULES.map((module) => (
            <Chip
              key={module}
              label={t(`modules.${module}`)}
              selected={profile.modules.includes(module)}
              onPress={() => {
                const modules = toggleModule(profile.modules, module);
                if (modules.length === 0) return;
                void attempt(async () => {
                  if (module === "finance" && modules.includes("finance")) {
                    const accounts = await app.run(listAccounts, { includeArchived: true });
                    if (!accounts.some((account) => account.kind === "wallet")) {
                      await app.run(createWallet, { name: t("onboarding.cash"), type: "cash" });
                    }
                  }
                  await app.updateProfile({ modules });
                });
              }}
            />
          ))}
        </ChipRow>
      </Section>

      <SecuritySettings />
      <BackupSettings />
      <SyncSettings />

      <Section title={t("settings.ai")}>
        <Card>
          <SettingsRow
            icon={Sparkles}
            title={profile.assistantName}
            detail={
              app.ai
                ? `${providerLabel(app.ai.provider)} • ${app.ai.model ?? t("assistant.chooseModel")}`
                : t("assistant.notConnected")
            }
            onPress={() => router.push("/ai-settings")}
          />
        </Card>
      </Section>
    </Screen>
  );
}
