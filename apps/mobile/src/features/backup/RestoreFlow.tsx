import type { Backup, EncryptedBackup, ProfileInput } from "@saporb/contracts";
import {
  decryptBackup,
  importPrototype,
  inspectBackup,
  PROTOTYPE_CURRENCY,
  type PrototypeBackup,
  restoreBackup,
  summarizeBackup,
  summarizePrototype,
} from "@saporb/core";
import { router } from "expo-router";
import { FileUp } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { deviceCrypto } from "../../data/crypto";
import { pickTextFile } from "../../data/files";
import { localeFor } from "../../i18n";
import { useApp } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Field, Label, Section } from "../../ui/components";
import { GradientButton } from "../../ui/controls";
import { useBackupError, useBackupLabels } from "./useBackupLabels";

type Stage =
  | { kind: "idle" }
  | { kind: "encrypted"; name: string; file: EncryptedBackup }
  | { kind: "backup"; name: string; backup: Backup }
  | { kind: "prototype"; name: string; backup: PrototypeBackup };

/** Picks a backup file, previews it, and restores or imports it. */
export function RestoreFlow({ onboarding }: { onboarding?: Omit<ProfileInput, "name" | "currency"> }) {
  const { t, i18n } = useTranslation();
  const app = useApp();
  const { withoutLocking } = useLock();
  const describe = useBackupError();
  const labels = useBackupLabels();
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [userName, setUserName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locale = localeFor(i18n.language === "id" ? "id" : "en");
  const date = (value: number) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(value);

  const attempt = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
  };

  const pick = () =>
    attempt(async () => {
      const picked = await withoutLocking(pickTextFile);
      if (!picked) return;
      setPassword("");
      const file = inspectBackup(picked.text);
      setStage({ ...file, name: picked.name });
    });

  const unlock = (name: string, file: EncryptedBackup) =>
    attempt(async () => {
      const backup = await decryptBackup(deviceCrypto, file, password);
      setPassword("");
      setStage({ kind: "backup", name, backup });
    });

  const apply = () =>
    attempt(async () => {
      if (stage.kind === "backup") {
        await app.replaceProfile(await app.run(restoreBackup, { backup: stage.backup }));
      } else if (stage.kind === "prototype") {
        const result = await app.run(importPrototype, {
          backup: stage.backup,
          labels: labels.prototype,
          profile: onboarding ? { ...onboarding, name: userName, currency: PROTOTYPE_CURRENCY } : undefined,
        });
        await app.replaceProfile(result.profile);
        if (result.skipped > 0) {
          Alert.alert(t("backup.importedTitle"), t("backup.skipped", { count: result.skipped }));
        }
      }
      if (!onboarding) router.back();
    });

  const confirm = () => {
    if (onboarding) {
      void apply();
      return;
    }
    Alert.alert(
      t("backup.confirmTitle"),
      stage.kind === "prototype" ? t("backup.confirmPrototype") : t("backup.confirmRestore"),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("backup.replace"), style: "destructive", onPress: () => void apply() },
      ],
    );
  };

  const reset = () => {
    setStage({ kind: "idle" });
    setPassword("");
    setError(null);
  };

  const currencyMismatch =
    stage.kind === "prototype" && app.profile !== null && app.profile.currency !== PROTOTYPE_CURRENCY;

  return (
    <View style={{ gap: 14 }}>
      {stage.kind === "idle" && (
        <>
          <Label tone="secondary">{t("backup.restoreBody")}</Label>
          <Button title={t("backup.chooseFile")} loading={busy} onPress={() => void pick()} />
        </>
      )}

      {stage.kind === "encrypted" && (
        <>
          <FileCard name={stage.name} detail={t("backup.encryptedFile")} />
          <Field
            autoFocus
            value={password}
            onChangeText={setPassword}
            placeholder={t("backup.password")}
            accessibilityLabel={t("backup.password")}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => password && void unlock(stage.name, stage.file)}
          />
          <GradientButton
            title={t("backup.open")}
            disabled={!password}
            loading={busy}
            onPress={() => void unlock(stage.name, stage.file)}
          />
        </>
      )}

      {stage.kind === "backup" && <BackupPreview name={stage.name} backup={stage.backup} date={date} />}

      {stage.kind === "prototype" && (
        <>
          <PrototypePreview name={stage.name} backup={stage.backup} date={date} />
          {onboarding && (
            <Section title={t("onboarding.profileTitle")}>
              <Field
                value={userName}
                onChangeText={setUserName}
                placeholder={t("onboarding.namePlaceholder")}
                accessibilityLabel={t("onboarding.namePlaceholder")}
                maxLength={60}
              />
            </Section>
          )}
          {currencyMismatch && (
            <Label tone="secondary" size={12}>
              {t("backup.currencyMismatch", { currency: app.profile?.currency ?? "" })}
            </Label>
          )}
        </>
      )}

      {error && (
        <Label tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Label>
      )}

      {(stage.kind === "backup" || stage.kind === "prototype") && (
        <GradientButton
          title={stage.kind === "prototype" ? t("backup.import") : t("backup.restore")}
          loading={busy}
          disabled={stage.kind === "prototype" && !!onboarding && !userName.trim()}
          onPress={confirm}
        />
      )}
      {stage.kind !== "idle" && (
        <Button variant="secondary" title={t("backup.chooseAnother")} disabled={busy} onPress={reset} />
      )}
    </View>
  );
}

function FileCard({ name, detail, rows = [] }: { name: string; detail: string; rows?: [string, string][] }) {
  const { colors } = useTheme();
  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
        <FileUp size={20} color={colors.accentLimeInk} />
        <View style={{ flex: 1, gap: 2 }}>
          <Label weight="600" numberOfLines={1}>
            {name}
          </Label>
          <Label tone="secondary" size={12}>
            {detail}
          </Label>
        </View>
      </View>
      {rows.map(([label, value]) => (
        <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <Label tone="secondary">{label}</Label>
          <Label weight="600">{value}</Label>
        </View>
      ))}
    </Card>
  );
}

function BackupPreview({
  name,
  backup,
  date,
}: {
  name: string;
  backup: Backup;
  date: (v: number) => string;
}) {
  const { t } = useTranslation();
  const summary = summarizeBackup(backup);
  return (
    <FileCard
      name={name}
      detail={t("backup.createdAt", { date: date(summary.exportedAt) })}
      rows={[
        [t("settings.name"), summary.name],
        [t("settings.currency"), summary.currency],
        [t("backup.accounts"), String(summary.accounts)],
        [t("backup.entries"), String(summary.entries)],
        [t("backup.budgets"), String(summary.budgets)],
      ]}
    />
  );
}

function PrototypePreview({
  name,
  backup,
  date,
}: {
  name: string;
  backup: PrototypeBackup;
  date: (v: number) => string;
}) {
  const { t } = useTranslation();
  const summary = summarizePrototype(backup);
  return (
    <>
      <FileCard
        name={name}
        detail={
          summary.exportedAt
            ? `SapDevNexus • ${t("backup.createdAt", { date: date(summary.exportedAt) })}`
            : "SapDevNexus"
        }
        rows={[
          [t("settings.currency"), PROTOTYPE_CURRENCY],
          [t("backup.accounts"), String(summary.accounts)],
          [t("backup.entries"), String(summary.entries)],
          [t("backup.budgets"), String(summary.budgets)],
          [t("backup.growth"), String(summary.growth)],
        ]}
      />
      {summary.preserved > 0 && (
        <Label tone="secondary" size={12}>
          {t("backup.preserved", { count: summary.preserved })}
        </Label>
      )}
    </>
  );
}
