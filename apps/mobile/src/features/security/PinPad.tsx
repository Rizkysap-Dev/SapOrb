import { PIN_LENGTH, type PinResult, remainingCooldown } from "@saporb/core";
import * as Haptics from "expo-haptics";
import { Delete, Fingerprint, Lock, type LucideIcon, ScanFace, ShieldAlert } from "lucide-react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import type { BiometricKind } from "../../data/lock";
import { useLock } from "../../state/LockProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Label, tap } from "../../ui/components";

const ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
];
const DOTS = Array.from({ length: PIN_LENGTH }, (_, index) => index);

export const notify = (ok: boolean) =>
  void Haptics.notificationAsync(
    ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
  ).catch(() => undefined);

export const biometricIcon = (kind: BiometricKind) => (kind === "face" ? ScanFace : Fingerprint);

/**
 * Six-digit PIN entry. `onComplete` returns an error message, or null when the PIN was accepted.
 */
export function PinPad({
  title,
  subtitle,
  icon: Icon = Lock,
  onComplete,
  biometric,
  blockedUntil = 0,
  header,
  footer,
}: {
  title: string;
  subtitle: string;
  icon?: LucideIcon;
  onComplete: (pin: string) => Promise<string | null>;
  biometric?: { kind: BiometricKind; onPress: () => void };
  blockedUntil?: number;
  header?: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const entered = useRef("");
  const pending = useRef(false);
  const shake = useRef(new Animated.Value(0)).current;

  const wait = Math.max(0, Math.ceil((blockedUntil - now) / 1000));
  useEffect(() => {
    setNow(Date.now());
    if (blockedUntil <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (blockedUntil <= Date.now()) {
        clearInterval(timer);
        setError(null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [blockedUntil]);

  const update = (value: string) => {
    entered.current = value;
    setPin(value);
  };

  const fail = (message: string) => {
    notify(false);
    setError(message);
    update("");
    Animated.sequence(
      [-10, 10, -6, 0].map((toValue) =>
        Animated.timing(shake, { toValue, duration: 50, useNativeDriver: true }),
      ),
    ).start();
  };

  const press = async (digit: string) => {
    if (pending.current || wait > 0 || entered.current.length >= PIN_LENGTH) return;
    tap();
    setError(null);
    const next = entered.current + digit;
    update(next);
    if (next.length < PIN_LENGTH) return;
    pending.current = true;
    setBusy(true);
    try {
      const message = await onComplete(next);
      if (message) fail(message);
      else update("");
    } catch {
      fail(t("common.error"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const remove = () => {
    if (pending.current || !entered.current) return;
    tap();
    update(entered.current.slice(0, -1));
  };

  const message = wait > 0 ? t("lock.cooldown", { seconds: wait }) : error;
  const Badge = message ? ShieldAlert : Icon;
  const BiometricIcon = biometric ? biometricIcon(biometric.kind) : null;

  const key = (digit: string) => (
    <Pressable
      key={digit}
      accessibilityRole="button"
      accessibilityLabel={digit}
      disabled={busy || wait > 0}
      onPress={() => void press(digit)}
      style={({ pressed }) => [
        styles.key,
        {
          backgroundColor: pressed ? colors.accentLimeDark : colors.bgCard,
          borderColor: colors.borderSubtle,
          transform: [{ scale: pressed ? 0.94 : 1 }],
          opacity: wait > 0 ? 0.4 : 1,
        },
      ]}
    >
      <Text style={{ color: colors.textPrimary, fontSize: 20, fontWeight: "700" }}>{digit}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.bgApp }]}>
      {header}
      <View style={{ flex: 1, minHeight: 16 }} />
      <View style={styles.heading}>
        <View
          style={[
            styles.badge,
            {
              backgroundColor: message ? `${colors.accentCoral}24` : colors.accentLimeDark,
              borderColor: message ? `${colors.accentCoral}59` : `${colors.accentLime}59`,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator color={colors.accentLimeInk} />
          ) : (
            <Badge size={26} color={message ? colors.accentCoral : colors.accentLimeInk} />
          )}
        </View>
        <Label size={20} weight="700" style={{ textAlign: "center" }}>
          {title}
        </Label>
        <Label
          accessibilityLiveRegion="polite"
          tone={message ? "danger" : "secondary"}
          size={12}
          weight={message ? "500" : "400"}
          style={{ textAlign: "center", paddingHorizontal: 32 }}
        >
          {message ?? subtitle}
        </Label>
      </View>

      <Animated.View
        accessible
        accessibilityLabel={t("lock.progress", { filled: pin.length, total: PIN_LENGTH })}
        style={[styles.dots, { transform: [{ translateX: shake }] }]}
      >
        {DOTS.map((index) => {
          const filled = index < pin.length;
          const color = message ? colors.accentCoral : filled ? colors.accentLime : colors.bgCard;
          return (
            <View
              key={index}
              style={[
                styles.dot,
                { backgroundColor: color, borderColor: message || filled ? color : colors.borderSubtle },
              ]}
            />
          );
        })}
      </Animated.View>

      <View style={{ flex: 1, minHeight: 20 }} />
      <View style={styles.pad}>
        {ROWS.map((row) => (
          <View key={row.join("")} style={styles.row}>
            {row.map(key)}
          </View>
        ))}
        <View style={styles.row}>
          {biometric && BiometricIcon ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("lock.useBiometrics")}
              onPress={() => {
                tap();
                biometric.onPress();
              }}
              style={({ pressed }) => [
                styles.key,
                {
                  backgroundColor: colors.accentMintDark,
                  borderColor: `${colors.accentMint}38`,
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                },
              ]}
            >
              <BiometricIcon size={22} color={colors.accentMint} />
            </Pressable>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {key("0")}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("lock.deleteDigit")}
            onPress={remove}
            style={({ pressed }) => [
              styles.key,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.borderSubtle,
                transform: [{ scale: pressed ? 0.94 : 1 }],
              },
            ]}
          >
            <Delete size={20} color={colors.textPrimary} />
          </Pressable>
        </View>
      </View>
      <View style={{ flex: 0.6, minHeight: 16 }} />
      {footer}
    </View>
  );
}

/** Verifies the current PIN and turns failures into a message. */
export function usePinCheck() {
  const { t } = useTranslation();
  const lock = useLock();
  const blockedUntil =
    lock.config && remainingCooldown(lock.config, Date.now()) > 0 ? lock.config.lockedUntil : 0;
  const check = async (pin: string): Promise<string | null> => {
    const result: PinResult = await lock.check(pin);
    if (result.ok) {
      notify(true);
      return null;
    }
    return result.attemptsLeft > 0
      ? t("lock.wrongPin", { count: result.attemptsLeft })
      : t("lock.cooldown", { seconds: Math.ceil(result.cooldown / 1000) });
  };
  return { check, blockedUntil };
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  heading: { alignItems: "center", gap: 10 },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  dots: { flexDirection: "row", justifyContent: "center", gap: 14, marginTop: 28 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5 },
  pad: { gap: 12, paddingHorizontal: 26 },
  row: { flexDirection: "row", gap: 12 },
  key: {
    flex: 1,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
