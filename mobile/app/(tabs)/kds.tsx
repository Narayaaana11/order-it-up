import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { Clock } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, FlatList, Platform, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill, type PillVariant } from "../../src/components/StatusPill";
import { TopAppBar } from "../../src/components/TopAppBar";
import { apiService } from "../../src/services/api";
import { realtimeClient } from "../../src/services/realtime";
import { useAuthStore } from "../../src/store/authStore";
import type { KitchenTicket } from "../../src/types/pos";

type KdsTab = "pending" | "preparing" | "ready";

export default function KdsScreen() {
  const [tab, setTab] = useState<KdsTab>("pending");
  const token = useAuthStore((s) => s.token);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  const { data: tickets = [], error, refetch } = useQuery<KitchenTicket[]>({
    queryKey: ["kitchen-tickets", activeBranchId],
    enabled: Boolean(token && activeBranchId),
    queryFn: async () => {
      const res = await apiService.listKitchenTickets();
      return Array.isArray(res) ? res : res.tickets || [];
    },
    refetchInterval: 10_000,
  });

  useFocusEffect(
    useCallback(() => {
      if (token && activeBranchId) {
        refetch();
      }
    }, [token, activeBranchId, refetch])
  );

  useEffect(() => {
    return realtimeClient.subscribe((evt) => {
      if (evt.type.includes("kitchen") || evt.type.includes("order")) {
        refetch();
      }
    });
  }, [refetch]);

  const normalized = useMemo(() => {
    return tickets
      .filter((t) => {
        const s = (t.status || "").toLowerCase();
        return s !== "completed" && s !== "served" && s !== "cancelled";
      })
      .map((t) => {
        const s = (t.status || "").toLowerCase();
        const bucket: KdsTab =
          s === "waiting" || s === "pending"
            ? "pending"
            : s === "preparing"
            ? "preparing"
            : "ready";
        return { ...t, bucket };
      });
  }, [tickets]);

  const counts = useMemo(
    () => ({
      pending: normalized.filter((t) => t.bucket === "pending").length,
      preparing: normalized.filter((t) => t.bucket === "preparing").length,
      ready: normalized.filter((t) => t.bucket === "ready").length,
    }),
    [normalized]
  );

  const visible = normalized.filter((t) => t.bucket === tab);

  const advanceTicket = async (ticket: KitchenTicket, nextStatus: string) => {
    try {
      await apiService.updateKitchenTicketStatus(ticket.id, nextStatus);
      await refetch();
    } catch (err: any) {
      const msg = err?.message || "Unable to update ticket status.";
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.alert(msg);
      } else {
        Alert.alert("KDS Update Failed", msg);
      }
    }
  };

  const elapsedBadge = (createdAt: string): { text: string; variant: PillVariant } => {
    const mins = Math.max(0, Math.floor((Date.now() - Date.parse(createdAt)) / 60000));
    if (mins >= 15) return { text: `${mins}m`, variant: "destructive" };
    if (mins >= 8) return { text: `${mins}m`, variant: "warning" };
    return { text: `${mins}m`, variant: "success" };
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <TopAppBar title="Order It Up KDS" onSyncPress={() => refetch()} />

      <View className="bg-surface px-4 py-2.5 border-b border-border flex-row gap-2">
        {(
          [
            { id: "pending", label: `Pending (${counts.pending})` },
            { id: "preparing", label: `Preparing (${counts.preparing})` },
            { id: "ready", label: `Ready (${counts.ready})` },
          ] as Array<{ id: KdsTab; label: string }>
        ).map((item) => {
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setTab(item.id)}
              className={`flex-1 py-2.5 rounded-lg items-center ${
                active ? "bg-saffron-light border border-saffron/30" : "bg-surface-muted"
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  active ? "text-saffron-hover" : "text-ink-muted"
                }`}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {error && tickets.length === 0 ? (
        <View className="m-4 bg-surface rounded-xl border border-border p-5 items-center gap-2.5">
          <Text className="text-sm font-sans-semibold text-ink">Unable to load KDS tickets</Text>
          <Text className="text-xs text-ink-muted text-center">
            {(error as Error).message || "Ensure an active branch is selected."}
          </Text>
          <Pressable onPress={() => refetch()} className="px-4 py-2 rounded-lg bg-saffron mt-1">
            <Text className="text-xs font-sans-semibold text-white">Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(t) => t.id}
          contentContainerStyle={{ padding: 12, gap: 10 }}
          ListEmptyComponent={
            <Text className="text-center text-sm text-ink-muted py-12">No {tab} tickets</Text>
          }
          renderItem={({ item }) => {
            const timer = elapsedBadge(item.created_at);
            const nextStatus =
              tab === "pending" ? "preparing" : tab === "preparing" ? "ready" : "completed";
            const ctaLabel =
              tab === "pending"
                ? "Start Preparing"
                : tab === "preparing"
                ? "Mark Ready"
                : "Bump / Served";

            return (
              <View className="bg-surface rounded-xl border border-border p-4 gap-3">
                <View className="flex-row items-center justify-between">
                  <Text className="font-mono text-sm text-ink">
                    #{item.order_number || item.order_id.slice(0, 6)} •{" "}
                    {item.table_number || item.table_name || item.order_type || "Order"}
                  </Text>
                  <View className="flex-row items-center gap-1.5">
                    <Clock size={12} color="#737373" />
                    <StatusPill label={timer.text} variant={timer.variant} />
                  </View>
                </View>

                <View className="gap-1.5 py-2 border-y border-border">
                  {(item.items || []).map((line, idx) => {
                    const note = line.instructions || line.notes;
                    return (
                      <View key={idx} className="gap-0.5">
                        <Text className="text-sm font-sans-semibold text-ink">
                          {line.quantity}x {line.product_name || line.name || "Item"}
                        </Text>
                        {note ? (
                          <View className="bg-warning-light self-start px-2 py-0.5 rounded">
                            <Text className="text-[11px] font-sans-bold text-warning-text">
                              {note}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>

                <Pressable
                  onPress={() => advanceTicket(item, nextStatus)}
                  className="h-11 rounded-lg bg-saffron items-center justify-center"
                >
                  <Text className="text-white font-sans-semibold text-xs">{ctaLabel}</Text>
                </Pressable>
              </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}
