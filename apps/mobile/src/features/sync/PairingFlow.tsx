import { MIN_BACKUP_PASSWORD, parsePairing, SyncError } from "@saporb/core";
import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { type PendingPairing, useSync } from "../../state/SyncProvider";
import { Button, Card, Field, Label, Section } from "../../ui/components";
import { GradientButton, Segmented } from "../../ui/controls";

export function useSyncError() {
  const { t } = useTranslation();
  return useCallback(
    (error: unknown) => {
      if (error instanceof SyncError) return t(`sync.errors.${error.code}`);
      return t("common.error");
    },
    [t],
  );
}

export function PairingFlow({ onboarding }: { onboarding?: boolean }) {
  const { t } = useTranslation();
  const sync = useSync();
  const describe = useSyncError();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [link, setLink] = useState("");
  const [pending, setPending] = useState<PendingPairing | null>(null);
  const [mode, setMode] = useState<"upload" | "download">("upload");
  const [security, setSecurity] = useState<"agents" | "encrypted">("agents");
  const [passphrase, setPassphrase] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);
  const leftover = useRef<PendingPairing | null>(null);
  const cancelRef = useRef(sync.cancelPairing);
  cancelRef.current = sync.cancelPairing;

  useEffect(
    () => () => {
      if (leftover.current) void cancelRef.current(leftover.current);
    },
    [],
  );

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

  const pair = (text: string) =>
    attempt(async () => {
      const pairing = parsePairing(text);
      const next = await sync.pair(pairing);
      if (onboarding && !next.status.initialized) {
        await sync.cancelPairing(next);
        setError(t("sync.emptyServer"));
        return;
      }
      leftover.current = next;
      setMode(next.status.initialized ? "download" : "upload");
      setPending(next);
    });

  const scan = async () => {
    const granted = permission?.granted || (await requestPermission()).granted;
    if (!granted) {
      setError(t("sync.cameraDenied"));
      return;
    }
    handled.current = false;
    setError(null);
    setScanning(true);
  };

  const needsNewKey = mode === "upload" && security === "encrypted";
  const needsKey = mode === "download" && Boolean(pending?.status.encryption);
  const ready = needsNewKey
    ? [...passphrase].length >= MIN_BACKUP_PASSWORD && passphrase === repeat
    : !needsKey || passphrase.length > 0;

  const connect = () =>
    attempt(async () => {
      if (!pending) return;
      leftover.current = null;
      try {
        await sync.connect(pending, { mode, passphrase: needsNewKey || needsKey ? passphrase : undefined });
      } catch (cause) {
        leftover.current = pending;
        throw cause;
      }
      if (!onboarding) router.back();
    });

  const confirm = () => {
    if (!pending?.status.initialized || onboarding) {
      void connect();
      return;
    }
    Alert.alert(
      t("backup.confirmTitle"),
      mode === "download" ? t("sync.confirmDownload") : t("sync.confirmUpload"),
      [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("backup.replace"), style: "destructive", onPress: () => void connect() },
      ],
    );
  };

  if (pending) {
    return (
      <View style={{ gap: 14 }}>
        <Card>
          <Label tone="secondary" size={12}>
            {t("sync.server")}
          </Label>
          <Label weight="600">{pending.connection.url}</Label>
        </Card>
        {pending.status.initialized && !onboarding && (
          <Section title={t("sync.whichData")}>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: "download", label: t("sync.useServer") },
                { value: "upload", label: t("sync.useDevice") },
              ]}
            />
          </Section>
        )}
        {mode === "upload" && (
          <Section title={t("sync.mode")}>
            <Segmented
              value={security}
              onChange={setSecurity}
              options={[
                { value: "agents", label: t("sync.modeAgents") },
                { value: "encrypted", label: t("sync.modeEncrypted") },
              ]}
            />
            <Label tone="secondary" size={12}>
              {security === "agents" ? t("sync.modeAgentsBody") : t("sync.modeEncryptedBody")}
            </Label>
          </Section>
        )}
        {(needsNewKey || needsKey) && (
          <Field
            value={passphrase}
            onChangeText={setPassphrase}
            placeholder={t("sync.passphrase")}
            accessibilityLabel={t("sync.passphrase")}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        )}
        {needsNewKey && (
          <>
            <Field
              value={repeat}
              onChangeText={setRepeat}
              placeholder={t("sync.repeatPassphrase")}
              accessibilityLabel={t("sync.repeatPassphrase")}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Label tone="secondary" size={12}>
              {t("sync.passphraseHint", { count: MIN_BACKUP_PASSWORD })}
            </Label>
          </>
        )}
        {error && <Label tone="danger">{error}</Label>}
        <GradientButton title={t("sync.connect")} disabled={!ready} loading={busy} onPress={confirm} />
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <Label tone="secondary">{onboarding ? t("sync.joinBody") : t("sync.setupBody")}</Label>
      {!onboarding && (
        <Card>
          <Label weight="600" selectable>
            bun run sync:deploy
          </Label>
        </Card>
      )}
      {scanning ? (
        <View style={{ height: 320, borderRadius: 20, overflow: "hidden" }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              if (handled.current) return;
              handled.current = true;
              setScanning(false);
              void pair(data);
            }}
          />
        </View>
      ) : (
        <GradientButton title={t("sync.scan")} loading={busy} onPress={() => void scan()} />
      )}
      <Section title={t("sync.pasteLink")}>
        <Field
          value={link}
          onChangeText={setLink}
          placeholder="saporb://pair?..."
          accessibilityLabel={t("sync.pasteLink")}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button
          variant="secondary"
          title={t("sync.continue")}
          disabled={!link.trim() || busy}
          onPress={() => void pair(link)}
        />
      </Section>
      {error && <Label tone="danger">{error}</Label>}
    </View>
  );
}
