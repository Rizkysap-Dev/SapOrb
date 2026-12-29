import { useTranslation } from "react-i18next";
import { Placeholder } from "../../src/features/shell/Placeholder";

export default function GrowthRoute() {
  const { t } = useTranslation();
  return <Placeholder title={t("growth.title")} />;
}
