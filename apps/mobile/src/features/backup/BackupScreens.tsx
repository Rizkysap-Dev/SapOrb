import type { Language } from "@saporb/contracts";
import {
  encryptBackup,
  exportBackup,
  exportEntriesCsv,
  getDeviceSetting,
  MIN_BACKUP_PASSWORD,
  serializeBackup,
  setDeviceSetting,
} from "@saporb/core";
import { router } from "expo-router";
import { BellRing, Download, FileSpreadsheet, RefreshCw, Upload } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { deviceCrypto } from "../../data/crypto";
import { shareFile } from "../../data/files";
import { localeFor } from "../../i18n";
import { deviceDefaults } from "../../lib/device";
import { useApp, useProfile, useQuery } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { Card, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, Segmented } from "../../ui/controls";
import { DEFAULT_MODULES } from "../onboarding/draft";
import { SettingsRow } from "../settings/SettingsRow";
import { RestoreFlow } from "./RestoreFlow";
import { exportName, parseTimestamp } from "./reminder";
import { useBackupError, useBackupLabels } from "./useBackupLabels";

export function BackupSettings() {
  const { t } = useTranslation();
  const app = useApp();
  const profile = useProfile();
  const { withoutLocking } = useLock();
  const labels = useBackupLabels();
  const lastBackup = parseTimestamp(useQuery(getDeviceSetting, { key: "last_backup_at" }));
  const [failed, setFailed] = useState(false);

  const attempt = (task: () => Promise<unknown>) => {
    setFailed(false);
    task().catch(() => setFailed(true));
  };

  const exportCsv = () =>
    attempt(async () => {
      const { csv, count } = await app.run(exportEntriesCsv, { labels: labels.csv });
      if (count === 0) {
        Alert.alert(t("backup.csvExport"), t("backup.csvEmpty"));
        return;
      }
      // The byte order mark lets spreadsheet apps detect UTF-8.
      await withoutLocking(() =>
        shareFile(exportName("saporb-transactions", "csv"), `\uFEFF${csv}`, {
          mimeType: "text/csv",
          UTI: "public.comma-separated-values-text",
        }),
      );
    });

  return (
    <Section title={t("backup.section")}>
      <Card style={{ gap: 16 }}>
        <SettingsRow
          icon={Upload}
          title={t("backup.create")}
          detail={
            lastBackup
              ? t("backup.lastBackup", {
                  date: new Intl.DateTimeFormat(localeFor(profile.language), { dateStyle: "medium" }).format(
                    lastBackup,
                  ),
                })
              : t("backup.never")
          }
          onPress={() => router.push("/backup")}
        />
        <SettingsRow
          icon={Download}
          title={t("backup.restoreTitle")}
          detail={t("backup.restoreDetail")}
          onPress={() => router.push("/restore")}
        />
        {profile.modules.includes("finance") && (
          <SettingsRow icon={FileSpreadsheet} title={t("backup.csvExport")} onPress={exportCsv} />
        )}
        {profile.storageMode !== "sync" && (
          <SettingsRow
            icon={BellRing}
            title={t("backup.reminder")}
            detail={t("backup.reminderDetail")}
            toggle={{
              value: profile.storageMode === "backup",
              onChange: (value) =>
                attempt(() => app.updateProfile({ storageMode: value ? "backup" : "local" })),
            }}
          />
        )}
      </Card>
      {failed && <Label tone="danger">{t("common.error")}</Label>}
    </Section>
  );
}

export function BackupScreen() {
  const { t } = useTranslation();
  const { run } = useApp();
  const { withoutLocking } = useLock();
  const describe = useBackupError();
  const [mode, setMode] = useState<"encrypted" | "plain">("encrypted");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const longEnough = [...password].length >= MIN_BACKUP_PASSWORD;
  const mismatch = repeat.length > 0 && repeat !== password;
  const ready = mode === "plain" || (longEnough && repeat === password);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const backup = await run(exportBackup, {});
      const contents =
        mode === "encrypted" ? await encryptBackup(deviceCrypto, backup, password) : serializeBackup(backup);
      await withoutLocking(() =>
        shareFile(exportName("saporb-backup", "json"), contents, {
          mimeType: "application/json",
          UTI: "public.json",
        }),
      );
      await run(setDeviceSetting, { key: "last_backup_at", value: String(backup.exportedAt) });
      router.back();
    } catch (cause) {
      setError(describe(cause));
      setBusy(false);
    }
  };

  return (
    <FormScreen
      title={t("backup.create")}
      footer={
        <GradientButton
          title={t("backup.save")}
          disabled={!ready}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Label tone="secondary">{t("backup.createBody")}</Label>
      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: "encrypted", label: t("backup.withPassword") },
          { value: "plain", label: t("backup.withoutPassword") },
        ]}
      />
      {mode === "encrypted" ? (
        <>
          <Field
            value={password}
            onChangeText={setPassword}
            placeholder={t("backup.password")}
            accessibilityLabel={t("backup.password")}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
          />
          <Field
            value={repeat}
            onChangeText={setRepeat}
            placeholder={t("backup.repeatPassword")}
            accessibilityLabel={t("backup.repeatPassword")}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="newPassword"
          />
          <Label tone={mismatch ? "danger" : "secondary"} size={12}>
            {mismatch
              ? t("backup.passwordMismatch")
              : t("backup.passwordHint", { count: MIN_BACKUP_PASSWORD })}
          </Label>
        </>
      ) : (
        <Label tone="danger" size={12}>
          {t("backup.plainWarning")}
        </Label>
      )}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}

export function RestoreScreen() {
  const { t } = useTranslation();
  return (
    <FormScreen title={t("backup.restoreTitle")}>
      <RestoreFlow />
    </FormScreen>
  );
}

export function OnboardingRestoreScreen({ language }: { language: Language }) {
  const { t } = useTranslation();
  return (
    <FormScreen title={t("backup.restoreTitle")}>
      <RestoreFlow onboarding={{ language, timeZone: deviceDefaults().timeZone, modules: DEFAULT_MODULES }} />
      <Card>
        <SettingsRow
          icon={RefreshCw}
          title={t("sync.join")}
          detail={t("sync.joinDetail")}
          onPress={() => router.replace("/onboarding-sync")}
        />
      </Card>
    </FormScreen>
  );
}
