import type { CategoryKind } from "@saporb/contracts";
import { createCategory, deleteCategory, updateCategory } from "@saporb/core";
import { Check, Pencil, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, View } from "react-native";
import { useApp } from "../../state/AppProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { Button, Card, Field, Label } from "../../ui/components";
import { FormScreen, Segmented } from "../../ui/controls";
import { useCategoryName, useFinanceData, useSubmit } from "./hooks";
import { categoryIcon } from "./icons";

export function CategoriesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { run } = useApp();
  const data = useFinanceData();
  const categoryName = useCategoryName();
  const { busy, error, submit } = useSubmit();
  const [kind, setKind] = useState<CategoryKind>("expense");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const add = async () => {
    if (await submit(() => run(createCategory, { kind, name }))) setName("");
  };

  const rename = async () => {
    if (!editing?.name.trim()) return setEditing(null);
    if (await submit(() => run(updateCategory, editing))) setEditing(null);
  };

  return (
    <FormScreen title={t("finance.categories")}>
      <Segmented
        value={kind}
        onChange={setKind}
        options={(["expense", "income"] as const).map((value) => ({
          value,
          label: t(`entryKinds.${value}`),
        }))}
      />
      <Field
        value={name}
        onChangeText={setName}
        placeholder={t("finance.newCategory")}
        accessibilityLabel={t("finance.newCategory")}
        maxLength={60}
      />
      <Button
        title={t("finance.addCategory")}
        disabled={!name.trim()}
        loading={busy}
        onPress={() => void add()}
      />
      {error && <Label tone="danger">{error}</Label>}
      {data.categories
        .filter((category) => category.kind === kind)
        .map((category) => {
          const Icon = categoryIcon(category.icon);
          const label = categoryName(category);
          const isEditing = editing?.id === category.id;
          return (
            <Card key={category.id} style={{ flexDirection: "row", alignItems: "center", padding: 12 }}>
              <Icon size={18} color={colors.textSecondary} />
              {isEditing ? (
                <Field
                  autoFocus
                  value={editing.name}
                  onChangeText={(value) => setEditing({ id: category.id, name: value })}
                  onSubmitEditing={() => void rename()}
                  accessibilityLabel={label}
                  maxLength={60}
                  style={{ flex: 1, minHeight: 40 }}
                />
              ) : (
                <Label weight="600" style={{ flex: 1 }} numberOfLines={1}>
                  {label}
                </Label>
              )}
              <View style={{ flexDirection: "row", gap: 16 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isEditing ? t("common.save") : t("common.edit")}
                  hitSlop={8}
                  onPress={() => (isEditing ? void rename() : setEditing({ id: category.id, name: label }))}
                >
                  {isEditing ? (
                    <Check size={18} color={colors.accentLimeInk} />
                  ) : (
                    <Pencil size={16} color={colors.textSecondary} />
                  )}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("common.delete")}
                  hitSlop={8}
                  onPress={() =>
                    Alert.alert(t("finance.deleteCategory"), label, [
                      { text: t("common.cancel"), style: "cancel" },
                      {
                        text: t("common.delete"),
                        style: "destructive",
                        onPress: () => void submit(() => run(deleteCategory, { id: category.id })),
                      },
                    ])
                  }
                >
                  <Trash2 size={16} color={colors.accentCoral} />
                </Pressable>
              </View>
            </Card>
          );
        })}
    </FormScreen>
  );
}
