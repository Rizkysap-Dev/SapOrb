import { useTranslation } from "react-i18next";
import { providerLabel } from "../../src/data/secrets";
import { Placeholder } from "../../src/features/shell/Placeholder";
import { useApp, useProfile } from "../../src/state/AppProvider";

export default function AssistantRoute() {
  const { t } = useTranslation();
  const { ai } = useApp();
  const { assistantName: name } = useProfile();
  return (
    <Placeholder
      title={t("assistant.title", { name })}
      body={
        ai ? t("assistant.ready", { provider: providerLabel(ai.provider) }) : t("assistant.missing", { name })
      }
    />
  );
}
