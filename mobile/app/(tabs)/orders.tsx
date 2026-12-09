import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Printer, RotateCcw, Search, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, FlatList, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill, type PillVariant } from "../../src/components/StatusPill";
import { TopAppBar } from "../../src/components/TopAppBar";
import { apiService } from "../../src/services/api";
import { printOrShareReceipt } from "../../src/services/printer";
import { useAuthStore } from "../../src/store/authStore";
import { useCartStore } from "../../src/store/cartStore";
import { useSettingsStore } from "../../src/store/settingsStore";
import type { HeldOrder, OrderRecord } from "../../src/types/pos";

const FILTERS = ["all", "paid", "open", "held", "refunded"] as const;

function resolveDisplayStatus(order: OrderRecord): string {
  const pay = order.payment_status?.toLowerCase();
  const st = order.status?.toLowerCase();
  if (pay === "refunded" || st === "refunded" || st === "cancelled") return "refunded";
  if (pay === "paid" || st === "paid" || st === "completed") return "paid";
  return st || "open";
}

export default function OrdersScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [search, setSearch] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const { token, activeBranchId, businessName } = useAuthStore();
  const settings = useSettingsStore((s) => s.settings);
  const loadHeldOrder = useCartStore((s) => s.loadHeldOrder);

  const { data: orders = [], error: ordersError, refetch: refetchOrders } = useQuery<OrderRecord[]>({
    queryKey: ["orders", activeBranchId],
    enabled: Boolean(token && activeBranchId),
    queryFn: async () => {
      const res = await apiService.listOrders();
      return Array.isArray(res) ? res : res.orders || [];
    },
  });

  const { data: heldOrders = [], refetch: refetchHeld } = useQuery<HeldOrder[]>({
    queryKey: ["held-orders", activeBranchId],
    enabled: Boolean(token && activeBranchId),
    queryFn: async () => {
      try {
        return await apiService.listHeldOrders();
      } catch {
        return [];
      }
    },
  });

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const ds = resolveDisplayStatus(o);
      const statusOk =
        filter === "all" ||
        (filter === "open" ? ds !== "paid" && ds !== "refunded" : ds === filter);
      const searchOk =
        !q ||
        (o.order_number || o.id).toLowerCase().includes(q) ||
        (o.customer_phone || "").includes(q);
      return statusOk && searchOk;
    });
  }, [orders, filter, search]);

  const statusVariant = (status: string): PillVariant => {
    const s = status.toLowerCase();
    if (s === "paid" || s === "completed") return "success";
    if (s === "refunded" || s === "cancelled") return "destructive";
    return "warning";
  };

  const handleRefund = (order: OrderRecord) => {
    const executeRefund = async () => {
      try {
        await apiService.refundOrder(order.id, {
          amount: order.grand_total,
          reason: "Mobile POS refund",
        });
        setSelectedOrder(null);
        await refetchOrders();
      } catch (err: any) {
        if (Platform.OS === "web" && typeof window !== "undefined") {
          window.alert(err?.message || "Unable to process refund.");
        } else {
          Alert.alert("Refund Failed", err?.message || "Unable to process refund.");
        }
      }
    };

    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (window.confirm(`Issue full refund of ₹${Number(order.grand_total).toFixed(2)}?`)) {
        executeRefund();
      }
      return;
    }

    Alert.alert("Refund Order", `Issue full refund of ₹${Number(order.grand_total).toFixed(2)}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Refund", style: "destructive", onPress: executeRefund },
    ]);
  };

  const handleReprint = async (order: OrderRecord) => {
    const tax = Number(order.tax_total ?? order.tax_amount ?? 0);
    await printOrShareReceipt(
      {
        businessName: settings.storeName || businessName,
        address: settings.address || undefined,
        phone: settings.phone || undefined,
        gstin: settings.gstin || undefined,
        billHeader: settings.billHeader || undefined,
        billFooter: settings.billFooter || undefined,
        upiId: settings.upiId || undefined,
        showUpiQr: settings.showUpiQr && Boolean(settings.upiId),
        customerName: settings.showCustomerOnBill ? order.customer_name : null,
        customerPhone: settings.showCustomerOnBill ? order.customer_phone : null,
        orderNumber: order.order_number || order.id,
        tableName: order.table_number ?? order.table_name,
        orderType: order.order_type,
        items: (order.items || []).map((i) => ({
          name: i.product_name || i.name || "Item",
          quantity: i.quantity,
          unitPrice: i.unit_price,
        })),
        subtotal: Number(order.subtotal || order.grand_total),
        cgst: tax / 2,
        sgst: tax / 2,
        cgstRate: settings.cgstRate,
        sgstRate: settings.sgstRate,
        gstEnabled: settings.gstEnabled,
        discount: Number(order.discount_total ?? order.discount_amount ?? 0),
        grandTotal: Number(order.grand_total),
        paymentMethod: order.payment_method,
      },
      settings.paperWidth
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <TopAppBar
        onSyncPress={() => {
          refetchOrders();
          refetchHeld();
        }}
      />

      <View className="bg-surface px-4 pt-3 pb-2.5 border-b border-border gap-2.5">
        <View className="h-11 px-3 rounded-lg border border-border bg-surface-muted flex-row items-center gap-2">
          <Search size={16} color="#737373" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search order # or phone..."
            placeholderTextColor="#737373"
            className="flex-1 text-sm text-ink"
          />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View className="flex-row gap-2">
            {FILTERS.map((f) => {
              const active = filter === f;
              return (
                <Pressable
                  key={f}
                  onPress={() => setFilter(f)}
                  className={`px-3.5 py-1.5 rounded-full border ${
                    active ? "bg-saffron border-saffron" : "bg-white border-border"
                  }`}
                >
                  <Text
                    className={`text-xs font-sans-semibold capitalize ${
                      active ? "text-white" : "text-ink"
                    }`}
                  >
                    {f === "held" ? `Held (${heldOrders.length})` : f}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>

      {filter === "held" ? (
        <FlatList
          data={heldOrders}
          keyExtractor={(h) => h.id}
          contentContainerStyle={{ padding: 12, gap: 10 }}
          ListEmptyComponent={
            <Text className="text-center text-sm text-ink-muted py-12">No held orders</Text>
          }
          renderItem={({ item }) => (
            <View className="bg-surface rounded-xl border border-border p-4 gap-2">
              <View className="flex-row justify-between items-center">
                <Text className="text-sm font-sans-bold text-ink">
                  {item.table_name || "Held Order"}
                </Text>
                <StatusPill label="Held" variant="warning" />
              </View>
              <Text className="text-xs text-ink-muted">
                {item.items?.length || 0} items {item.customer_name ? `• ${item.customer_name}` : ""}
              </Text>
              <Pressable
                onPress={async () => {
                  loadHeldOrder(item);
                  try {
                    await apiService.deleteHeldOrder(item.id);
                    refetchHeld();
                  } catch {
                    // Keep cart loaded even if offline
                  }
                  router.push("/(tabs)");
                }}
                className="h-10 rounded-lg border border-saffron bg-saffron-light items-center justify-center mt-1"
              >
                <Text className="text-xs font-sans-semibold text-saffron-hover">Resume Order</Text>
              </Pressable>
            </View>
          )}
        />
      ) : ordersError && orders.length === 0 ? (
        <View className="m-4 bg-surface rounded-xl border border-border p-5 items-center gap-2.5">
          <Text className="text-sm font-sans-semibold text-ink">Unable to load orders</Text>
          <Text className="text-xs text-ink-muted text-center">
            {(ordersError as Error).message || "Ensure an active branch is configured."}
          </Text>
          <Pressable
            onPress={() => refetchOrders()}
            className="px-4 py-2 rounded-lg bg-saffron mt-1"
          >
            <Text className="text-xs font-sans-semibold text-white">Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filteredOrders}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ padding: 12, gap: 10 }}
          ListEmptyComponent={
            <Text className="text-center text-sm text-ink-muted py-12">No orders found</Text>
          }
          renderItem={({ item }) => {
            const ds = resolveDisplayStatus(item);
            return (
            <Pressable
              onPress={() => setSelectedOrder(item)}
              className="bg-surface rounded-xl border border-border p-4 gap-2.5"
            >
              <View className="flex-row items-center justify-between">
                <Text className="font-mono text-sm text-ink">
                  #{item.order_number || item.id.slice(0, 8)}
                </Text>
                <StatusPill label={ds} variant={statusVariant(ds)} />
              </View>

              <Text className="text-xs text-ink-muted">
                {item.order_type} {(item.table_number || item.table_name) ? `• ${item.table_number || item.table_name}` : ""}{" "}
                {item.payment_method ? `• ${item.payment_method}` : ""}
              </Text>

              <View className="flex-row items-center justify-between pt-2 border-t border-border">
                <Text className="font-mono text-base text-ink">
                  ₹{Number(item.grand_total).toFixed(2)}
                </Text>
                <View className="flex-row gap-2">
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      handleReprint(item);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-border flex-row items-center gap-1.5 min-h-[36px]"
                  >
                    <Printer size={13} color="#171717" />
                    <Text className="text-xs font-sans-semibold text-ink">Reprint</Text>
                  </Pressable>
                  {ds !== "refunded" ? (
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        handleRefund(item);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-border flex-row items-center gap-1.5 min-h-[36px]"
                    >
                      <RotateCcw size={13} color="#E7000B" />
                      <Text className="text-xs font-sans-semibold text-destructive">Refund</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
          }}
        />
      )}

      {/* Order Detail Modal */}
      <Modal visible={Boolean(selectedOrder)} transparent animationType="slide" onRequestClose={() => setSelectedOrder(null)}>
        <View className="flex-1 bg-black/45 justify-end">
          <View className="bg-surface rounded-t-2xl p-4 pb-6 gap-3 max-h-[75%]">
            <View className="flex-row items-center justify-between pb-2 border-b border-border">
              <Text className="font-mono text-base text-ink">
                Order #{selectedOrder?.order_number || selectedOrder?.id.slice(0, 8)}
              </Text>
              <Pressable onPress={() => setSelectedOrder(null)} className="w-9 h-9 items-center justify-center">
                <X size={18} color="#171717" />
              </Pressable>
            </View>
            <ScrollView className="max-h-[300px]">
              {(selectedOrder?.items || []).map((line, i) => (
                <View key={i} className="flex-row justify-between py-2 border-b border-border">
                  <Text className="text-sm text-ink">
                    {line.quantity}x {line.product_name || line.name || "Item"}
                  </Text>
                  <Text className="font-mono text-sm text-ink">
                    ₹{(line.unit_price * line.quantity).toFixed(2)}
                  </Text>
                </View>
              ))}
            </ScrollView>
            <View className="flex-row justify-between pt-2">
              <Text className="text-base font-sans-bold text-ink">Grand Total</Text>
              <Text className="font-mono text-base text-ink">
                ₹{Number(selectedOrder?.grand_total || 0).toFixed(2)}
              </Text>
            </View>
            {settings.printingEnabled ? (
              <View className="flex-row gap-2.5 pt-1">
                <Pressable
                  onPress={() => selectedOrder && handleReprint(selectedOrder)}
                  className="flex-1 h-11 rounded-lg bg-saffron items-center justify-center flex-row gap-2"
                >
                  <Printer size={15} color="#FFFFFF" />
                  <Text className="text-xs font-sans-semibold text-white">Reprint Receipt</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
