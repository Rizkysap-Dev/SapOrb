import { LANGUAGES, MODULES } from "@saporb/contracts";
import { completeOnboarding } from "@saporb/core";
import { router } from "expo-router";
import { ArrowLeft, Check, CloudUpload, RefreshCw, Smartphone, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AI_PROVIDERS, type AiProvider } from "../../data/secrets";
import { setLanguage } from "../../i18n";
import { deviceDefaults } from "../../lib/device";
import { currencyOptions } from "../../lib/locale";
import { useApp } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Chip, ChipRow, Field, Label, Section, tap } from "../../ui/components";
import {
  canContinue,
  DEFAULT_MODULES,
  type OnboardingDraft,
  stepsFor,
  toggleModule,
  type WalletDraft,
  walletSuggestions,
  walletsFor,
} from "./draft";

const logo = require("../../../assets/logo.png");

export function OnboardingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const app = useApp();
  const defaults = useMemo(deviceDefaults, []);

  const [draft, setDraft] = useState<OnboardingDraft>({
    language: defaults.language,
    currency: defaults.currency,
    name: "",
    modules: DEFAULT_MODULES,
    wallets: [],
  });
  const [index, setIndex] = useState(0);
  const [storageMode, setStorageMode] = useState<"local" | "backup">("local");
  const [walletName, setWalletName] = useState("");
  const [provider, setProvider] = useState<AiProvider>("gemini");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const steps = stepsFor(draft.modules);
  const step = steps[index] ?? "welcome";
  const update = (changes: Partial<OnboardingDraft>) => setDraft((current) => ({ ...current, ...changes }));

  const addWallet = (wallet: WalletDraft) => {
    const name = wallet.name.trim();
    if (!name || draft.wallets.length >= 19) return;
    if (draft.wallets.some((item) => item.name.toLowerCase() === name.toLowerCase())) return;
    update({ wallets: [...draft.wallets, { ...wallet, name }] });
  };

  const finish = async (withKey: boolean) => {
    setSaving(true);
    setFailed(false);
    try {
      if (withKey && apiKey.trim()) await app.setAi({ provider, apiKey: apiKey.trim() });
      const profile = await app.run(completeOnboarding, {
        profile: {
          name: draft.name,
          language: draft.language,
          currency: draft.currency,
          timeZone: defaults.timeZone,
          modules: draft.modules,
          storageMode,
        },
        wallets: walletsFor(draft, t("onboarding.cash")),
      });
      app.setProfile(profile);
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  const storageOptions = [
    {
      mode: "local" as const,
      icon: Smartphone,
      title: t("onboarding.storageLocal"),
      body: t("onboarding.storageLocalBody"),
    },
    {
      mode: "backup" as const,
      icon: CloudUpload,
      title: t("onboarding.storageBackup"),
      body: t("onboarding.storageBackupBody"),
    },
    { mode: null, icon: RefreshCw, title: t("onboarding.storageSync"), body: t("common.comingSoon") },
  ];

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bgApp }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        {index > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
            onPress={() => {
              tap();
              setIndex(index - 1);
            }}
            style={[styles.back, { backgroundColor: colors.bgCard, borderColor: colors.borderSubtle }]}
          >
            <ArrowLeft size={18} color={colors.textPrimary} />
          </Pressable>
        ) : (
          <View style={{ width: 40 }} />
        )}
        <Label tone="secondary" size={12} weight="600">
          {t("onboarding.step", { current: index + 1, total: steps.length })}
        </Label>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {step === "welcome" && (
          <>
            <Image source={logo} style={styles.logo} accessibilityIgnoresInvertColors />
            <View style={{ gap: 8 }}>
              <Label size={28} weight="700">
                {t("onboarding.welcomeTitle")}
              </Label>
              <Label tone="secondary" size={15}>
                {t("onboarding.welcomeBody")}
              </Label>
            </View>
            <Section title={t("onboarding.language")}>
              <ChipRow>
                {LANGUAGES.map((language) => (
                  <Chip
                    key={language}
                    label={t(`languages.${language}`)}
                    selected={draft.language === language}
                    onPress={() => {
                      setLanguage(language);
                      update({ language });
                    }}
                  />
                ))}
              </ChipRow>
            </Section>
            <Section title={t("onboarding.currency")}>
              <ChipRow>
                {currencyOptions(defaults.currency).map((currency) => (
                  <Chip
                    key={currency}
                    label={currency}
                    selected={draft.currency === currency}
                    onPress={() => update({ currency })}
                  />
                ))}
              </ChipRow>
            </Section>
          </>
        )}

        {step === "profile" && (
          <>
            <Label size={24} weight="700">
              {t("onboarding.profileTitle")}
            </Label>
            <Field
              autoFocus
              value={draft.name}
              onChangeText={(name) => update({ name })}
              placeholder={t("onboarding.namePlaceholder")}
              accessibilityLabel={t("onboarding.namePlaceholder")}
              maxLength={60}
              autoComplete="name"
              returnKeyType="next"
              onSubmitEditing={() => canContinue(step, draft) && setIndex(index + 1)}
            />
          </>
        )}

        {step === "modules" && (
          <>
            <Heading title={t("onboarding.modulesTitle")} body={t("onboarding.modulesBody")} />
            <ChipRow>
              {MODULES.map((module) => (
                <Chip
                  key={module}
                  label={t(`modules.${module}`)}
                  selected={draft.modules.includes(module)}
                  onPress={() => update({ modules: toggleModule(draft.modules, module) })}
                />
              ))}
            </ChipRow>
          </>
        )}

        {step === "wallets" && (
          <>
            <Heading title={t("onboarding.walletsTitle")} body={t("onboarding.walletsBody")} />
            <Card>
              <Label weight="600">{t("onboarding.cash")}</Label>
              {draft.wallets.map((wallet) => (
                <View key={wallet.name} style={styles.row}>
                  <Label weight="600">{wallet.name}</Label>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("onboarding.removeWallet", { name: wallet.name })}
                    hitSlop={10}
                    onPress={() => update({ wallets: draft.wallets.filter((item) => item !== wallet) })}
                  >
                    <X size={18} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </Card>
            <ChipRow>
              {walletSuggestions(draft.currency)
                .filter((item) => !draft.wallets.some((wallet) => wallet.name === item.name))
                .map((item) => (
                  <Chip
                    key={item.name}
                    label={`+ ${item.name}`}
                    selected={false}
                    onPress={() => addWallet(item)}
                  />
                ))}
            </ChipRow>
            <Field
              value={walletName}
              onChangeText={setWalletName}
              placeholder={t("onboarding.walletPlaceholder")}
              accessibilityLabel={t("onboarding.walletPlaceholder")}
              maxLength={60}
            />
            <Button
              variant="secondary"
              title={t("onboarding.addWallet")}
              disabled={!walletName.trim()}
              onPress={() => {
                addWallet({ name: walletName, type: "bank" });
                setWalletName("");
              }}
            />
          </>
        )}

        {step === "storage" && (
          <>
            <Label size={24} weight="700">
              {t("onboarding.storageTitle")}
            </Label>
            {storageOptions.map(({ mode, icon: Icon, title, body }) => {
              const active = mode === storageMode;
              return (
                <Pressable
                  key={title}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, disabled: mode === null }}
                  disabled={mode === null}
                  onPress={() => {
                    if (!mode) return;
                    tap();
                    setStorageMode(mode);
                  }}
                >
                  <Card
                    style={[
                      styles.option,
                      active
                        ? { borderColor: colors.accentLimeInk }
                        : mode === null
                          ? { opacity: 0.5 }
                          : null,
                    ]}
                  >
                    <Icon size={22} color={active ? colors.accentLimeInk : colors.textSecondary} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <Label weight="700">{title}</Label>
                      <Label tone="secondary" size={13}>
                        {body}
                      </Label>
                    </View>
                    {active && <Check size={18} color={colors.accentLimeInk} />}
                  </Card>
                </Pressable>
              );
            })}
          </>
        )}

        {step === "ai" && (
          <>
            <Heading title={t("onboarding.aiTitle")} body={t("onboarding.aiBody")} />
            <Section title={t("onboarding.provider")}>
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
            </Section>
            <Field
              value={apiKey}
              onChangeText={setApiKey}
              placeholder={t("onboarding.apiKeyPlaceholder")}
              accessibilityLabel={t("onboarding.apiKeyPlaceholder")}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
          </>
        )}

        {failed && <Label tone="danger">{t("common.error")}</Label>}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {step === "ai" ? (
          <>
            <Button
              title={t("common.finish")}
              disabled={!apiKey.trim()}
              loading={saving}
              onPress={() => void finish(true)}
            />
            <Button
              variant="secondary"
              title={t("common.skip")}
              disabled={saving}
              onPress={() => void finish(false)}
            />
          </>
        ) : (
          <>
            <Button
              title={t("common.continue")}
              disabled={!canContinue(step, draft)}
              onPress={() => setIndex(index + 1)}
            />
            {step === "welcome" && (
              <Button
                variant="secondary"
                title={t("onboarding.restore")}
                onPress={() =>
                  router.push({ pathname: "/onboarding-restore", params: { language: draft.language } })
                }
              />
            )}
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function Heading({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ gap: 8 }}>
      <Label size={24} weight="700">
        {title}
      </Label>
      <Label tone="secondary" size={15}>
        {body}
      </Label>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    minHeight: 48,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { padding: 20, gap: 20 },
  logo: { width: 64, height: 64, borderRadius: 16, backgroundColor: "#151515" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  option: { flexDirection: "row", alignItems: "center" },
  footer: { paddingHorizontal: 20, paddingTop: 8, gap: 10 },
});
