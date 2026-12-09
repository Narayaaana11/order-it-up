import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { AlertTriangle, ArrowLeft, Pencil, Plus, Search, Trash2, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill } from "../src/components/StatusPill";
import { apiService } from "../src/services/api";
import { useAuthStore } from "../src/store/authStore";
import type { Category, InventoryIngredient, Product } from "../src/types/pos";

type InventoryTab = "products" | "ingredients";
type DietaryChoice = "veg" | "non_veg" | "egg";

function confirmDelete(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: onConfirm },
  ]);
}

function showAlert(title: string, message: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.alert(message);
  } else {
    Alert.alert(title, message);
  }
}

export default function InventoryScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<InventoryTab>("products");
  const [search, setSearch] = useState("");
  const activeBranchId = useAuthStore((s) => s.activeBranchId);

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prodName, setProdName] = useState("");
  const [prodPrice, setProdPrice] = useState("");
  const [prodSku, setProdSku] = useState("");
  const [prodCategoryId, setProdCategoryId] = useState<string | null>(null);
  const [prodDietary, setProdDietary] = useState<DietaryChoice>("veg");
  const [prodAvailable, setProdAvailable] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Ingredient modal state
  const [ingredientModalOpen, setIngredientModalOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<InventoryIngredient | null>(null);
  const [ingName, setIngName] = useState("");
  const [ingUnit, setIngUnit] = useState("kg");
  const [ingStock, setIngStock] = useState("0");
  const [ingPar, setIngPar] = useState("5");
  const [ingCategory, setIngCategory] = useState("");
  const [savingIngredient, setSavingIngredient] = useState(false);

  const {
    data: products = [],
    error: productsError,
    refetch: refetchProducts,
  } = useQuery<Product[]>({
    queryKey: ["products"],
    queryFn: async () => {
      const res = await apiService.listProducts();
      return Array.isArray(res) ? res : res.products || [];
    },
  });

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: async () => {
      const res = await apiService.listCategories();
      return Array.isArray(res) ? res : res.categories || [];
    },
  });

  const {
    data: ingredients = [],
    error: ingredientsError,
    refetch: refetchIngredients,
  } = useQuery<InventoryIngredient[]>({
    queryKey: ["inventory", activeBranchId],
    queryFn: async () => {
      const res = await apiService.listInventory();
      return Array.isArray(res) ? res : res.ingredients || [];
    },
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.category_name || "").toLowerCase().includes(q)
    );
  }, [products, search]);

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter(
      (i) => !q || i.name.toLowerCase().includes(q) || (i.sku || "").toLowerCase().includes(q)
    );
  }, [ingredients, search]);

  const lowCount = ingredients.filter(
    (i) => i.current_stock <= (i.par_level ?? i.minimum_stock ?? 0)
  ).length;

  const openAddProduct = () => {
    setEditingProduct(null);
    setProdName("");
    setProdPrice("");
    setProdSku("");
    setProdCategoryId(categories[0]?.id || null);
    setProdDietary("veg");
    setProdAvailable(true);
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setProdName(p.name);
    setProdPrice(String(p.price ?? ""));
    setProdSku(p.sku || "");
    setProdCategoryId(p.category_id || null);
    const resolvedDietary: DietaryChoice =
      p.dietary_type === "non_veg" || p.tags?.includes("non_veg")
        ? "non_veg"
        : p.dietary_type === "egg" || p.tags?.includes("egg")
        ? "egg"
        : "veg";
    setProdDietary(resolvedDietary);
    setProdAvailable(p.is_available !== false);
    setProductModalOpen(true);
  };

  const handleSaveProduct = async () => {
    const name = prodName.trim();
    const price = Number.parseFloat(prodPrice);
    if (!name) {
      showAlert("Validation", "Product name is required.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      showAlert("Validation", "Enter a valid price.");
      return;
    }
    setSavingProduct(true);
    try {
      const payload = {
        name,
        price,
        sku: prodSku.trim() || undefined,
        category_id: prodCategoryId || null,
        dietary_type: prodDietary,
        tags: [prodDietary],
        is_available: prodAvailable,
      };
      if (editingProduct) {
        await apiService.updateProduct(editingProduct.id, payload);
      } else {
        await apiService.createProduct(payload);
      }
      setProductModalOpen(false);
      await Promise.all([
        refetchProducts(),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
      ]);
    } catch (err: any) {
      showAlert("Save Failed", err?.message || "Unable to save product.");
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = (p: Product) => {
    confirmDelete("Delete Product", `Delete "${p.name}" from menu?`, async () => {
      try {
        await apiService.deleteProduct(p.id);
        setProductModalOpen(false);
        await Promise.all([
          refetchProducts(),
          queryClient.invalidateQueries({ queryKey: ["products"] }),
        ]);
      } catch (err: any) {
        showAlert("Delete Failed", err?.message || "Unable to delete product.");
      }
    });
  };

  const openAddIngredient = () => {
    setEditingIngredient(null);
    setIngName("");
    setIngUnit("kg");
    setIngStock("0");
    setIngPar("5");
    setIngCategory("");
    setIngredientModalOpen(true);
  };

  const openEditIngredient = (ing: InventoryIngredient) => {
    setEditingIngredient(ing);
    setIngName(ing.name);
    setIngUnit(ing.unit || "kg");
    setIngStock(String(ing.current_stock ?? 0));
    setIngPar(String(ing.par_level ?? ing.minimum_stock ?? 0));
    setIngCategory(ing.category || "");
    setIngredientModalOpen(true);
  };

  const handleSaveIngredient = async () => {
    const name = ingName.trim();
    if (!name) {
      showAlert("Validation", "Ingredient name is required.");
      return;
    }
    const current_stock = Math.max(0, Number.parseFloat(ingStock) || 0);
    const par_level = Math.max(0, Number.parseFloat(ingPar) || 0);
    setSavingIngredient(true);
    try {
      const payload = {
        name,
        unit: ingUnit.trim() || "kg",
        current_stock,
        par_level,
        minimum_stock: par_level,
        category: ingCategory.trim() || undefined,
      };
      if (editingIngredient) {
        await apiService.updateIngredient(editingIngredient.id, payload);
      } else {
        await apiService.createIngredient(payload);
      }
      setIngredientModalOpen(false);
      await refetchIngredients();
    } catch (err: any) {
      showAlert("Save Failed", err?.message || "Unable to save ingredient.");
    } finally {
      setSavingIngredient(false);
    }
  };

  const handleDeleteIngredient = (ing: InventoryIngredient) => {
    confirmDelete("Delete Ingredient", `Delete "${ing.name}"?`, async () => {
      try {
        await apiService.deleteIngredient(ing.id);
        setIngredientModalOpen(false);
        await refetchIngredients();
      } catch (err: any) {
        showAlert("Delete Failed", err?.message || "Unable to delete ingredient.");
      }
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top"]}>
      <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center justify-between">
        <View className="flex-row items-center gap-3">
          <Pressable onPress={() => router.back()} className="min-h-[44px] justify-center">
            <ArrowLeft size={20} color="#171717" />
          </Pressable>
          <Text className="text-base font-sans-bold text-ink">Products & Inventory Stock</Text>
        </View>
        <Pressable
          onPress={tab === "products" ? openAddProduct : openAddIngredient}
          className="px-3 py-1.5 rounded-lg bg-saffron flex-row items-center gap-1"
        >
          <Plus size={14} color="#FFFFFF" />
          <Text className="text-xs font-sans-semibold text-white">
            {tab === "products" ? "Add Product" : "Add Ingredient"}
          </Text>
        </Pressable>
      </View>

      <View className="bg-surface px-4 py-2.5 border-b border-border flex-row gap-2">
        {(
          [
            { id: "products", label: `Menu Products (${products.length})` },
            { id: "ingredients", label: `Ingredients (${ingredients.length})` },
          ] as Array<{ id: InventoryTab; label: string }>
        ).map((t) => {
          const active = tab === t.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              className={`flex-1 py-2 rounded-lg items-center ${
                active ? "bg-saffron-light border border-saffron/30" : "bg-surface-muted"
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

      <View className="p-4 gap-3 flex-1">
        <View className="h-11 px-3 rounded-lg border border-border bg-surface flex-row items-center gap-2">
          <Search size={16} color="#737373" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={
              tab === "products"
                ? "Search product, SKU, or category..."
                : "Search ingredient or SKU..."
            }
            className="flex-1 text-sm text-ink"
          />
        </View>

        {tab === "products" ? (
          productsError && products.length === 0 ? (
            <View className="bg-surface rounded-xl border border-border p-4 gap-2">
              <Text className="text-sm font-sans-semibold text-ink">Products unavailable</Text>
              <Text className="text-xs text-ink-muted">
                {(productsError as Error).message || "Unable to load products from Cloud."}
              </Text>
              <Pressable
                onPress={() => refetchProducts()}
                className="self-start px-3.5 py-2 rounded-lg bg-saffron"
              >
                <Text className="text-xs font-sans-semibold text-white">Retry</Text>
              </Pressable>
            </View>
          ) : (
            <FlatList
              data={filteredProducts}
              keyExtractor={(p) => p.id}
              contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
              ListEmptyComponent={
                <Text className="text-center text-xs text-ink-muted py-10">No products found</Text>
              }
              renderItem={({ item }) => {
                const available = item.is_available !== false;
                return (
                  <View className="bg-surface rounded-xl border border-border p-3.5 flex-row items-center justify-between">
                    <Pressable onPress={() => openEditProduct(item)} className="flex-1 gap-1 pr-3">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="text-sm font-sans-semibold text-ink">{item.name}</Text>
                        <Pencil size={12} color="#737373" />
                      </View>
                      <Text className="text-xs text-ink-muted font-mono">
                        {item.sku ? `${item.sku} • ` : ""}
                        {item.category_name || "Menu"} • ₹{Number(item.price || 0).toFixed(2)}
                      </Text>
                      <StatusPill
                        label={available ? "Available" : "86'd / Unavailable"}
                        variant={available ? "success" : "destructive"}
                      />
                    </Pressable>

                    <Switch
                      value={available}
                      trackColor={{ false: "#E5E5E5", true: "#F07928" }}
                      onValueChange={async (val) => {
                        try {
                          await apiService.toggleProductAvailability(item.id, val);
                          await Promise.all([
                            refetchProducts(),
                            queryClient.invalidateQueries({ queryKey: ["products"] }),
                          ]);
                        } catch (err: any) {
                          showAlert(
                            "Update Failed",
                            err?.message || "Unable to update availability for this product."
                          );
                        }
                      }}
                    />
                  </View>
                );
              }}
            />
          )
        ) : (
          <>
            {lowCount > 0 ? (
              <View className="bg-warning-light border border-warning/30 rounded-xl p-3 flex-row items-center gap-2.5">
                <AlertTriangle size={16} color="#B45309" />
                <Text className="text-xs font-sans-semibold text-warning-text">
                  {lowCount} items at or below par level — restock recommended
                </Text>
              </View>
            ) : null}

            {ingredientsError && ingredients.length === 0 ? (
              <View className="bg-surface rounded-xl border border-border p-4 gap-2">
                <Text className="text-sm font-sans-semibold text-ink">Inventory unavailable</Text>
                <Text className="text-xs text-ink-muted">
                  {(ingredientsError as Error).message || "Unable to load inventory ingredients from Cloud."}
                </Text>
                <Pressable
                  onPress={() => refetchIngredients()}
                  className="self-start px-3.5 py-2 rounded-lg bg-saffron"
                >
                  <Text className="text-xs font-sans-semibold text-white">Retry</Text>
                </Pressable>
              </View>
            ) : (
              <FlatList
                data={filteredIngredients}
                keyExtractor={(i) => i.id}
                contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
                ListEmptyComponent={
                  <Text className="text-center text-xs text-ink-muted py-10">
                    No ingredients found. Tap "Add Ingredient" to track raw stock.
                  </Text>
                }
                renderItem={({ item }) => {
                  const par = item.par_level ?? item.minimum_stock ?? 0;
                  const isOut = item.current_stock <= 0;
                  const isLow = !isOut && item.current_stock <= par;
                  return (
                    <Pressable
                      onPress={() => openEditIngredient(item)}
                      className="bg-surface rounded-xl border border-border p-3.5 flex-row items-center justify-between"
                    >
                      <View className="flex-1 gap-1">
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-sm font-sans-semibold text-ink">{item.name}</Text>
                          <Pencil size={12} color="#737373" />
                        </View>
                        <Text className="text-xs text-ink-muted font-mono">
                          {item.category || "Stock"} • {item.current_stock} {item.unit} (Par: {par})
                        </Text>
                        <StatusPill
                          label={isOut ? "86'd / Out" : isLow ? "Low Stock" : "In Stock"}
                          variant={isOut ? "destructive" : isLow ? "warning" : "success"}
                        />
                      </View>
                    </Pressable>
                  );
                }}
              />
            )}
          </>
        )}
      </View>

      {/* Add / Edit Product Modal */}
      <Modal
        visible={productModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setProductModalOpen(false)}
      >
        <View className="flex-1 bg-black/45 justify-end">
          <View className="bg-surface rounded-t-2xl p-4 pb-6 gap-3 max-h-[85%]">
            <View className="flex-row items-center justify-between pb-2 border-b border-border">
              <Text className="text-base font-sans-bold text-ink">
                {editingProduct ? "Edit Product" : "Add Menu Product"}
              </Text>
              <Pressable
                onPress={() => setProductModalOpen(false)}
                className="w-9 h-9 items-center justify-center"
              >
                <X size={18} color="#171717" />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ gap: 12 }}>
              <View className="gap-1">
                <Text className="text-xs font-sans-medium text-ink-muted">Product Name *</Text>
                <TextInput
                  value={prodName}
                  onChangeText={setProdName}
                  placeholder="e.g. Paneer Butter Masala"
                  className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
                />
              </View>

              <View className="flex-row gap-3">
                <View className="flex-1 gap-1">
                  <Text className="text-xs font-sans-medium text-ink-muted">Price (₹) *</Text>
                  <TextInput
                    value={prodPrice}
                    onChangeText={setProdPrice}
                    keyboardType="decimal-pad"
                    placeholder="280"
                    className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
                  />
                </View>
                <View className="flex-1 gap-1">
                  <Text className="text-xs font-sans-medium text-ink-muted">SKU (Optional)</Text>
                  <TextInput
                    value={prodSku}
                    onChangeText={setProdSku}
                    autoCapitalize="characters"
                    placeholder="MAN-04"
                    className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
                  />
                </View>
              </View>

              {categories.length > 0 ? (
                <View className="gap-1.5">
                  <Text className="text-xs font-sans-medium text-ink-muted">Category</Text>
                  <View className="flex-row flex-wrap gap-2">
                    {categories.map((c) => {
                      const active = prodCategoryId === c.id;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => setProdCategoryId(c.id)}
                          className={`px-3 py-1.5 rounded-full border ${
                            active ? "bg-saffron border-saffron" : "bg-white border-border"
                          }`}
                        >
                          <Text
                            className={`text-xs font-sans-semibold ${
                              active ? "text-white" : "text-ink"
                            }`}
                          >
                            {c.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View className="gap-1.5">
                <Text className="text-xs font-sans-medium text-ink-muted">Dietary Type</Text>
                <View className="flex-row gap-2">
                  {(
                    [
                      { id: "veg", label: "Veg" },
                      { id: "non_veg", label: "Non-Veg" },
                      { id: "egg", label: "Egg" },
                    ] as const
                  ).map((d) => {
                    const active = prodDietary === d.id;
                    return (
                      <Pressable
                        key={d.id}
                        onPress={() => setProdDietary(d.id)}
                        className={`flex-1 py-2 rounded-lg border items-center ${
                          active ? "bg-saffron-light border-saffron" : "bg-white border-border"
                        }`}
                      >
                        <Text
                          className={`text-xs font-sans-semibold ${
                            active ? "text-saffron-hover" : "text-ink"
                          }`}
                        >
                          {d.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="flex-row items-center justify-between pt-1">
                <Text className="text-xs font-sans-semibold text-ink">Available for Sale</Text>
                <Switch
                  value={prodAvailable}
                  onValueChange={setProdAvailable}
                  trackColor={{ false: "#D4D4D4", true: "#F07928" }}
                />
              </View>
            </ScrollView>

            <View className="flex-row gap-2 pt-2">
              {editingProduct ? (
                <Pressable
                  onPress={() => handleDeleteProduct(editingProduct)}
                  className="px-4 h-11 rounded-xl border border-destructive/30 bg-destructive-light items-center justify-center flex-row gap-1.5"
                >
                  <Trash2 size={15} color="#B91C1C" />
                  <Text className="text-xs font-sans-semibold text-destructive-text">Delete</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={handleSaveProduct}
                disabled={savingProduct}
                className="flex-1 h-11 rounded-xl bg-saffron items-center justify-center"
              >
                <Text className="text-xs font-sans-bold text-white">
                  {savingProduct ? "Saving..." : editingProduct ? "Save Changes" : "Create Product"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add / Edit Ingredient Modal */}
      <Modal
        visible={ingredientModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIngredientModalOpen(false)}
      >
        <View className="flex-1 bg-black/45 justify-end">
          <View className="bg-surface rounded-t-2xl p-4 pb-6 gap-3 max-h-[85%]">
            <View className="flex-row items-center justify-between pb-2 border-b border-border">
              <Text className="text-base font-sans-bold text-ink">
                {editingIngredient ? "Edit Ingredient" : "Add Stock Ingredient"}
              </Text>
              <Pressable
                onPress={() => setIngredientModalOpen(false)}
                className="w-9 h-9 items-center justify-center"
              >
                <X size={18} color="#171717" />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ gap: 12 }}>
              <View className="gap-1">
                <Text className="text-xs font-sans-medium text-ink-muted">Ingredient Name *</Text>
                <TextInput
                  value={ingName}
                  onChangeText={setIngName}
                  placeholder="e.g. Basmati Rice"
                  className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
                />
              </View>

              <View className="flex-row gap-3">
                <View className="flex-1 gap-1">
                  <Text className="text-xs font-sans-medium text-ink-muted">Current Stock</Text>
                  <TextInput
                    value={ingStock}
                    onChangeText={setIngStock}
                    keyboardType="decimal-pad"
                    placeholder="10"
                    className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
                  />
                </View>
                <View className="flex-1 gap-1">
                  <Text className="text-xs font-sans-medium text-ink-muted">Par Level</Text>
                  <TextInput
                    value={ingPar}
                    onChangeText={setIngPar}
                    keyboardType="decimal-pad"
                    placeholder="5"
                    className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
                  />
                </View>
              </View>

              <View className="gap-1.5">
                <Text className="text-xs font-sans-medium text-ink-muted">Unit</Text>
                <View className="flex-row gap-2">
                  {["kg", "g", "L", "ml", "pcs"].map((u) => {
                    const active = ingUnit === u;
                    return (
                      <Pressable
                        key={u}
                        onPress={() => setIngUnit(u)}
                        className={`flex-1 py-2 rounded-lg border items-center ${
                          active ? "bg-saffron-light border-saffron" : "bg-white border-border"
                        }`}
                      >
                        <Text
                          className={`text-xs font-sans-semibold ${
                            active ? "text-saffron-hover" : "text-ink"
                          }`}
                        >
                          {u}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="gap-1">
                <Text className="text-xs font-sans-medium text-ink-muted">Category (Optional)</Text>
                <TextInput
                  value={ingCategory}
                  onChangeText={setIngCategory}
                  placeholder="e.g. Dry Goods, Dairy"
                  className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
                />
              </View>
            </ScrollView>

            <View className="flex-row gap-2 pt-2">
              {editingIngredient ? (
                <Pressable
                  onPress={() => handleDeleteIngredient(editingIngredient)}
                  className="px-4 h-11 rounded-xl border border-destructive/30 bg-destructive-light items-center justify-center flex-row gap-1.5"
                >
                  <Trash2 size={15} color="#B91C1C" />
                  <Text className="text-xs font-sans-semibold text-destructive-text">Delete</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={handleSaveIngredient}
                disabled={savingIngredient}
                className="flex-1 h-11 rounded-xl bg-saffron items-center justify-center"
              >
                <Text className="text-xs font-sans-bold text-white">
                  {savingIngredient
                    ? "Saving..."
                    : editingIngredient
                    ? "Save Changes"
                    : "Create Ingredient"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
