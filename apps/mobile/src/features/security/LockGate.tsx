import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppState, BackHandler, Image, Keyboard, Modal, Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Label } from "../../ui/components";
import { PinPad, usePinCheck } from "./PinPad";

const logo = require("../../../assets/logo.png");

export function useDelayLabel() {
  const { t } = useTranslation();
  return (delay: number) => {
    if (delay === 0) return t("lock.immediately");
    return delay < 60 ? t("lock.seconds", { value: delay }) : t("lock.minutes", { value: delay / 60 });
  };
}

function Overlay({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const content = <View style={{ flex: 1, backgroundColor: colors.bgApp }}>{children}</View>;
  if (Platform.OS === "ios") {
    return <FullWindowOverlay unstable_accessibilityContainerViewIsModal>{content}</FullWindowOverlay>;
  }
  return (
    <Modal
      visible
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => BackHandler.exitApp()}
    >
      {content}
    </Modal>
  );
}

/** Covers the app while it is locked or in the background. */
export function LockGate({ children }: { children: ReactNode }) {
  const { locked, covered, config } = useLock();
  const { colors } = useTheme();
  const hidden = config !== null && (locked || covered);

  useEffect(() => {
    if (locked) Keyboard.dismiss();
  }, [locked]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgApp }}>
      <View
        style={{ flex: 1, opacity: hidden ? 0 : 1 }}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
      {hidden && (
        <Overlay>
          {locked ? (
            <LockScreen />
          ) : (
            <View style={styles.cover}>
              <Image source={logo} style={styles.logo} />
            </View>
          )}
        </Overlay>
      )}
    </View>
  );
}

function LockScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const lock = useLock();
  const { check, blockedUntil } = usePinCheck();
  const delayLabel = useDelayLabel();
  const prompted = useRef(false);
  const prompting = useRef(false);

  const kind = lock.config?.biometrics ? lock.biometrics : null;
  const { unlockWithBiometrics } = lock;
  const unlock = useCallback(() => {
    if (prompting.current) return;
    prompting.current = true;
    void unlockWithBiometrics(t("lock.biometricPrompt"), t("common.cancel"))
      .catch(() => false)
      .finally(() => {
        prompting.current = false;
      });
  }, [unlockWithBiometrics, t]);

  useEffect(() => {
    if (!kind) return;
    const prompt = () => {
      if (prompted.current || AppState.currentState !== "active") return;
      prompted.current = true;
      unlock();
    };
    const timer = setTimeout(prompt, 300);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" && !prompting.current) prompted.current = false;
      else prompt();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [kind, unlock]);

  const delay = lock.config?.delay ?? 0;
  return (
    <View style={{ flex: 1, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}>
      <PinPad
        title={t("lock.lockedTitle")}
        subtitle={kind ? t("lock.lockedBodyBiometric") : t("lock.lockedBody")}
        onComplete={check}
        blockedUntil={blockedUntil}
        biometric={kind ? { kind, onPress: unlock } : undefined}
        footer={
          <View style={[styles.pill, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}>
            <Label tone="secondary" size={11} weight="500">
              {t("lock.footer", { delay: delayLabel(delay) })}
            </Label>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, alignItems: "center", justifyContent: "center" },
  logo: { width: 72, height: 72, borderRadius: 18, backgroundColor: "#151515" },
  pill: {
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
});
