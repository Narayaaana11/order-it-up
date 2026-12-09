import BottomSheet from "@gorhom/bottom-sheet";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Minus, Plus, Search, Utensils } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import { FlatList, Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AddonModal } from "../../src/components/AddonModal";
import { CartBottomSheet } from "../../src/components/CartBottomSheet";
import { DietaryBadge } from "../../src/components/DietaryBadge";
import { FloatingCartBar } from "../../src/components/FloatingCartBar";
import { TopAppBar } from "../../src/components/TopAppBar";
import { FALLBACK_CATEGORIES, FALLBACK_PRODUCTS } from "../../src/data/fallbackCatalog";
import { apiService } from "../../src/services/api";
import { flushOutbox, getCachedJson, setCachedJson } from "../../src/services/offlineDb";
import { useAuthStore } from "../../src/store/authStore";
import { useCartStore } from "../../src/store/cartStore";
import type { AddonGroup, Category, Product } from "../../src/types/pos";

export default function PosBillingScreen() {
  const router = useRouter();
  const cartSheetRef = useRef<BottomSheet>(null);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [dietaryFilter, setDietaryFilter] = useState<"all" | "veg" | "non_veg">("all");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);

  const token = useAuthStore((s) => s.token);
  const setOnlineStatus = useAuthStore((s) => s.setOnlineStatus);
  const { items, addItem, updateQuantity } = useCartStore();

  const { data: categories = FALLBACK_CATEGORIES } = useQuery<Category[]>({
    queryKey: ["categories"],
    enabled: Boolean(token),
    queryFn: async () => {
      try {
        const res = await apiService.listCategories();
        const list = Array.isArray(res) ? res : res.categories || [];
        const normalized = [{ id: "all", name: "All" }, ...list];
        await setCachedJson("categories", normalized);
        setOnlineStatus(true);
        return normalized;
      } catch {
        setOnlineStatus(false);
        return (await getCachedJson<Category[]>("categories")) || FALLBACK_CATEGORIES;
      }
    },
  });

  const { data: products = FALLBACK_PRODUCTS, refetch } = useQuery<Product[]>({
    queryKey: ["products"],
    enabled: Boolean(token),
    queryFn: async () => {
      try {
        const res = await apiService.listProducts();
        const list = Array.isArray(res) ? res : res.products || [];
        await setCachedJson("products", list);
        setOnlineStatus(true);
        return list;
      } catch {
        setOnlineStatus(false);
        return (await getCachedJson<Product[]>("products")) || FALLBACK_PRODUCTS;
      }
    },
  });

  const { data: addonGroups = [] } = useQuery<AddonGroup[]>({
    queryKey: ["addon-groups"],
    enabled: Boolean(token),
    queryFn: async () => {
      try {
        const res = await apiService.listAddonGroups();
        return res.addon_groups || [];
      } catch {
        return [];
      }
    },
  });

  const effectiveCategories = useMemo<Category[]>(() => {
    if (categories.length > 1) return categories;
    const seen = new Map<string, Category>();
    for (const p of products) {
      const catId = p.category_id || p.category_name;
      const catName = p.category_name || p.category_id;
      if (catId && catName && !seen.has(catId)) {
        seen.set(catId, { id: catId, name: catName });
      }
    }
    if (seen.size > 0) {
      return [{ id: "all", name: "All" }, ...Array.from(seen.values())];
    }
    return FALLBACK_CATEGORIES;
  }, [categories, products]);

  const getDietaryType = (p: Product): "veg" | "non_veg" | "egg" | null => {
    if (p.dietary_type) return p.dietary_type;
    if (p.tags?.includes("non_veg")) return "non_veg";
    if (p.tags?.includes("egg")) return "egg";
    if (p.tags?.includes("veg")) return "veg";
    return null;
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch =
        selectedCategory === "all" ||
        p.category_id === selectedCategory ||
        p.category_name?.toLowerCase() === selectedCategory.toLowerCase();
      const dietary = getDietaryType(p);
      const dietaryMatch =
        dietaryFilter === "all" || dietary === dietaryFilter;
      const searchMatch =
        !q || p.name.toLowerCase().includes(q) || (p.sku && p.sku.toLowerCase().includes(q));
      return catMatch && dietaryMatch && searchMatch;
    });
  }, [products, selectedCategory, dietaryFilter, search]);

  const qtyByProductId = useMemo(() => {
    const map = new Map<string, { qty: number; lineId: string }>();
    for (const item of items) {
      const prev = map.get(item.product.id);
      map.set(item.product.id, {
        qty: (prev?.qty || 0) + item.quantity,
        lineId: item.lineId,
      });
    }
    return map;
  }, [items]);

  const handleSync = async () => {
    await flushOutbox();
    await refetch();
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <TopAppBar onSyncPress={handleSync} />

      {/* Search & Category Chips */}
      <View className="bg-surface px-4 pt-3 pb-2.5 border-b border-border gap-2.5">
        <View className="h-11 px-3 rounded-lg border border-border bg-surface-muted flex-row items-center gap-2">
          <Search size={16} color="#737373" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search menu items or SKU..."
            placeholderTextColor="#737373"
            className="flex-1 text-sm text-ink font-sans"
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-row">
          <View className="flex-row gap-2 items-center">
            {effectiveCategories.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setSelectedCategory(cat.id)}
                  className={`px-3.5 py-2 rounded-full border ${
                    active ? "bg-saffron border-saffron" : "bg-white border-border"
                  }`}
                >
                  <Text
                    className={`text-xs font-sans-semibold ${
                      active ? "text-white" : "text-ink"
                    }`}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <View className="flex-row gap-2">
          {(
            [
              { id: "all", label: "All Items" },
              { id: "veg", label: "Veg Only" },
              { id: "non_veg", label: "Non-Veg" },
            ] as const
          ).map((f) => {
            const active = dietaryFilter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setDietaryFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg border flex-row items-center gap-1.5 ${
                  active
                    ? "bg-saffron-light border-saffron"
                    : "bg-surface-muted border-border"
                }`}
              >
                {f.id !== "all" ? (
                  <View
                    className={`w-2 h-2 rounded-full ${
                      f.id === "veg" ? "bg-success" : "bg-destructive"
                    }`}
                  />
                ) : null}
                <Text
                  className={`text-[11px] font-sans-semibold ${
                    active ? "text-saffron-hover" : "text-ink-muted"
                  }`}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 2-Column Product Grid */}
      <FlatList
        data={filteredProducts}
        keyExtractor={(item) => item.id}
        numColumns={2}
        contentContainerStyle={{ padding: 12, paddingBottom: 96 }}
        columnWrapperStyle={{ gap: 10, marginBottom: 10 }}
        renderItem={({ item }) => {
          const entry = qtyByProductId.get(item.id);
          const unavailable = item.is_available === false;
          const imgUri = item.image_url || item.image || null;
          const showImg = Boolean(imgUri) && !failedImages[item.id];
          const hasRequiredAddons = Boolean(item.addon_groups?.some((g) => g.is_required));

          const handleCardPress = () => {
            if (unavailable) return;
            if (hasRequiredAddons) {
              setCustomizingProduct(item);
            } else {
              addItem(item);
            }
          };

          return (
            <Pressable
              onPress={handleCardPress}
              style={{ flex: 1, maxWidth: "48.5%" }}
              className="bg-surface rounded-xl border border-border overflow-hidden justify-between"
            >
              <View className="h-24 bg-saffron-light/60 relative">
                {showImg ? (
                  <Image
                    source={{ uri: imgUri! }}
                    className="w-full h-full"
                    resizeMode="cover"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                    }
                  />
                ) : (
                  <View className="flex-1 items-center justify-center">
                    <Utensils size={24} color="#F07928" />
                  </View>
                )}
                <View className="absolute top-2 left-2 bg-white/95 rounded p-0.5">
                  <DietaryBadge type={getDietaryType(item)} />
                </View>
              </View>

              <View className="p-2.5 justify-between flex-1">
                <View className="gap-0.5">
                  {item.sku ? (
                    <Text className="text-[10px] font-mono text-ink-muted">{item.sku}</Text>
                  ) : null}
                  <Text className="text-sm font-sans-semibold text-ink" numberOfLines={2}>
                    {item.name}
                  </Text>
                </View>

                <View className="flex-row items-center justify-between pt-2.5">
                  <Text className="font-mono text-sm text-ink">₹{Number(item.price).toFixed(2)}</Text>
                  {unavailable ? (
                    <Text className="text-[11px] font-sans-semibold text-destructive">86&apos;d</Text>
                  ) : entry ? (
                    <View className="flex-row items-center bg-saffron-light rounded-lg border border-saffron/30">
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          updateQuantity(entry.lineId, -1);
                        }}
                        className="w-7 h-7 items-center justify-center"
                      >
                        <Minus size={12} color="#D96A1A" />
                      </Pressable>
                      <Text className="px-1.5 font-mono text-xs text-saffron-hover">
                        {entry.qty}
                      </Text>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          addItem(item);
                        }}
                        className="w-7 h-7 items-center justify-center"
                      >
                        <Plus size={12} color="#D96A1A" />
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        addItem(item);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-saffron-light border border-saffron/30 min-h-[30px] justify-center"
                    >
                      <Text className="text-xs font-sans-semibold text-saffron-hover">+ Add</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </Pressable>
          );
        }}
      />

      <FloatingCartBar onPress={() => cartSheetRef.current?.expand()} />

      <CartBottomSheet
        ref={cartSheetRef}
        onCheckout={() => {
          cartSheetRef.current?.close();
          router.push("/payment");
        }}
        onSelectTable={() => {
          cartSheetRef.current?.close();
          router.push("/(tabs)/tables");
        }}
        onSelectCustomer={() => {
          cartSheetRef.current?.close();
          router.push("/customers");
        }}
      />

      <AddonModal
        visible={Boolean(customizingProduct)}
        product={customizingProduct}
        addonGroups={addonGroups}
        onClose={() => setCustomizingProduct(null)}
        onConfirm={(prod, mods, notes) => addItem(prod, mods, notes)}
      />
    </SafeAreaView>
  );
}
