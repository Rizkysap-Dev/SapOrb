import { router } from "expo-router";
import { ArrowLeft, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { IconButton } from "../../ui/controls";
import { notify, PinPad, usePinCheck } from "./PinPad";

export type PinMode = "enable" | "change" | "disable";

export function PinScreen({ mode }: { mode: PinMode }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const lock = useLock();
  const { check, blockedUntil } = usePinCheck();
  const [step, setStep] = useState<"verify" | "create" | "confirm">(
    lock.config || mode !== "enable" ? "verify" : "create",
  );
  const [first, setFirst] = useState("");

  const complete = async (pin: string): Promise<string | null> => {
    if (step === "verify") {
      const problem = await check(pin);
      if (problem) return problem;
      if (mode === "disable") {
        await lock.disable();
        router.back();
      } else {
        setStep("create");
      }
      return null;
    }
    if (step === "create") {
      setFirst(pin);
      setStep("confirm");
      return null;
    }
    if (pin !== first) {
      setFirst("");
      setStep("create");
      return t("lock.mismatch");
    }
    if (lock.config) await lock.updatePin(pin);
    else await lock.enable(pin);
    notify(true);
    router.back();
    return null;
  };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bgApp,
        paddingTop: Platform.OS === "ios" ? 16 : insets.top + 8,
        paddingBottom: insets.bottom + 16,
      }}
    >
      <PinPad
        header={
          <View style={{ paddingHorizontal: 20 }}>
            <IconButton icon={ArrowLeft} label={t("common.cancel")} onPress={() => router.back()} size={40} />
          </View>
        }
        icon={step === "confirm" ? ShieldCheck : undefined}
        title={t(`lock.${step}Title`)}
        subtitle={step === "verify" && mode === "disable" ? t("lock.disableBody") : t(`lock.${step}Body`)}
        onComplete={complete}
        blockedUntil={step === "verify" ? blockedUntil : 0}
      />
    </View>
  );
}
