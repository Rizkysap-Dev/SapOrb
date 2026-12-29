import { currencyDigits, parseMoney } from "@saporb/core";
import type { TextInputProps } from "react-native";
import { View } from "react-native";
import { currencySymbol, decimalSeparator } from "../../lib/money";
import { Field, Label } from "../../ui/components";
import { useMoney } from "../../ui/Money";

/** Parses a field value. Empty input counts as zero. */
export function readMoneyField(value: string, currency: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return parseMoney(trimmed.replace(/[.,]$/, ""), currency);
}

export function MoneyField({
  value,
  onChangeText,
  ...props
}: Omit<TextInputProps, "value" | "onChangeText"> & {
  value: string;
  onChangeText: (value: string) => void;
}) {
  const { currency, locale } = useMoney();
  const digits = currencyDigits(currency);
  const separator = decimalSeparator(locale);
  return (
    <View style={{ justifyContent: "center" }}>
      <Field
        keyboardType={digits === 0 ? "number-pad" : "decimal-pad"}
        placeholder="0"
        {...props}
        value={value}
        onChangeText={(text) => {
          let clean = text.replace(/[^\d.,]/g, "");
          if (digits === 0) clean = clean.replace(/[.,]/g, "");
          else {
            const [whole = "", ...rest] = clean.split(/[.,]/);
            clean = rest.length ? `${whole}${separator}${rest.join("").slice(0, digits)}` : whole;
          }
          onChangeText(clean.slice(0, 16));
        }}
        style={[{ paddingLeft: 64, fontVariant: ["tabular-nums"] }, props.style]}
      />
      <Label tone="secondary" weight="600" style={{ position: "absolute", left: 16 }} pointerEvents="none">
        {currencySymbol(currency, locale)}
      </Label>
    </View>
  );
}
