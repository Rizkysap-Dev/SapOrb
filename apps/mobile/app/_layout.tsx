import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { FinanceAutomation } from "../src/features/finance/FinanceAutomation";
import { LockGate } from "../src/features/security/LockGate";
import { initI18n } from "../src/i18n";
import { deviceDefaults } from "../src/lib/device";
import { AppProvider, useApp } from "../src/state/AppProvider";
import { LockProvider } from "../src/state/LockProvider";
import { SyncProvider } from "../src/state/SyncProvider";
import { ThemeProvider, useTheme } from "../src/theme/ThemeProvider";
import { Button, Label } from "../src/ui/components";

void SplashScreen.preventAutoHideAsync();
const initialLanguage = deviceDefaults().language;
initI18n(initialLanguage);

export default function RootLayout() {
  return (
    <AppProvider fallbackLanguage={initialLanguage}>
      <ThemedRoot />
    </AppProvider>
  );
}

function ThemedRoot() {
  const { profile } = useApp();
  return (
    <ThemeProvider preference={profile?.theme ?? "dark"}>
      <RootNavigator />
    </ThemeProvider>
  );
}

function RootNavigator() {
  const { t } = useTranslation();
  const { status, error, profile, retry, initialLock } = useApp();
  const { colors, scheme } = useTheme();

  useEffect(() => {
    if (status !== "loading") void SplashScreen.hideAsync();
  }, [status]);

  if (status === "loading") return <View style={{ flex: 1, backgroundColor: colors.bgApp }} />;

  if (status === "error") {
    return (
      <View
        style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16, backgroundColor: colors.bgApp }}
      >
        <Label size={18} weight="700">
          {t("startup.failed")}
        </Label>
        <Label tone="secondary">{error}</Label>
        <Button title={t("common.retry")} onPress={retry} />
      </View>
    );
  }

  return (
    <LockProvider initial={initialLock}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <SyncProvider>
        <FinanceAutomation />
        <LockGate>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bgApp } }}>
            <Stack.Protected guard={profile !== null} redirectTo="onboarding">
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="transaction" options={{ presentation: "modal" }} />
              <Stack.Screen name="wallet" options={{ presentation: "modal" }} />
              <Stack.Screen name="budget" options={{ presentation: "modal" }} />
              <Stack.Screen name="limits" options={{ presentation: "modal" }} />
              <Stack.Screen name="categories" options={{ presentation: "modal" }} />
              <Stack.Screen name="asset" options={{ presentation: "modal" }} />
              <Stack.Screen name="asset-form" options={{ presentation: "modal" }} />
              <Stack.Screen name="move" options={{ presentation: "modal" }} />
              <Stack.Screen name="debts" options={{ presentation: "modal" }} />
              <Stack.Screen name="bills" options={{ presentation: "modal" }} />
              <Stack.Screen name="bill" options={{ presentation: "modal" }} />
              <Stack.Screen name="wealth" options={{ presentation: "modal" }} />
              <Stack.Screen name="pin" options={{ presentation: "modal" }} />
              <Stack.Screen name="backup" options={{ presentation: "modal" }} />
              <Stack.Screen name="restore" options={{ presentation: "modal" }} />
              <Stack.Screen name="sync" options={{ presentation: "modal" }} />
              <Stack.Screen name="agent" options={{ presentation: "modal" }} />
              <Stack.Screen name="ai-settings" options={{ presentation: "modal" }} />
              <Stack.Screen name="voice" options={{ presentation: "fullScreenModal", animation: "fade" }} />
              <Stack.Screen name="memory" options={{ presentation: "modal" }} />
              <Stack.Screen name="agenda-item" options={{ presentation: "modal" }} />
              <Stack.Screen name="templates" options={{ presentation: "modal" }} />
              <Stack.Screen name="plan" options={{ presentation: "modal" }} />
              <Stack.Screen name="plan-form" options={{ presentation: "modal" }} />
              <Stack.Screen name="plan-step" options={{ presentation: "modal" }} />
              <Stack.Screen name="note" options={{ presentation: "modal" }} />
              <Stack.Screen name="ai-plan" options={{ presentation: "modal" }} />
              <Stack.Screen name="focus" options={{ presentation: "modal" }} />
              <Stack.Screen name="search" options={{ presentation: "modal" }} />
            </Stack.Protected>
            <Stack.Protected guard={profile === null} redirectTo="(tabs)">
              <Stack.Screen name="onboarding" />
              <Stack.Screen name="onboarding-restore" options={{ presentation: "modal" }} />
              <Stack.Screen name="onboarding-sync" options={{ presentation: "modal" }} />
            </Stack.Protected>
          </Stack>
        </LockGate>
      </SyncProvider>
    </LockProvider>
  );
}
