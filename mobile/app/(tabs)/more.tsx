import { useRouter } from "expo-router";
import {
  BarChart3,
  Building2,
  ChevronRight,
  Clock,
  LogOut,
  Package,
  Printer,
  Receipt,
  Users,
} from "lucide-react-native";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill } from "../../src/components/StatusPill";
import { TopAppBar } from "../../src/components/TopAppBar";
import { flushOutbox } from "../../src/services/offlineDb";
import { printOrShareReceipt } from "../../src/services/printer";
import { useAuthStore } from "../../src/store/authStore";

export default function MoreScreen() {
  const router = useRouter();
  const { user, branches, activeBranchId, businessName, setActiveBranch, logout } =
    useAuthStore();

  const handleSyncNow = async () => {
    const res = await flushOutbox();
    Alert.alert("Sync Complete", `Synced ${res.synced} queued actions. ${res.remaining} pending.`);
  };

  const handleTestPrint = async () => {
    await printOrShareReceipt({
      businessName,
      orderNumber: "TEST-001",
      orderType: "test",
      items: [{ name: "Test Receipt Item", quantity: 1, unitPrice: 100 }],
      subtotal: 100,
      cgst: 2.5,
      sgst: 2.5,
      discount: 0,
      grandTotal: 105,
      paymentMethod: "upi",
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <TopAppBar title="More & Settings" onSyncPress={handleSyncNow} />

      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
        {/* Staff Profile */}
        <View className="bg-surface rounded-xl border border-border p-4 flex-row items-center justify-between">
          <View className="flex-row items-center gap-3">
            <View className="w-11 h-11 rounded-full bg-saffron-light items-center justify-center">
              <Text className="text-saffron-hover font-sans-bold text-sm">
                {(user?.name || "OI").slice(0, 2).toUpperCase()}
              </Text>
            </View>
            <View>
              <Text className="text-sm font-sans-bold text-ink">{user?.name || "Staff"}</Text>
              <Text className="text-xs text-ink-muted">
                {user?.role || "Cashier"} • {user?.email || "Cloud"}
              </Text>
            </View>
          </View>
          <StatusPill label="Cloud" variant="saffron" />
        </View>

        {/* Active Branch Selector */}
        <View className="bg-surface rounded-xl border border-border p-4 gap-2.5">
          <View className="flex-row items-center gap-2">
            <Building2 size={16} color="#F07928" />
            <Text className="text-sm font-sans-bold text-ink">Active Branch</Text>
          </View>
          {branches.length === 0 ? (
            <Text className="text-xs text-ink-muted">
              No active branches found for this organization yet.
            </Text>
          ) : (
            <View className="flex-row flex-wrap gap-2">
              {branches.map((b) => {
                const active = b.id === activeBranchId;
                return (
                  <Pressable
                    key={b.id}
                    onPress={() => setActiveBranch(b.id)}
                    className={`px-3 py-1.5 rounded-full border ${
                      active ? "bg-saffron border-saffron" : "bg-white border-border"
                    }`}
                  >
                    <Text className={`text-xs font-sans-semibold ${active ? "text-white" : "text-ink"}`}>
                      {b.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* Thermal Printer */}
        <View className="bg-surface rounded-xl border border-border p-4 flex-row items-center justify-between">
          <View className="flex-row items-center gap-3">
            <Printer size={18} color="#171717" />
            <View>
              <Text className="text-sm font-sans-semibold text-ink">80mm Thermal Receipt</Text>
              <Text className="text-xs text-ink-muted">Formatted ESC/POS & Share</Text>
            </View>
          </View>
          <Pressable
            onPress={handleTestPrint}
            className="px-3 py-1.5 rounded-lg border border-border"
          >
            <Text className="text-xs font-sans-semibold text-ink">Test Print</Text>
          </Pressable>
        </View>

        {/* Directory Links */}
        <View className="bg-surface rounded-xl border border-border overflow-hidden">
          {[
            { label: "Bill, GST & UPI Settings", icon: Receipt, route: "/bill-settings" as const },
            { label: "Cash Drawer & Shifts", icon: Clock, route: "/shifts" as const },
            { label: "Owner Dashboard & Reports", icon: BarChart3, route: "/reports" as const },
            { label: "Products & Inventory Stock", icon: Package, route: "/inventory" as const },
            { label: "Customers & Loyalty CRM", icon: Users, route: "/customers" as const },
          ].map((row, idx) => {
            const Icon = row.icon;
            return (
              <Pressable
                key={row.route}
                onPress={() => router.push(row.route)}
                className={`px-4 py-3.5 flex-row items-center justify-between ${
                  idx > 0 ? "border-t border-border" : ""
                }`}
              >
                <View className="flex-row items-center gap-3">
                  <Icon size={18} color="#F07928" />
                  <Text className="text-sm font-sans-medium text-ink">{row.label}</Text>
                </View>
                <ChevronRight size={16} color="#737373" />
              </Pressable>
            );
          })}
        </View>

        {/* Logout */}
        <Pressable
          onPress={async () => {
            await logout();
            router.replace("/login");
          }}
          className="h-12 rounded-xl border border-destructive/30 bg-destructive-light flex-row items-center justify-center gap-2"
        >
          <LogOut size={16} color="#B91C1C" />
          <Text className="text-sm font-sans-semibold text-destructive-text">
            Lock / Logout POS
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
