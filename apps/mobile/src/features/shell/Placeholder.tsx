import { useTranslation } from "react-i18next";
import { Card, Label, Screen } from "../../ui/components";

export function Placeholder({ title, body }: { title: string; body?: string }) {
  const { t } = useTranslation();
  return (
    <Screen>
      <Label size={24} weight="700">
        {title}
      </Label>
      <Card>
        {body && <Label>{body}</Label>}
        <Label tone="secondary">{t("common.comingSoon")}</Label>
      </Card>
    </Screen>
  );
}
