import { View } from "react-native";

interface DietaryBadgeProps {
  type?: "veg" | "non_veg" | "egg" | null;
}

export function DietaryBadge({ type }: DietaryBadgeProps) {
  const isNonVeg = type === "non_veg";
  const borderColor = isNonVeg ? "border-destructive" : "border-success";
  const dotColor = isNonVeg ? "bg-destructive" : "bg-success";

  return (
    <View className={`w-4 h-4 rounded-[3px] border ${borderColor} items-center justify-center bg-white`}>
      <View className={`w-2 h-2 rounded-full ${dotColor}`} />
    </View>
  );
}
