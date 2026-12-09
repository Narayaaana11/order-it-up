import { ArrowRight, ShoppingBag } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";
import { calculateCartTotals, useCartStore } from "../store/cartStore";
import { useSettingsStore } from "../store/settingsStore";

interface FloatingCartBarProps {
  onPress: () => void;
}

export function FloatingCartBar({ onPress }: FloatingCartBarProps) {
  const items = useCartStore((s) => s.items);
  const discountAmount = useCartStore((s) => s.discountAmount);
  const settings = useSettingsStore((s) => s.settings);
  const { itemCount, grandTotal } = calculateCartTotals(items, discountAmount, {
    gstEnabled: settings.gstEnabled,
    cgstRate: settings.cgstRate,
    sgstRate: settings.sgstRate,
  });

  if (itemCount === 0) return null;

  return (
    <View className="px-4 pb-2 pt-1 bg-transparent">
      <Pressable
        onPress={onPress}
        className="h-14 rounded-xl bg-ink px-4 flex-row items-center justify-between shadow-sm"
      >
        <View className="flex-row items-center gap-3">
          <View className="w-8 h-8 rounded-lg bg-saffron/20 items-center justify-center">
            <ShoppingBag size={18} color="#F07928" />
          </View>
          <View>
            <Text className="text-white font-sans-semibold text-xs">
              {itemCount} {itemCount === 1 ? "item" : "items"} in cart
            </Text>
            <Text className="text-white font-mono text-sm">
              ₹{grandTotal.toFixed(2)}
            </Text>
          </View>
        </View>

        <View className="bg-saffron px-3.5 py-2 rounded-lg flex-row items-center gap-1.5 min-h-[38px]">
          <Text className="text-white font-sans-semibold text-xs">View Cart</Text>
          <ArrowRight size={14} color="#FFFFFF" />
        </View>
      </Pressable>
    </View>
  );
}
