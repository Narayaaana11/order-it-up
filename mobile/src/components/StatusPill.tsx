import { Text, View } from "react-native";

export type PillVariant = "success" | "warning" | "destructive" | "saffron" | "neutral";

interface StatusPillProps {
  label: string;
  variant?: PillVariant;
}

const VARIANT_CLASSES: Record<PillVariant, { bg: string; text: string }> = {
  success: { bg: "bg-success-light", text: "text-success-text" },
  warning: { bg: "bg-warning-light", text: "text-warning-text" },
  destructive: { bg: "bg-destructive-light", text: "text-destructive-text" },
  saffron: { bg: "bg-saffron-light", text: "text-saffron-hover" },
  neutral: { bg: "bg-surface-muted", text: "text-ink-muted" },
};

export function StatusPill({ label, variant = "neutral" }: StatusPillProps) {
  const styles = VARIANT_CLASSES[variant];
  return (
    <View className={`px-2.5 py-1 rounded-full self-start ${styles.bg}`}>
      <Text className={`text-[11px] font-sans-semibold ${styles.text}`}>{label}</Text>
    </View>
  );
}
