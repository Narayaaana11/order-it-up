import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowLeft, Phone, Search, UserPlus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { apiService } from "../src/services/api";
import { useCartStore } from "../src/store/cartStore";
import type { Customer } from "../src/types/pos";

const FALLBACK_CUSTOMERS: Customer[] = [
  { id: "c1", name: "Rohan Mehta", phone: "+91 98765 43210", visits_count: 14, total_spent: 18450 },
  { id: "c2", name: "Ananya Iyer", phone: "+91 98201 11223", visits_count: 6, total_spent: 5420 },
];

export default function CustomersScreen() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const setSelectedCustomer = useCartStore((s) => s.setSelectedCustomer);

  const { data: customers = [], refetch } = useQuery<Customer[]>({
    queryKey: ["customers"],
    queryFn: async () => {
      try {
        const res = await apiService.listCustomers();
        return Array.isArray(res) ? res : res.customers || [];
      } catch {
        return FALLBACK_CUSTOMERS;
      }
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q)
    );
  }, [customers, search]);

  const handleCreate = async () => {
    if (!newName.trim() || !newPhone.trim()) {
      Alert.alert("Required", "Enter customer name and phone.");
      return;
    }
    try {
      const res = await apiService.createCustomer({ name: newName.trim(), phone: newPhone.trim() });
      setSelectedCustomer(res.customer);
      setNewName("");
      setNewPhone("");
      await refetch();
      router.back();
    } catch (err: any) {
      Alert.alert("Error", err?.message || "Could not create customer.");
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center gap-3">
        <Pressable onPress={() => router.back()} className="min-h-[44px] justify-center">
          <ArrowLeft size={20} color="#171717" />
        </Pressable>
        <Text className="text-base font-sans-bold text-ink">Customers & Loyalty CRM</Text>
      </View>

      <View className="p-4 gap-3 flex-1">
        <View className="h-11 px-3 rounded-lg border border-border bg-surface flex-row items-center gap-2">
          <Search size={16} color="#737373" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name or phone..."
            className="flex-1 text-sm text-ink"
          />
        </View>

        {/* Quick Add Customer */}
        <View className="bg-surface rounded-xl border border-border p-3.5 gap-2">
          <Text className="text-xs font-sans-bold text-ink">Quick Add Customer</Text>
          <View className="flex-row gap-2">
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="Name"
              className="flex-1 h-10 px-3 rounded-lg border border-border text-xs text-ink"
            />
            <TextInput
              value={newPhone}
              onChangeText={setNewPhone}
              placeholder="Phone"
              keyboardType="phone-pad"
              className="flex-1 h-10 px-3 rounded-lg border border-border font-mono text-xs text-ink"
            />
            <Pressable
              onPress={handleCreate}
              className="px-3 h-10 rounded-lg bg-saffron items-center justify-center flex-row gap-1"
            >
              <UserPlus size={14} color="#FFFFFF" />
              <Text className="text-xs font-sans-semibold text-white">Add</Text>
            </Pressable>
          </View>
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ gap: 10 }}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => {
                setSelectedCustomer(item);
                router.back();
              }}
              className="bg-surface rounded-xl border border-border p-3.5 flex-row items-center justify-between"
            >
              <View className="gap-1">
                <Text className="text-sm font-sans-semibold text-ink">{item.name}</Text>
                <View className="flex-row items-center gap-1.5">
                  <Phone size={12} color="#737373" />
                  <Text className="font-mono text-xs text-ink-muted">{item.phone}</Text>
                </View>
              </View>
              <View className="items-end">
                <Text className="font-mono text-xs text-ink">
                  ₹{Number(item.total_spent || 0).toLocaleString("en-IN")}
                </Text>
                <Text className="text-[11px] text-ink-muted">{item.visits_count || 0} visits</Text>
              </View>
            </Pressable>
          )}
        />
      </View>
    </SafeAreaView>
  );
}
