import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { apiService } from "../src/services/api";
import { useAuthStore } from "../src/store/authStore";
import type { DashboardSummary } from "../src/types/pos";

function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getRangeDates(range: "today" | "7d" | "30d", now: Date = new Date()): { startDate: string; endDate: string } {
  const endDate = formatDateYmd(now);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === "7d") start.setDate(start.getDate() - 6);
  if (range === "30d") start.setDate(start.getDate() - 29);
  return { startDate: formatDateYmd(start), endDate };
}

export default function ReportsScreen() {
  const router = useRouter();
  const [range, setRange] = useState<"today" | "7d" | "30d">("today");
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const { startDate, endDate } = useMemo(() => getRangeDates(range), [range]);

  const { data, error, refetch } = useQuery<DashboardSummary>({
    queryKey: ["reports", activeBranchId, startDate, endDate],
    queryFn: () => apiService.getReportsSummary(startDate, endDate),
  });

  const totalPayments = (data?.paymentMethods || []).reduce((sum, pm) => sum + Number(pm.total || 0), 0);

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center gap-3">
        <Pressable onPress={() => router.back()} className="min-h-[44px] justify-center">
          <ArrowLeft size={20} color="#171717" />
        </Pressable>
        <Text className="text-base font-sans-bold text-ink">Owner Dashboard & Reports</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <View className="flex-row gap-2">
          {(
            [
              { id: "today", label: "Today" },
              { id: "7d", label: "7 Days" },
              { id: "30d", label: "30 Days" },
            ] as const
          ).map((r) => (
            <Pressable
              key={r.id}
              onPress={() => setRange(r.id)}
              className={`px-4 py-2 rounded-full border ${
                range === r.id ? "bg-saffron border-saffron" : "bg-surface border-border"
              }`}
            >
              <Text
                className={`text-xs font-sans-semibold ${
                  range === r.id ? "text-white" : "text-ink"
                }`}
              >
                {r.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {error ? (
          <View className="bg-surface rounded-xl border border-border p-4 gap-2">
            <Text className="text-sm font-sans-semibold text-ink">Unable to load reports</Text>
            <Text className="text-xs text-ink-muted">
              {(error as Error).message || "Ensure an active branch is configured for reporting."}
            </Text>
            <Pressable onPress={() => refetch()} className="self-start px-3.5 py-2 rounded-lg bg-saffron">
              <Text className="text-xs font-sans-semibold text-white">Retry</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View className="flex-row flex-wrap gap-2.5">
              {[
                { label: "Gross Collected", value: `₹${Number(data?.grossCollected || 0).toLocaleString("en-IN")}` },
                { label: "Bills", value: String(data?.billCount || 0) },
                { label: "Avg Order", value: `₹${Number(data?.avgOrderValue || 0).toFixed(0)}` },
                { label: "Refunded", value: `₹${Number(data?.refunded || 0).toLocaleString("en-IN")}` },
              ].map((kpi) => (
                <View
                  key={kpi.label}
                  className="w-[48%] bg-surface rounded-xl border border-border p-3.5 gap-1"
                >
                  <Text className="text-xs text-ink-muted font-sans-medium">{kpi.label}</Text>
                  <Text className="text-xl font-mono text-ink">{kpi.value}</Text>
                </View>
              ))}
            </View>

            <View className="bg-surface rounded-xl border border-border p-4 gap-3">
              <Text className="text-sm font-sans-bold text-ink">Payment Mix</Text>
              {(data?.paymentMethods || []).length === 0 ? (
                <Text className="text-xs text-ink-muted">No payments in this period</Text>
              ) : (
                (data?.paymentMethods || []).map((pm) => {
                  const pct = totalPayments > 0 ? Math.round((Number(pm.total) / totalPayments) * 100) : 0;
                  return (
                    <View key={pm.method} className="gap-1">
                      <View className="flex-row justify-between">
                        <Text className="text-xs font-sans-semibold text-ink uppercase">{pm.method}</Text>
                        <Text className="text-xs font-mono text-ink-muted">
                          {pct}% • ₹{Number(pm.total).toLocaleString("en-IN")}
                        </Text>
                      </View>
                      <View className="h-2 rounded-full bg-surface-muted overflow-hidden">
                        <View
                          className="h-full bg-saffron rounded-full"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            <View className="bg-surface rounded-xl border border-border p-4 gap-2.5">
              <Text className="text-sm font-sans-bold text-ink">Top Selling Items</Text>
              {(data?.topProducts || []).length === 0 ? (
                <Text className="text-xs text-ink-muted">No item sales in this period</Text>
              ) : (
                (data?.topProducts || []).map((p, idx) => (
                  <View
                    key={p.name}
                    className="flex-row items-center justify-between py-2 border-t border-border"
                  >
                    <Text className="text-xs font-sans-medium text-ink">
                      {idx + 1}. {p.name}
                    </Text>
                    <Text className="font-mono text-xs text-ink-muted">
                      {p.qty} sold • ₹{Number(p.revenue).toLocaleString("en-IN")}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
