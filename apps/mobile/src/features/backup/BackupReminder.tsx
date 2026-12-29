import { getDeviceSetting } from "@saporb/core";
import { router } from "expo-router";
import { CloudUpload } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApp, useProfile } from "../../state/AppProvider";
import { Card } from "../../ui/components";
import { SettingsRow } from "../settings/SettingsRow";
import { isBackupDue, parseTimestamp } from "./reminder";

export function BackupReminder() {
  const { t } = useTranslation();
  const { run, revision } = useApp();
  const profile = useProfile();
  const [due, setDue] = useState(false);
  const enabled = profile.storageMode === "backup";

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers reloads.
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    run(getDeviceSetting, { key: "last_backup_at" }).then(
      (value) => active && setDue(isBackupDue(parseTimestamp(value), profile.createdAt, Date.now())),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [enabled, run, revision, profile.createdAt]);

  if (!enabled || !due) return null;
  return (
    <Card>
      <SettingsRow
        icon={CloudUpload}
        title={t("backup.dueTitle")}
        detail={t("backup.dueBody")}
        onPress={() => router.push("/backup")}
      />
    </Card>
  );
}
