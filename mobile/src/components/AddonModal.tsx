import { Check, X } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { AddonGroup, Product, SelectedModifier } from "../types/pos";
import { DietaryBadge } from "./DietaryBadge";

interface AddonModalProps {
  visible: boolean;
  product: Product | null;
  addonGroups: AddonGroup[];
  onClose: () => void;
  onConfirm: (product: Product, modifiers: SelectedModifier[], specialInstructions?: string) => void;
}

export function AddonModal({
  visible,
  product,
  addonGroups,
  onClose,
  onConfirm,
}: AddonModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const relevantGroups = useMemo(() => {
    if (!product) return [];
    return product.addon_groups?.length ? product.addon_groups : addonGroups;
  }, [product, addonGroups]);

  useEffect(() => {
    if (visible) {
      setSelectedIds(new Set());
      setNotes("");
      setError(null);
    }
  }, [visible, product?.id]);

  if (!product) return null;

  const toggleAddon = (group: AddonGroup, addonId: string) => {
    setError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(addonId)) {
        next.delete(addonId);
        return next;
      }
      const max = group.max_selection ?? 1;
      const groupAddonIds = new Set((group.addons || []).map((a) => a.id));
      const selectedInGroup = [...next].filter((id) => groupAddonIds.has(id));
      if (max === 1) {
        for (const id of selectedInGroup) next.delete(id);
      } else if (selectedInGroup.length >= max) {
        setError(`Choose at most ${max} option(s) for ${group.name}`);
        return prev;
      }
      next.add(addonId);
      return next;
    });
  };

  const selectedModifiers: SelectedModifier[] = [];
  for (const group of relevantGroups) {
    for (const addon of group.addons || []) {
      if (selectedIds.has(addon.id)) {
        selectedModifiers.push({
          id: addon.id,
          name: addon.name,
          price: Number(addon.price || 0),
          quantity: 1,
        });
      }
    }
  }

  const modsTotal = selectedModifiers.reduce((sum, m) => sum + m.price * m.quantity, 0);
  const totalUnitPrice = Number(product.price) + modsTotal;

  const handleConfirm = () => {
    for (const group of relevantGroups) {
      const min = Math.max(group.min_selection ?? 0, group.is_required ? 1 : 0);
      if (min > 0) {
        const groupAddonIds = new Set((group.addons || []).map((a) => a.id));
        const count = [...selectedIds].filter((id) => groupAddonIds.has(id)).length;
        if (count < min) {
          setError(`Please select at least ${min} option(s) from ${group.name}`);
          return;
        }
      }
    }
    onConfirm(product, selectedModifiers, notes.trim() || undefined);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-black/45 justify-end">
        <View className="bg-surface rounded-t-2xl max-h-[82%] p-4 pb-6 gap-3">
          {/* Header */}
          <View className="flex-row items-center justify-between pb-3 border-b border-border">
            <View className="flex-row items-center gap-2.5 flex-1">
              <DietaryBadge type={product.dietary_type} />
              <View className="flex-1">
                <Text className="text-base font-sans-bold text-ink" numberOfLines={1}>
                  {product.name}
                </Text>
                <Text className="font-mono text-xs text-ink-muted">
                  Base ₹{Number(product.price).toFixed(2)}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              className="w-10 h-10 rounded-full bg-surface-muted items-center justify-center"
            >
              <X size={18} color="#171717" />
            </Pressable>
          </View>

          <ScrollView className="max-h-[420px]" contentContainerStyle={{ gap: 14 }}>
            {relevantGroups.map((group) => {
              const min = Math.max(group.min_selection ?? 0, group.is_required ? 1 : 0);
              return (
                <View key={group.id} className="gap-2">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-sm font-sans-bold text-ink">{group.name}</Text>
                    <Text className="text-[11px] font-sans-medium text-ink-muted">
                      {min > 0 ? `Required (min ${min})` : `Optional (max ${group.max_selection ?? 1})`}
                    </Text>
                  </View>

                  {(group.addons || []).map((addon) => {
                    const checked = selectedIds.has(addon.id);
                    return (
                      <Pressable
                        key={addon.id}
                        onPress={() => toggleAddon(group, addon.id)}
                        className={`px-3 py-2.5 rounded-xl border flex-row items-center justify-between min-h-[46px] ${
                          checked ? "bg-saffron-light border-saffron" : "bg-white border-border"
                        }`}
                      >
                        <View className="flex-row items-center gap-2.5">
                          <View
                            className={`w-5 h-5 rounded border items-center justify-center ${
                              checked ? "bg-saffron border-saffron" : "bg-white border-border"
                            }`}
                          >
                            {checked ? <Check size={13} color="#FFFFFF" /> : null}
                          </View>
                          <Text className="text-sm font-sans-medium text-ink">{addon.name}</Text>
                        </View>
                        <Text className="font-mono text-xs text-ink">
                          {Number(addon.price) > 0 ? `+₹${Number(addon.price).toFixed(2)}` : "Free"}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}

            <View className="gap-1.5 pt-1">
              <Text className="text-xs font-sans-semibold text-ink">Special Instructions / KOT Note</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="e.g. Less spicy, Jain, extra crispy..."
                placeholderTextColor="#737373"
                className="h-11 px-3 rounded-lg border border-border bg-white text-sm text-ink"
              />
            </View>
          </ScrollView>

          {error ? (
            <Text className="text-xs font-sans-semibold text-destructive text-center">{error}</Text>
          ) : null}

          <Pressable
            onPress={handleConfirm}
            className="h-12 rounded-xl bg-saffron items-center justify-center"
          >
            <Text className="text-white font-sans-bold text-sm">
              Add to Order • ₹{totalUnitPrice.toFixed(2)}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
