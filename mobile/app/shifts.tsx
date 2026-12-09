import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowLeft, Lock, Unlock } from "lucide-react-native";
import { useState } from "react";
import { Alert, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill } from "../src/components/StatusPill";
import { apiService } from "../src/services/api";

export default function ShiftsScreen() {
  const router = useRouter();
  const [openingCash, setOpeningCash] = useState("1000");
  const [countedCash, setCountedCash] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: shiftData, refetch: refetchShift } = useQuery({
    queryKey: ["current-shift"],
    queryFn: async () => {
      try {
        return await apiService.getCurrentShift();
      } catch {
        return { session: null };
      }
    },
  });

  const { data: closuresData, refetch: refetchClosures, error: closuresError } = useQuery({
    queryKey: ["cash-closures"],
    queryFn: () => apiService.listCashClosures(),
  });

  const activeSession = shiftData?.session || null;
  const closures = closuresData?.closures || [];

  const handleOpenShift = async () => {
    const amount = Number(openingCash);
    if (!Number.isFinite(amount) || amount < 0) {
      Alert.alert("Invalid Amount", "Enter a valid opening cash float.");
      return;
    }
    setBusy(true);
    try {
      await apiService.openShift(amount);
      await refetchShift();
      Alert.alert("Shift Opened", `Opening float ₹${amount.toFixed(2)} recorded.`);
    } catch (err: any) {
      Alert.alert("Open Shift Failed", err?.message || "Unable to open shift.");
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async () => {
    const actual = Number(countedCash);
    if (!Number.isFinite(actual) || actual < 0) {
      Alert.alert("Invalid Cash Count", "Enter counted cash in drawer.");
      return;
    }
    setBusy(true);
    try {
      await apiService.closeShift({
        actual_cash: actual,
        opening_cash: activeSession?.opening_cash ?? Number(openingCash || 0),
        notes: notes.trim() || undefined,
      });
      setCountedCash("");
      setNotes("");
      await Promise.all([refetchShift(), refetchClosures()]);
      Alert.alert("Z-Report Closed", "Shift closure submitted to Cloud.");
    } catch (err: any) {
      Alert.alert("Close Shift Failed", err?.message || "Unable to close shift.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center gap-3">
        <Pressable onPress={() => router.back()} className="min-h-[44px] justify-center">
          <ArrowLeft size={20} color="#171717" />
        </Pressable>
        <Text className="text-base font-sans-bold text-ink">Cash Drawer & Shifts</Text>
      </View>

      <View className="p-4 gap-3 flex-1">
        {/* Active Shift Card */}
        <View className="bg-surface rounded-xl border border-border p-4 gap-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-sans-bold text-ink">Current Register Shift</Text>
            <StatusPill
              label={activeSession?.status === "open" ? "Shift Open" : "No Open Shift"}
              variant={activeSession?.status === "open" ? "success" : "neutral"}
            />
          </View>

          {activeSession?.status === "open" ? (
            <View className="gap-2.5">
              <Text className="text-xs text-ink-muted font-mono">
                Opening Float: ₹{Number(activeSession.opening_cash || 0).toFixed(2)}
              </Text>
              <TextInput
                value={countedCash}
                onChangeText={setCountedCash}
                keyboardType="decimal-pad"
                placeholder="Counted Cash in Drawer (₹)"
                className="h-11 px-3 rounded-lg border border-border font-mono text-sm text-ink"
              />
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Closure notes (optional)"
                className="h-11 px-3 rounded-lg border border-border text-sm text-ink"
              />
              <Pressable
                onPress={handleCloseShift}
                disabled={busy}
                className="h-11 rounded-lg bg-saffron flex-row items-center justify-center gap-2"
              >
                <Lock size={15} color="#FFFFFF" />
                <Text className="text-white font-sans-semibold text-xs">
                  {busy ? "Submitting..." : "Close Shift (Z-Report)"}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View className="gap-2.5">
              <TextInput
                value={openingCash}
                onChangeText={setOpeningCash}
                keyboardType="decimal-pad"
                placeholder="Opening Float (₹)"
                className="h-11 px-3 rounded-lg border border-border font-mono text-sm text-ink"
              />
              <Pressable
                onPress={handleOpenShift}
                disabled={busy}
                className="h-11 rounded-lg bg-saffron flex-row items-center justify-center gap-2"
              >
                <Unlock size={15} color="#FFFFFF" />
                <Text className="text-white font-sans-semibold text-xs">
                  {busy ? "Opening..." : "Open Cash Shift"}
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Closure History */}
        <Text className="text-xs font-sans-bold text-ink-muted uppercase px-1">
          Recent Z-Closures
        </Text>

        {closuresError ? (
          <View className="bg-surface rounded-xl border border-border p-4 gap-2">
            <Text className="text-xs text-ink-muted">
              {(closuresError as Error).message || "Unable to load shift closures for this branch."}
            </Text>
            <Pressable onPress={() => refetchClosures()} className="self-start px-3 py-1.5 rounded-lg bg-saffron-light">
              <Text className="text-xs font-sans-semibold text-saffron-hover">Retry</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={closures}
            keyExtractor={(c) => c.id}
            contentContainerStyle={{ gap: 10 }}
            ListEmptyComponent={
              <Text className="text-center text-xs text-ink-muted py-8">No closures recorded yet</Text>
            }
            renderItem={({ item }) => (
              <View className="bg-surface rounded-xl border border-border p-3.5 gap-1.5">
                <View className="flex-row justify-between items-center">
                  <Text className="font-mono text-sm text-ink">Z-#{item.z_number}</Text>
                  <Text className="text-xs text-ink-muted">{item.business_date}</Text>
                </View>
                <Text className="font-mono text-xs text-ink">
                  Gross: ₹{Number(item.gross_sales).toFixed(2)} • Counted: ₹
                  {Number(item.counted_cash).toFixed(2)}
                </Text>
                <Text className="text-[11px] text-ink-muted">
                  Closed by {item.closed_by} • Variance ₹{Number(item.variance).toFixed(2)}
                </Text>
              </View>
            )}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
