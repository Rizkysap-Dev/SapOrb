import { LOCK_DELAYS } from "@saporb/core";
import { router } from "expo-router";
import { KeyRound, Lock, LockOpen, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLock } from "../../state/LockProvider";
import { Card, Chip, ChipRow, Label, Section } from "../../ui/components";
import { SettingsRow } from "../settings/SettingsRow";
import { useDelayLabel } from "./LockGate";
import { biometricIcon } from "./PinPad";
import type { PinMode } from "./PinScreen";

const open = (mode: PinMode) => router.push({ pathname: "/pin", params: { mode } });

export function SecuritySettings() {
  const { t } = useTranslation();
  const lock = useLock();
  const delayLabel = useDelayLabel();
  const [failed, setFailed] = useState(false);
  const attempt = (task: Promise<unknown>) => {
    setFailed(false);
    task.catch(() => setFailed(true));
  };
  const { config } = lock;

  return (
    <Section title={t("lock.section")}>
      <Card style={{ gap: 16 }}>
        {config ? (
          <>
            <SettingsRow icon={Lock} title={t("lock.lockNow")} onPress={lock.lockNow} />
            <SettingsRow icon={KeyRound} title={t("lock.changePin")} onPress={() => open("change")} />
            {lock.biometrics && (
              <SettingsRow
                icon={biometricIcon(lock.biometrics)}
                title={t("lock.biometrics")}
                toggle={{
                  value: config.biometrics,
                  onChange: (value) =>
                    attempt(lock.setBiometrics(value, t("lock.biometricPrompt"), t("common.cancel"))),
                }}
              />
            )}
            <SettingsRow icon={LockOpen} title={t("lock.disable")} danger onPress={() => open("disable")} />
          </>
        ) : (
          <SettingsRow
            icon={ShieldCheck}
            title={t("lock.enable")}
            detail={t("lock.enableBody")}
            onPress={() => open("enable")}
          />
        )}
      </Card>
      {config && (
        <>
          <Label tone="secondary" size={12} weight="600">
            {t("lock.delay")}
          </Label>
          <ChipRow>
            {LOCK_DELAYS.map((delay) => (
              <Chip
                key={delay}
                label={delayLabel(delay)}
                selected={config.delay === delay}
                onPress={() => attempt(lock.setDelay(delay))}
              />
            ))}
          </ChipRow>
        </>
      )}
      {failed && <Label tone="danger">{t("common.error")}</Label>}
    </Section>
  );
}
