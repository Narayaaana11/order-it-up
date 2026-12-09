import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { MessageSquarePlus, Minus, Plus, Trash2, UserPlus, UtensilsCrossed } from "lucide-react-native";
import { forwardRef, useMemo, useState } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";
import { apiService } from "../services/api";
import { enqueueMutation } from "../services/offlineDb";
import { useAuthStore } from "../store/authStore";
import { calculateCartTotals, useCartStore } from "../store/cartStore";
import { useSettingsStore } from "../store/settingsStore";
import type { OrderType } from "../types/pos";
import { DietaryBadge } from "./DietaryBadge";

interface CartBottomSheetProps {
  onCheckout: () => void;
  onSelectTable: () => void;
  onSelectCustomer: () => void;
}

const ORDER_TYPES: Array<{ id: OrderType; label: string }> = [
  { id: "dine_in", label: "Dine-In" },
  { id: "takeaway", label: "Takeaway" },
  { id: "delivery", label: "Delivery" },
];

export const CartBottomSheet = forwardRef<BottomSheet, CartBottomSheetProps>(
  ({ onCheckout, onSelectTable, onSelectCustomer }, ref) => {
    const snapPoints = useMemo(() => ["78%", "92%"], []);
    const {
      items,
      orderType,
      selectedTable,
      selectedCustomer,
      discountAmount,
      orderNotes,
      setOrderType,
      updateQuantity,
      updateItemNotes,
      clearCart,
    } = useCartStore();
    const isOnline = useAuthStore((s) => s.isOnline);
    const settings = useSettingsStore((s) => s.settings);
    const [editingNoteLineId, setEditingNoteLineId] = useState<string | null>(null);
    const { subtotal, cgst, sgst, grandTotal } = calculateCartTotals(items, discountAmount, {
      gstEnabled: settings.gstEnabled,
      cgstRate: settings.cgstRate,
      sgstRate: settings.sgstRate,
    });

    const handleHoldOrder = async () => {
      if (items.length === 0) return;
      const payload = {
        table_id: selectedTable?.id || null,
        table_name: selectedTable?.table_number || (orderType === "takeaway" ? "Takeaway" : "Table"),
        customer_id: selectedCustomer?.id || null,
        customer_name: selectedCustomer?.name || null,
        customer_phone: selectedCustomer?.phone || null,
        guest_count: selectedTable?.capacity || 2,
        order_notes: orderNotes || null,
        items: items.map((i) => ({
          product_id: i.product.id,
          product_name: i.product.name,
          quantity: i.quantity,
          unit_price: i.product.price,
          modifiers: i.modifiers,
          special_instructions: i.specialInstructions || null,
        })),
      };
      try {
        if (isOnline) {
          await apiService.createHeldOrder(payload);
        } else {
          await enqueueMutation("POST", "/api/held-orders", payload);
        }
        clearCart();
        Alert.alert("Order Held", "Saved to held orders.");
      } catch {
        await enqueueMutation("POST", "/api/held-orders", payload);
        clearCart();
        Alert.alert("Saved Offline", "Order queued in offline outbox.");
      }
    };

    return (
      <BottomSheet
        ref={ref}
        index={-1}
        snapPoints={snapPoints}
        enablePanDownToClose
        backdropComponent={(props) => (
          <BottomSheetBackdrop {...props} disappearsOnIndex={-1} appearsOnIndex={0} />
        )}
        handleIndicatorStyle={{ backgroundColor: "#D4D4D4", width: 40 }}
        backgroundStyle={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
      >
        <View className="flex-1 px-4 pb-6">
          {/* Header */}
          <View className="flex-row items-center justify-between pb-3 border-b border-border">
            <Text className="text-lg font-sans-bold text-ink">Current Order</Text>
            <View className="flex-row items-center gap-2">
              <Pressable
                onPress={handleHoldOrder}
                className="px-3 py-1.5 rounded-full border border-border min-h-[36px] justify-center"
              >
                <Text className="text-xs font-sans-semibold text-ink">Hold</Text>
              </Pressable>
              <Pressable
                onPress={clearCart}
                className="px-2.5 py-1.5 rounded-full min-h-[36px] flex-row items-center gap-1"
              >
                <Trash2 size={14} color="#E7000B" />
                <Text className="text-xs font-sans-semibold text-destructive">Clear</Text>
              </Pressable>
            </View>
          </View>

          {/* Order Type + Table / Customer Chips */}
          <View className="py-3 gap-2.5 border-b border-border">
            <View className="flex-row bg-surface-muted p-1 rounded-lg">
              {ORDER_TYPES.map((t) => {
                const active = orderType === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setOrderType(t.id)}
                    className={`flex-1 py-2 rounded-md items-center ${
                      active ? "bg-saffron-light border border-saffron/30" : ""
                    }`}
                  >
                    <Text
                      className={`text-xs font-sans-semibold ${
                        active ? "text-saffron-hover" : "text-ink-muted"
                      }`}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View className="flex-row gap-2">
              <Pressable
                onPress={onSelectTable}
                className="flex-1 flex-row items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg border border-border bg-white min-h-[44px]"
              >
                <UtensilsCrossed size={14} color="#F07928" />
                <Text className="text-xs font-sans-medium text-ink">
                  {selectedTable ? `Table ${selectedTable.table_number}` : "Select Table"}
                </Text>
              </Pressable>
              <Pressable
                onPress={onSelectCustomer}
                className="flex-1 flex-row items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg border border-border bg-white min-h-[44px]"
              >
                <UserPlus size={14} color="#737373" />
                <Text className="text-xs font-sans-medium text-ink" numberOfLines={1}>
                  {selectedCustomer ? selectedCustomer.name : "+ Add Customer"}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Line Items */}
          <BottomSheetScrollView className="flex-1 py-2">
            {items.length === 0 ? (
              <View className="py-12 items-center">
                <Text className="text-sm font-sans-medium text-ink-muted">Your cart is empty</Text>
              </View>
            ) : (
              items.map((item) => {
                const unitWithMods =
                  item.product.price +
                  item.modifiers.reduce((sum, m) => sum + m.price * m.quantity, 0);
                const lineTotal = unitWithMods * item.quantity;
                return (
                  <View
                    key={item.lineId}
                    className="py-3 border-b border-border flex-row items-center justify-between gap-3"
                  >
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <DietaryBadge
                          type={
                            item.product.dietary_type ??
                            (item.product.tags?.includes("non_veg")
                              ? "non_veg"
                              : item.product.tags?.includes("egg")
                              ? "egg"
                              : item.product.tags?.includes("veg")
                              ? "veg"
                              : null)
                          }
                        />
                        <Text className="text-sm font-sans-semibold text-ink flex-1" numberOfLines={1}>
                          {item.product.name}
                        </Text>
                      </View>
                      {item.modifiers.length > 0 ? (
                        <Text className="text-[11px] text-saffron-hover font-sans-medium">
                          {item.modifiers.map((m) => `${m.name} (+₹${m.price})`).join(", ")}
                        </Text>
                      ) : null}
                      {item.specialInstructions ? (
                        <Pressable onPress={() => setEditingNoteLineId(item.lineId)}>
                          <Text className="text-[11px] text-saffron-hover italic">
                            Note: {item.specialInstructions}
                          </Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={() => setEditingNoteLineId(item.lineId)}
                          className="flex-row items-center gap-1 pt-0.5"
                        >
                          <MessageSquarePlus size={11} color="#737373" />
                          <Text className="text-[11px] text-ink-muted">Add special request</Text>
                        </Pressable>
                      )}
                      {editingNoteLineId === item.lineId ? (
                        <TextInput
                          value={item.specialInstructions || ""}
                          onChangeText={(txt) => updateItemNotes(item.lineId, txt)}
                          onBlur={() => setEditingNoteLineId(null)}
                          autoFocus
                          placeholder="e.g. Less spicy, Jain, no onion..."
                          placeholderTextColor="#9CA3AF"
                          className="mt-1 h-8 px-2.5 rounded-md border border-saffron/40 bg-surface-muted text-xs text-ink"
                        />
                      ) : null}
                    </View>

                    <View className="flex-row items-center gap-2">
                      <View className="flex-row items-center border border-border rounded-lg bg-surface-muted">
                        <Pressable
                          onPress={() => updateQuantity(item.lineId, -1)}
                          className="w-9 h-9 items-center justify-center"
                        >
                          <Minus size={14} color="#171717" />
                        </Pressable>
                        <Text className="px-2 font-mono text-xs text-ink">{item.quantity}</Text>
                        <Pressable
                          onPress={() => updateQuantity(item.lineId, 1)}
                          className="w-9 h-9 items-center justify-center"
                        >
                          <Plus size={14} color="#171717" />
                        </Pressable>
                      </View>
                      <Text className="w-20 text-right font-mono text-sm text-ink">
                        ₹{lineTotal.toFixed(2)}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </BottomSheetScrollView>

          {/* Summary & Sticky Actions */}
          <View className="pt-3 border-t border-border gap-2">
            <View className="flex-row justify-between">
              <Text className="text-xs text-ink-muted">Subtotal</Text>
              <Text className="text-xs font-mono text-ink">₹{subtotal.toFixed(2)}</Text>
            </View>
            {settings.gstEnabled ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-ink-muted">
                  CGST ({settings.cgstRate}%) + SGST ({settings.sgstRate}%)
                </Text>
                <Text className="text-xs font-mono text-ink">
                  ₹{cgst.toFixed(2)} + ₹{sgst.toFixed(2)}
                </Text>
              </View>
            ) : (
              <View className="flex-row justify-between">
                <Text className="text-xs text-ink-muted">GST</Text>
                <Text className="text-xs font-mono text-ink-muted">Disabled in Settings</Text>
              </View>
            )}
            <View className="flex-row justify-between pt-1 border-t border-border">
              <Text className="text-base font-sans-bold text-ink">Grand Total</Text>
              <Text className="text-base font-mono text-ink">₹{grandTotal.toFixed(2)}</Text>
            </View>

            <View className="pt-2">
              <Pressable
                onPress={onCheckout}
                disabled={items.length === 0}
                className="w-full h-12 rounded-lg bg-saffron items-center justify-center"
              >
                <Text className="text-sm font-sans-bold text-white">
                  Charge ₹{grandTotal.toFixed(2)}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </BottomSheet>
    );
  }
);
CartBottomSheet.displayName = "CartBottomSheet";
