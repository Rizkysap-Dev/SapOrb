import { type Agent, PERMISSION_LEVELS, type Permissions } from "@saporb/contracts";
import type { SyncApi } from "@saporb/core";
import { router } from "expo-router";
import { ShieldCheck, Trash2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Platform } from "react-native";
import { useProfile } from "../../state/AppProvider";
import { useSync } from "../../state/SyncProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Card, Field, Label, Section } from "../../ui/components";
import { FormScreen, GradientButton, IconButton, Segmented } from "../../ui/controls";
import { SettingsRow } from "../settings/SettingsRow";
import { AGENT_MODULES, claudeCommand, mcpConfig } from "./helpers";
import { useSyncError } from "./PairingFlow";
import { CopyButton } from "./SyncScreen";

export function AgentScreen({ id }: { id?: string }) {
  const { t } = useTranslation();
  const { api, connection } = useSync();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!id || !api) return;
    api.agents().then(
      (agents) => {
        const found = agents.find((item) => item.id === id);
        if (found) setAgent(found);
        else setFailed(true);
      },
      () => setFailed(true),
    );
  }, [id, api]);

  if (!api || !connection || (id && !agent)) {
    return (
      <FormScreen title={t("sync.agent")}>
        {failed ? <Label tone="danger">{t("common.error")}</Label> : null}
      </FormScreen>
    );
  }
  return <AgentForm api={api} url={connection.url} agent={agent} />;
}

function AgentForm({ api, url, agent }: { api: SyncApi; url: string; agent: Agent | null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const describe = useSyncError();
  const [name, setName] = useState(agent?.name ?? "");
  const profile = useProfile();
  const modules = AGENT_MODULES.filter(
    (module) => profile.modules.includes(module) || (agent?.permissions[module] ?? "none") !== "none",
  );
  const [permissions, setPermissions] = useState<Permissions>(
    () => agent?.permissions ?? Object.fromEntries(modules.map((module) => [module, "read"])),
  );
  const canWrite = Object.values(permissions).includes("write");
  const [approval, setApproval] = useState(agent?.requireApproval ?? false);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const save = () =>
    attempt(async () => {
      const input = {
        name,
        permissions,
        requireApproval: canWrite && approval,
      };
      if (agent) {
        await api.updateAgent(agent.id, input);
        router.back();
      } else {
        setToken((await api.createAgent(input)).token);
      }
    });

  if (token) {
    const config = mcpConfig(url, token);
    return (
      <FormScreen
        title={t("sync.agentReady")}
        footer={<GradientButton title={t("sync.done")} onPress={() => router.back()} />}
      >
        <Label tone="secondary">{t("sync.tokenOnce")}</Label>
        <Card>
          <Label size={12} selectable style={{ fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" }}>
            {config}
          </Label>
        </Card>
        <Card style={{ gap: 16 }}>
          <CopyButton value={config} label={t("sync.copyConfig")} />
          <CopyButton value={claudeCommand(url, token)} label={t("sync.copyClaude")} />
          <CopyButton value={`${url}/mcp`} label={t("sync.copyUrl")} />
          <CopyButton value={token} label={t("sync.copyToken")} />
        </Card>
      </FormScreen>
    );
  }

  return (
    <FormScreen
      title={agent ? t("sync.agent") : t("sync.addAgent")}
      right={
        agent ? (
          <IconButton
            icon={Trash2}
            label={t("sync.revoke")}
            color={colors.accentCoral}
            onPress={() =>
              Alert.alert(t("sync.revoke"), t("sync.revokeBody", { name: agent.name }), [
                { text: t("common.cancel"), style: "cancel" },
                {
                  text: t("sync.revoke"),
                  style: "destructive",
                  onPress: () =>
                    void attempt(async () => {
                      await api.revokeAgent(agent.id);
                      router.back();
                    }),
                },
              ])
            }
          />
        ) : undefined
      }
      footer={
        <GradientButton
          title={agent ? t("common.save") : t("sync.createAgent")}
          disabled={!name.trim()}
          loading={busy}
          onPress={() => void save()}
        />
      }
    >
      <Field
        value={name}
        onChangeText={setName}
        placeholder={t("sync.agentName")}
        accessibilityLabel={t("sync.agentName")}
        maxLength={40}
      />
      {modules.map((module) => (
        <Section key={module} title={t(`modules.${module}`)}>
          <Segmented
            value={permissions[module] ?? "none"}
            onChange={(level) => setPermissions({ ...permissions, [module]: level })}
            options={PERMISSION_LEVELS.map((value) => ({ value, label: t(`sync.levels.${value}`) }))}
          />
        </Section>
      ))}
      {canWrite && (
        <Card>
          <SettingsRow
            icon={ShieldCheck}
            title={t("sync.requireApproval")}
            detail={t("sync.requireApprovalBody")}
            toggle={{ value: approval, onChange: setApproval }}
          />
        </Card>
      )}
      {error && <Label tone="danger">{error}</Label>}
    </FormScreen>
  );
}
