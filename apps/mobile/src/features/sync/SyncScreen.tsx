import type { Agent, AgentActivity, SyncDevice } from "@saporb/contracts";
import { encodePairing, listGrowthNames, type SyncApi } from "@saporb/core";
import { setStringAsync } from "expo-clipboard";
import { router, useFocusEffect } from "expo-router";
import { Bot, Copy, Plus, RefreshCw, Smartphone, Unplug } from "lucide-react-native";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, View } from "react-native";
import { localeFor } from "../../i18n";
import en from "../../i18n/locales/en.json";
import { useProfile, useQuery } from "../../state/AppProvider";
import { useSync } from "../../state/SyncProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Label, Section, tap } from "../../ui/components";
import { FormScreen, IconButton } from "../../ui/controls";
import { useMoney } from "../../ui/Money";
import { type FinanceData, useCategoryName, useFinanceData } from "../finance/hooks";
import { SettingsRow } from "../settings/SettingsRow";
import { AGENT_MODULES, actionLabel, activityIds, describeActivity } from "./helpers";
import { PairingFlow, useSyncError } from "./PairingFlow";

type ActionKey = keyof typeof en.sync.actions;

export function SyncSettings() {
  const { t } = useTranslation();
  const sync = useSync();
  const detail = !sync.connection
    ? t("sync.off")
    : sync.pendingApprovals > 0
      ? t("sync.approvals", { count: sync.pendingApprovals })
      : sync.error
        ? t(`sync.errors.${sync.error}`)
        : t("sync.on");
  return (
    <Section title={t("sync.section")}>
      <Card>
        <SettingsRow
          icon={RefreshCw}
          title={t("sync.title")}
          detail={detail}
          onPress={() => router.push("/sync")}
        />
      </Card>
    </Section>
  );
}

export function ApprovalNotice() {
  const { t } = useTranslation();
  const { pendingApprovals } = useSync();
  if (pendingApprovals === 0) return null;
  return (
    <Card>
      <SettingsRow
        icon={Bot}
        title={t("sync.approvals", { count: pendingApprovals })}
        detail={t("sync.approvalsBody")}
        onPress={() => router.push("/sync")}
      />
    </Card>
  );
}

export function SyncScreen() {
  const { t } = useTranslation();
  const { api } = useSync();
  return <FormScreen title={t("sync.title")}>{api ? <Connected api={api} /> : <PairingFlow />}</FormScreen>;
}

export function OnboardingSyncScreen() {
  const { t } = useTranslation();
  return (
    <FormScreen title={t("sync.join")}>
      <PairingFlow onboarding />
    </FormScreen>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <SettingsRow
      icon={Copy}
      title={copied ? t("sync.copied") : label}
      onPress={() => {
        void setStringAsync(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    />
  );
}

function Connected({ api }: { api: SyncApi }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const sync = useSync();
  const profile = useProfile();
  const describe = useSyncError();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [devices, setDevices] = useState<SyncDevice[]>([]);
  const [activity, setActivity] = useState<AgentActivity[]>([]);
  const [pairing, setPairing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const encrypted = Boolean(sync.connection?.key);
  const { setPendingApprovals } = sync;
  const data = useFinanceData();

  const load = useCallback(async () => {
    try {
      const [nextAgents, nextDevices, nextActivity] = await Promise.all([
        api.agents(),
        api.devices(),
        api.activity(),
      ]);
      setAgents(nextAgents);
      setDevices(nextDevices);
      setActivity(nextActivity);
      setPendingApprovals(nextActivity.filter((item) => item.status === "pending").length);
      setError(null);
    } catch (cause) {
      setError(describe(cause));
    }
  }, [api, describe, setPendingApprovals]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const act = async (task: () => Promise<unknown>) => {
    setError(null);
    try {
      await task();
      await load();
    } catch (cause) {
      setError(describe(cause));
    }
  };

  const resolve = (id: string, decision: "approve" | "reject" | "undo") =>
    act(async () => {
      const result = await api.resolveActivity(id, decision);
      await sync.syncNow();
      if (result.status === "failed") Alert.alert(t("sync.failedTitle"), result.error ?? t("common.error"));
    });

  const format = new Intl.DateTimeFormat(localeFor(profile.language), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const pending = activity.filter((item) => item.status === "pending");
  const history = activity.filter((item) => item.status !== "pending").slice(0, 20);

  return (
    <>
      <Card>
        <Label weight="700">{encrypted ? t("sync.modeEncrypted") : t("sync.modeAgents")}</Label>
        <Label tone="secondary" size={12} selectable>
          {sync.connection?.url}
        </Label>
        <Label tone={sync.error ? "danger" : "secondary"} size={12}>
          {sync.error
            ? t(`sync.errors.${sync.error}`)
            : sync.lastSyncAt
              ? t("sync.lastSync", { date: format.format(sync.lastSyncAt) })
              : ""}
        </Label>
        <Button
          title={t("sync.syncNow")}
          loading={sync.syncing}
          onPress={() => void sync.syncNow().then(load)}
        />
      </Card>
      {error && <Label tone="danger">{error}</Label>}

      {pending.length > 0 && (
        <Section title={t("sync.inbox")}>
          {pending.map((item) => (
            <ActivityCard key={item.id} item={item} data={data} onResolve={resolve} />
          ))}
        </Section>
      )}

      {!encrypted && (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Label tone="secondary" size={12} weight="600">
              {t("sync.agents")}
            </Label>
            <IconButton
              icon={Plus}
              label={t("sync.addAgent")}
              onPress={() => router.push("/agent")}
              size={32}
            />
          </View>
          <Card style={{ gap: 16 }}>
            {agents.length === 0 && <Label tone="secondary">{t("sync.noAgents")}</Label>}
            {agents.map((agent) => (
              <SettingsRow
                key={agent.id}
                icon={Bot}
                title={agent.name}
                detail={[
                  ...AGENT_MODULES.filter((module) => (agent.permissions[module] ?? "none") !== "none").map(
                    (module) =>
                      `${t(`modules.${module}`)}: ${t(`sync.levels.${agent.permissions[module] ?? "none"}`)}`,
                  ),
                  agent.requireApproval ? t("sync.needsApproval") : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
                onPress={() => router.push({ pathname: "/agent", params: { id: agent.id } })}
              />
            ))}
          </Card>
        </View>
      )}

      {history.length > 0 && (
        <Section title={t("sync.activity")}>
          {history.map((item) => (
            <ActivityCard key={item.id} item={item} data={data} onResolve={resolve} />
          ))}
        </Section>
      )}

      <Section title={t("sync.devices")}>
        <Card style={{ gap: 16 }}>
          {devices.map((device) => (
            <View key={device.id} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Smartphone size={18} color={colors.accentLimeInk} />
              <View style={{ flex: 1 }}>
                <Label weight="600">
                  {device.current ? `${device.name} (${t("sync.thisDevice")})` : device.name}
                </Label>
                {device.lastUsedAt && (
                  <Label tone="secondary" size={12}>
                    {format.format(device.lastUsedAt)}
                  </Label>
                )}
              </View>
              {!device.current && (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    tap();
                    void act(() => api.revokeDevice(device.id));
                  }}
                >
                  <Label tone="danger" size={12} weight="600">
                    {t("sync.remove")}
                  </Label>
                </Pressable>
              )}
            </View>
          ))}
          {pairing ? (
            <>
              <Label tone="secondary" size={12}>
                {t("sync.pairingHint")}
              </Label>
              <CopyButton value={pairing} label={t("sync.copyPairing")} />
            </>
          ) : (
            <Button
              variant="secondary"
              title={t("sync.addDevice")}
              onPress={() =>
                void act(async () => {
                  const { code } = await api.pairingCode();
                  setPairing(encodePairing({ url: sync.connection?.url ?? "", code }));
                })
              }
            />
          )}
        </Card>
      </Section>

      <Card>
        <SettingsRow
          icon={Unplug}
          title={t("sync.disconnect")}
          detail={t("sync.disconnectBody")}
          danger
          onPress={() =>
            Alert.alert(t("sync.disconnect"), t("sync.disconnectBody"), [
              { text: t("common.cancel"), style: "cancel" },
              {
                text: t("sync.disconnect"),
                style: "destructive",
                onPress: () => void sync.disconnect().then(() => router.back()),
              },
            ])
          }
        />
      </Card>
    </>
  );
}

function ActivityCard({
  item,
  data,
  onResolve,
}: {
  item: AgentActivity;
  data: FinanceData;
  onResolve: (id: string, decision: "approve" | "reject" | "undo") => Promise<void>;
}) {
  const { t } = useTranslation();
  const money = useMoney();
  const categoryName = useCategoryName();
  const [busy, setBusy] = useState(false);
  const names = useQuery(listGrowthNames, { ids: activityIds(item) });
  const summary = describeActivity(
    item,
    (id) => {
      const account = data.accountById.get(id);
      if (account) return account.name;
      const category = data.categoryById.get(id);
      return category ? categoryName(category) : names?.[id];
    },
    money.masked,
  );
  const run = async (decision: "approve" | "reject" | "undo") => {
    setBusy(true);
    await onResolve(item.id, decision);
    setBusy(false);
  };
  const date = new Intl.DateTimeFormat(money.locale, { dateStyle: "short", timeStyle: "short" }).format(
    item.createdAt,
  );

  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Label weight="600" style={{ flex: 1 }}>
          {actionLabel(item.action, (key) =>
            key in en.sync.actions ? t(`sync.actions.${key as ActionKey}`) : null,
          )}
        </Label>
        <Label tone={item.status === "failed" ? "danger" : "secondary"} size={12}>
          {t(`sync.status.${item.status}`)}
        </Label>
      </View>
      {summary ? <Label size={13}>{summary}</Label> : null}
      <Label tone="secondary" size={12}>
        {item.agentName} • {date}
      </Label>
      {item.status === "pending" && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              variant="secondary"
              title={t("sync.reject")}
              disabled={busy}
              onPress={() => void run("reject")}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button title={t("sync.approve")} loading={busy} onPress={() => void run("approve")} />
          </View>
        </View>
      )}
      {item.status === "applied" && (
        <Pressable accessibilityRole="button" disabled={busy} hitSlop={8} onPress={() => void run("undo")}>
          <Label tone="accent" size={12} weight="600">
            {t("sync.undo")}
          </Label>
        </Pressable>
      )}
    </Card>
  );
}
