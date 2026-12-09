import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowRightLeft, Layers, Plus, Trash2, Users, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill, type PillVariant } from "../../src/components/StatusPill";
import { TopAppBar } from "../../src/components/TopAppBar";
import { apiService } from "../../src/services/api";
import { getCachedJson, setCachedJson } from "../../src/services/offlineDb";
import { useAuthStore } from "../../src/store/authStore";
import { useCartStore } from "../../src/store/cartStore";
import type { DiningTable } from "../../src/types/pos";

const STATUS_STYLE: Record<string, { border: string; pill: PillVariant; label: string }> = {
  available: { border: "border-l-success", pill: "success", label: "Available" },
  occupied: { border: "border-l-saffron", pill: "saffron", label: "Occupied" },
  billing: { border: "border-l-warning", pill: "warning", label: "Billing" },
  reserved: { border: "border-l-ink-muted", pill: "neutral", label: "Reserved" },
};

function confirmAction(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: "Remove", style: "destructive", onPress: onConfirm },
  ]);
}

export default function TablesScreen() {
  const router = useRouter();
  const [selectedFloor, setSelectedFloor] = useState("All");
  const [customFloors, setCustomFloors] = useState<string[]>([]);
  const [activeTable, setActiveTable] = useState<DiningTable | null>(null);
  const [transferModalOpen, setTransferModalOpen] = useState(false);

  // Add Table modal state
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [newTableNumber, setNewTableNumber] = useState("");
  const [newCapacity, setNewCapacity] = useState("4");
  const [newTableFloor, setNewTableFloor] = useState("Ground");
  const [savingTable, setSavingTable] = useState(false);
  const [tableError, setTableError] = useState<string | null>(null);

  // Manage Floors modal state
  const [floorModalOpen, setFloorModalOpen] = useState(false);
  const [newFloorName, setNewFloorName] = useState("");

  const token = useAuthStore((s) => s.token);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const setOnlineStatus = useAuthStore((s) => s.setOnlineStatus);
  const { setSelectedTable, setOrderType } = useCartStore();

  const { data: tables = [], error, refetch } = useQuery<DiningTable[]>({
    queryKey: ["tables", activeBranchId],
    enabled: Boolean(token && activeBranchId),
    queryFn: async () => {
      try {
        const res = await apiService.listTables();
        const list = Array.isArray(res) ? res : res.tables || [];
        await setCachedJson("tables", list);
        setOnlineStatus(true);
        return list;
      } catch (err: any) {
        const cached = await getCachedJson<DiningTable[]>("tables");
        if (cached) return cached;
        throw err;
      }
    },
  });

  const tableFloorNames = useMemo(
    () =>
      Array.from(
        new Set(
          tables.map((t) => t.floor_name || t.floor || t.section || "Ground")
        )
      ),
    [tables]
  );

  const assignableFloors = useMemo(() => {
    const merged = Array.from(new Set([...tableFloorNames, ...customFloors]));
    return merged.length > 0 ? merged : ["Ground"];
  }, [tableFloorNames, customFloors]);

  const floors = useMemo(() => ["All", ...assignableFloors], [assignableFloors]);

  const filteredTables = useMemo(
    () =>
      tables.filter(
        (t) =>
          selectedFloor === "All" ||
          (t.floor_name || t.floor || t.section || "Ground") === selectedFloor
      ),
    [tables, selectedFloor]
  );

  const handleOpenOrder = (table: DiningTable) => {
    setOrderType("dine_in");
    setSelectedTable(table);
    router.push("/(tabs)");
  };

  const handleStatusChange = async (table: DiningTable, nextStatus: string) => {
    try {
      await apiService.updateTableStatus(table.id, nextStatus);
      setActiveTable({ ...table, status: nextStatus });
      await refetch();
    } catch (err: any) {
      Alert.alert("Update Failed", err?.message || "Unable to update table status.");
    }
  };

  const handleTransfer = async (target: DiningTable) => {
    if (!activeTable) return;
    try {
      await Promise.all([
        apiService.updateTableStatus(activeTable.id, "available"),
        apiService.updateTableStatus(target.id, "occupied"),
      ]);
      setSelectedTable(target);
      setActiveTable(target);
      setTransferModalOpen(false);
      await refetch();
      Alert.alert("Table Transferred", `Moved from ${activeTable.table_number} to ${target.table_number}.`);
    } catch (err: any) {
      Alert.alert("Transfer Failed", err?.message || "Unable to transfer table.");
    }
  };

  const openAddTableModal = () => {
    const nextNum = tables.length + 1;
    setNewTableNumber(`T-${String(nextNum).padStart(2, "0")}`);
    setNewCapacity("4");
    setNewTableFloor(selectedFloor !== "All" ? selectedFloor : assignableFloors[0] || "Ground");
    setTableError(null);
    setAddTableOpen(true);
  };

  const handleCreateTable = async () => {
    const trimmedNum = newTableNumber.trim();
    if (!trimmedNum) {
      setTableError("Table number is required");
      return;
    }
    const cap = Math.max(1, Number.parseInt(newCapacity, 10) || 4);
    const floor = newTableFloor.trim() || "Ground";
    setSavingTable(true);
    setTableError(null);
    try {
      await apiService.createTable({
        table_number: trimmedNum,
        capacity: cap,
        floor,
        section: floor,
      });
      if (!assignableFloors.includes(floor)) {
        setCustomFloors((prev) => [...prev, floor]);
      }
      setAddTableOpen(false);
      await refetch();
    } catch (err: any) {
      setTableError(err?.message || "Failed to add table.");
    } finally {
      setSavingTable(false);
    }
  };

  const handleRemoveTable = (table: DiningTable) => {
    confirmAction(
      "Remove Table",
      `Remove ${table.table_number} from this branch?`,
      async () => {
        try {
          await apiService.deactivateTable(table.id);
          if (activeTable?.id === table.id) setActiveTable(null);
          await refetch();
        } catch (err: any) {
          Alert.alert("Remove Failed", err?.message || "Unable to remove table.");
        }
      }
    );
  };

  const handleAddFloor = () => {
    const name = newFloorName.trim();
    if (!name) return;
    if (!assignableFloors.includes(name)) {
      setCustomFloors((prev) => [...prev, name]);
    }
    setSelectedFloor(name);
    setNewFloorName("");
  };

  const handleRemoveFloor = (floorName: string) => {
    const floorTables = tables.filter(
      (t) => (t.floor_name || t.floor || t.section || "Ground") === floorName
    );
    if (floorTables.length === 0) {
      setCustomFloors((prev) => prev.filter((f) => f !== floorName));
      if (selectedFloor === floorName) setSelectedFloor("All");
      return;
    }
    confirmAction(
      `Remove Floor "${floorName}"`,
      `This will also remove ${floorTables.length} table(s) on ${floorName}. Continue?`,
      async () => {
        try {
          await Promise.all(floorTables.map((t) => apiService.deactivateTable(t.id)));
          setCustomFloors((prev) => prev.filter((f) => f !== floorName));
          if (selectedFloor === floorName) setSelectedFloor("All");
          setActiveTable(null);
          await refetch();
        } catch (err: any) {
          Alert.alert("Remove Floor Failed", err?.message || "Unable to remove floor tables.");
        }
      }
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <TopAppBar onSyncPress={() => refetch()} />

      {/* Floor Tabs + Add Table / Manage Floors Controls */}
      <View className="bg-surface px-4 py-2.5 border-b border-border gap-2">
        <View className="flex-row items-center justify-between gap-2">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-1">
            <View className="flex-row gap-2">
              {floors.map((floor) => {
                const active = selectedFloor === floor;
                return (
                  <Pressable
                    key={floor}
                    onPress={() => setSelectedFloor(floor)}
                    className={`px-3.5 py-1.5 rounded-full border ${
                      active ? "bg-saffron border-saffron" : "bg-white border-border"
                    }`}
                  >
                    <Text
                      className={`text-xs font-sans-semibold ${
                        active ? "text-white" : "text-ink"
                      }`}
                    >
                      {floor}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <View className="flex-row items-center gap-1.5">
            <Pressable
              onPress={() => setFloorModalOpen(true)}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-white flex-row items-center gap-1"
            >
              <Layers size={13} color="#171717" />
              <Text className="text-[11px] font-sans-semibold text-ink">Floors</Text>
            </Pressable>
            <Pressable
              onPress={openAddTableModal}
              className="px-2.5 py-1.5 rounded-lg bg-saffron flex-row items-center gap-1"
            >
              <Plus size={13} color="#FFFFFF" />
              <Text className="text-[11px] font-sans-semibold text-white">Add Table</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {error && tables.length === 0 ? (
        <View className="m-4 bg-surface rounded-xl border border-border p-5 items-center gap-2.5">
          <Text className="text-sm font-sans-semibold text-ink">Unable to load tables</Text>
          <Text className="text-xs text-ink-muted text-center">
            {(error as Error).message || "Ensure an active branch is configured for your store."}
          </Text>
          <Pressable
            onPress={() => refetch()}
            className="px-4 py-2 rounded-lg bg-saffron mt-1"
          >
            <Text className="text-xs font-sans-semibold text-white">Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filteredTables}
          keyExtractor={(t) => t.id}
          numColumns={2}
          contentContainerStyle={{ padding: 12, paddingBottom: 90 }}
          columnWrapperStyle={{ gap: 10, marginBottom: 10 }}
          ListEmptyComponent={
            <View className="py-12 items-center gap-2">
              <Text className="text-sm font-sans-medium text-ink-muted">
                No tables on {selectedFloor === "All" ? "this branch" : selectedFloor}
              </Text>
              <Pressable
                onPress={openAddTableModal}
                className="px-4 py-2 rounded-lg bg-saffron mt-1 flex-row items-center gap-1.5"
              >
                <Plus size={14} color="#FFFFFF" />
                <Text className="text-xs font-sans-semibold text-white">Add Table</Text>
              </Pressable>
            </View>
          }
          renderItem={({ item }) => {
            const meta = STATUS_STYLE[item.status] || STATUS_STYLE.available;
            const isSelected = activeTable?.id === item.id;
            return (
              <Pressable
                onPress={() => setActiveTable(item)}
                style={{ flex: 1, maxWidth: "48.5%" }}
                className={`bg-surface rounded-xl border border-l-4 p-3.5 gap-2 min-h-[120px] justify-between ${
                  meta.border
                } ${isSelected ? "border-saffron" : "border-border"}`}
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-base font-sans-bold text-ink">{item.table_number}</Text>
                  <StatusPill label={meta.label} variant={meta.pill} />
                </View>

                <View className="flex-row items-center gap-1.5">
                  <Users size={13} color="#737373" />
                  <Text className="text-xs text-ink-muted font-sans">
                    {item.capacity} Seats {item.waiter_name ? `• ${item.waiter_name}` : ""}
                  </Text>
                </View>

                <View className="flex-row items-center justify-between">
                  {(item.running_total ?? item.current_order_total) ? (
                    <Text className="font-mono text-sm text-ink">
                      ₹{Number(item.running_total ?? item.current_order_total).toFixed(2)}
                    </Text>
                  ) : (
                    <Text className="text-[11px] text-ink-muted font-sans">
                      {item.status === "occupied"
                        ? "In service"
                        : item.status === "billing"
                        ? "Billing pending"
                        : item.status === "reserved"
                        ? "Reserved"
                        : "Ready for seating"}
                    </Text>
                  )}
                  <Text className="text-[10px] font-sans-medium text-ink-muted">
                    {item.floor_name || item.floor || item.section || "Ground"}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {activeTable ? (
        <View className="bg-surface border-t border-border px-4 py-3 gap-2">
          <View className="flex-row gap-2">
            {(["available", "occupied", "billing"] as const).map((st) => (
              <Pressable
                key={st}
                onPress={() => handleStatusChange(activeTable, st)}
                className={`flex-1 py-2 rounded-lg border items-center ${
                  activeTable.status === st ? "bg-saffron-light border-saffron" : "border-border"
                }`}
              >
                <Text className="text-[11px] font-sans-semibold capitalize text-ink">{st}</Text>
              </Pressable>
            ))}
          </View>
          <View className="flex-row gap-2">
            <Pressable
              onPress={() => handleOpenOrder(activeTable)}
              className="flex-1 h-11 rounded-lg bg-saffron items-center justify-center"
            >
              <Text className="text-white font-sans-semibold text-xs">
                Open Order ({activeTable.table_number})
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTransferModalOpen(true)}
              className="px-3 h-11 rounded-lg border border-border flex-row items-center gap-1 bg-white"
            >
              <ArrowRightLeft size={13} color="#171717" />
              <Text className="text-ink font-sans-semibold text-xs">Transfer</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setSelectedTable(activeTable);
                router.push("/payment");
              }}
              className="px-3 h-11 rounded-lg border border-border items-center justify-center bg-white"
            >
              <Text className="text-ink font-sans-semibold text-xs">Settle</Text>
            </Pressable>
            <Pressable
              onPress={() => handleRemoveTable(activeTable)}
              className="w-11 h-11 rounded-lg border border-destructive/30 bg-destructive-light items-center justify-center"
            >
              <Trash2 size={15} color="#B91C1C" />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Transfer Modal */}
      <Modal
        visible={transferModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTransferModalOpen(false)}
      >
        <View className="flex-1 bg-black/45 justify-center px-5">
          <View className="bg-surface rounded-xl p-4 gap-3 max-h-[70%]">
            <Text className="text-base font-sans-bold text-ink">
              Transfer {activeTable?.table_number} to:
            </Text>
            <FlatList
              data={tables.filter((t) => t.id !== activeTable?.id)}
              keyExtractor={(t) => t.id}
              contentContainerStyle={{ gap: 8 }}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => handleTransfer(item)}
                  className="p-3 rounded-lg border border-border flex-row items-center justify-between"
                >
                  <Text className="text-sm font-sans-semibold text-ink">{item.table_number}</Text>
                  <StatusPill
                    label={item.status}
                    variant={item.status === "available" ? "success" : "neutral"}
                  />
                </Pressable>
              )}
            />
            <Pressable
              onPress={() => setTransferModalOpen(false)}
              className="h-11 rounded-lg border border-border items-center justify-center"
            >
              <Text className="text-xs font-sans-semibold text-ink">Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Add Table Modal */}
      <Modal
        visible={addTableOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddTableOpen(false)}
      >
        <View className="flex-1 bg-black/45 justify-center px-5">
          <View className="bg-surface rounded-2xl p-4 gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-sans-bold text-ink">Add Dining Table</Text>
              <Pressable onPress={() => setAddTableOpen(false)} className="p-1">
                <X size={18} color="#737373" />
              </Pressable>
            </View>

            {tableError ? (
              <View className="px-3 py-2 rounded-lg bg-destructive-light border border-destructive/30">
                <Text className="text-xs text-destructive-text">{tableError}</Text>
              </View>
            ) : null}

            <View className="gap-1">
              <Text className="text-xs font-sans-medium text-ink-muted">Table Number / Name</Text>
              <TextInput
                value={newTableNumber}
                onChangeText={setNewTableNumber}
                placeholder="e.g. T-05"
                className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
              />
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-sans-medium text-ink-muted">Seats / Capacity</Text>
              <View className="flex-row gap-2">
                {["2", "4", "6", "8"].map((cap) => {
                  const active = newCapacity === cap;
                  return (
                    <Pressable
                      key={cap}
                      onPress={() => setNewCapacity(cap)}
                      className={`flex-1 py-2 rounded-lg border items-center ${
                        active ? "bg-saffron-light border-saffron" : "bg-white border-border"
                      }`}
                    >
                      <Text
                        className={`text-xs font-mono font-semibold ${
                          active ? "text-saffron-hover" : "text-ink"
                        }`}
                      >
                        {cap}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-sans-medium text-ink-muted">Floor / Section</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {assignableFloors.map((f) => {
                    const active = newTableFloor === f;
                    return (
                      <Pressable
                        key={f}
                        onPress={() => setNewTableFloor(f)}
                        className={`px-3 py-1.5 rounded-full border ${
                          active ? "bg-saffron border-saffron" : "bg-white border-border"
                        }`}
                      >
                        <Text
                          className={`text-xs font-sans-semibold ${
                            active ? "text-white" : "text-ink"
                          }`}
                        >
                          {f}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
              <TextInput
                value={newTableFloor}
                onChangeText={setNewTableFloor}
                placeholder="Or type new floor name (e.g. Rooftop)"
                className="h-10 px-3 rounded-lg border border-border bg-surface-muted text-xs text-ink"
              />
            </View>

            <View className="flex-row gap-2 pt-1">
              <Pressable
                onPress={() => setAddTableOpen(false)}
                className="flex-1 h-11 rounded-lg border border-border items-center justify-center"
              >
                <Text className="text-xs font-sans-semibold text-ink">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleCreateTable}
                disabled={savingTable}
                className="flex-1 h-11 rounded-lg bg-saffron items-center justify-center"
              >
                <Text className="text-xs font-sans-bold text-white">
                  {savingTable ? "Adding..." : "Create Table"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manage Floors Modal */}
      <Modal
        visible={floorModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFloorModalOpen(false)}
      >
        <View className="flex-1 bg-black/45 justify-center px-5">
          <View className="bg-surface rounded-2xl p-4 gap-3 max-h-[75%]">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-sans-bold text-ink">Manage Floors</Text>
              <Pressable onPress={() => setFloorModalOpen(false)} className="p-1">
                <X size={18} color="#737373" />
              </Pressable>
            </View>

            <View className="flex-row gap-2">
              <TextInput
                value={newFloorName}
                onChangeText={setNewFloorName}
                placeholder="New floor (e.g. First Floor, Patio)"
                className="flex-1 h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
              />
              <Pressable
                onPress={handleAddFloor}
                className="px-4 h-11 rounded-lg bg-saffron items-center justify-center"
              >
                <Text className="text-xs font-sans-bold text-white">Add</Text>
              </Pressable>
            </View>

            <ScrollView className="max-h-64">
              <View className="gap-2">
                {assignableFloors.map((floor) => {
                  const count = tables.filter(
                    (t) => (t.floor_name || t.floor || t.section || "Ground") === floor
                  ).length;
                  return (
                    <View
                      key={floor}
                      className="px-3 py-2.5 rounded-lg border border-border flex-row items-center justify-between bg-surface-muted"
                    >
                      <View>
                        <Text className="text-sm font-sans-semibold text-ink">{floor}</Text>
                        <Text className="text-[11px] text-ink-muted">
                          {count} {count === 1 ? "table" : "tables"}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => handleRemoveFloor(floor)}
                        className="px-2.5 py-1.5 rounded-lg border border-destructive/30 bg-destructive-light flex-row items-center gap-1"
                      >
                        <Trash2 size={12} color="#B91C1C" />
                        <Text className="text-[11px] font-sans-semibold text-destructive-text">
                          Remove
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            </ScrollView>

            <Pressable
              onPress={() => setFloorModalOpen(false)}
              className="h-11 rounded-lg border border-border items-center justify-center"
            >
              <Text className="text-xs font-sans-semibold text-ink">Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
