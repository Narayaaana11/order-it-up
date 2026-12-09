import { useRouter } from "expo-router";
import { ArrowLeft, CheckCircle2, Printer, Settings2 } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusPill } from "../src/components/StatusPill";
import { apiService } from "../src/services/api";
import { enqueueMutation } from "../src/services/offlineDb";
import { printOrShareReceipt, type PrintableReceipt } from "../src/services/printer";
import { useAuthStore } from "../src/store/authStore";
import { calculateCartTotals, useCartStore } from "../src/store/cartStore";
import { useSettingsStore } from "../src/store/settingsStore";

type PaymentMethod = "upi" | "cash" | "card" | "split";

export default function PaymentScreen() {
  const router = useRouter();
  const { items, orderType, selectedTable, selectedCustomer, discountAmount, clearCart } =
    useCartStore();
  const { businessName, isOnline } = useAuthStore();
  const settings = useSettingsStore((s) => s.settings);

  const effectiveStoreName = settings.storeName || businessName;
  const { subtotal, cgst, sgst, grandTotal } = calculateCartTotals(items, discountAmount, {
    gstEnabled: settings.gstEnabled,
    cgstRate: settings.cgstRate,
    sgstRate: settings.sgstRate,
  });

  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [cashTendered, setCashTendered] = useState(grandTotal.toFixed(2));
  const [splitCash, setSplitCash] = useState("0");
  const [submitting, setSubmitting] = useState(false);

  const splitCashNum = Number(splitCash) || 0;
  const remainingDue =
    method === "split" ? Math.max(0, Math.round((grandTotal - splitCashNum) * 100) / 100) : grandTotal;
  const upiVpa = settings.upiId || "orderitup@upi";
  const cleanBizName = effectiveStoreName.replace(/[^a-zA-Z0-9 ]/g, "").trim() || "Restaurant";
  const upiString = `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(
    cleanBizName
  )}&am=${remainingDue.toFixed(2)}&cu=INR&tn=${encodeURIComponent("Bill Payment")}`;

  const nowStr = new Date().toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const buildReceipt = (orderNumber: string): PrintableReceipt => ({
    businessName: effectiveStoreName,
    address: settings.address || undefined,
    phone: settings.phone || undefined,
    gstin: settings.gstin || undefined,
    billHeader: settings.billHeader || undefined,
    billFooter: settings.billFooter || undefined,
    upiId: upiVpa,
    showUpiQr: settings.showUpiQr && (method === "upi" || method === "split"),
    customerName: settings.showCustomerOnBill ? selectedCustomer?.name || null : null,
    customerPhone: settings.showCustomerOnBill ? selectedCustomer?.phone || null : null,
    orderNumber,
    tableName: selectedTable?.table_number,
    orderType,
    items: items.map((i) => ({
      name: i.product.name,
      quantity: i.quantity,
      unitPrice: i.product.price + i.modifiers.reduce((s, m) => s + m.price * m.quantity, 0),
      notes: i.specialInstructions,
    })),
    subtotal,
    cgst,
    sgst,
    cgstRate: settings.cgstRate,
    sgstRate: settings.sgstRate,
    gstEnabled: settings.gstEnabled,
    discount: discountAmount,
    grandTotal,
    paymentMethod: method,
  });

  const handlePrintPreview = async () => {
    if (items.length === 0) return;
    await printOrShareReceipt(buildReceipt("BILL-PREVIEW"), settings.paperWidth);
  };

  const handleMarkAsCompleted = async () => {
    if (items.length === 0) return;
    setSubmitting(true);

    const orderPayload = {
      order_type: orderType,
      table_id: selectedTable?.id || null,
      customer_name: selectedCustomer?.name || null,
      customer_phone: selectedCustomer?.phone || null,
      discount_amount: discountAmount,
      items: items.map((i) => ({
        product_id: i.product.id,
        product_name: i.product.name,
        quantity: i.quantity,
        unit_price: i.product.price,
        modifiers: i.modifiers,
        special_instructions: i.specialInstructions || null,
      })),
    };

    let resolvedId = `ORD-${Date.now().toString().slice(-4)}`;
    let orderCreatedOnServer = false;
    try {
      if (isOnline) {
        const created = await apiService.createOrder(orderPayload);
        resolvedId = created.order?.id || created.id || resolvedId;
        orderCreatedOnServer = true;
        if (method === "split") {
          if (splitCashNum > 0) {
            await apiService.recordPayment(resolvedId, { method: "cash", amount: splitCashNum });
          }
          if (remainingDue > 0) {
            await apiService.recordPayment(resolvedId, {
              method: "upi",
              amount: remainingDue,
              external_reference_id: "manual_upi_split",
            });
          }
        } else {
          await apiService.recordPayment(resolvedId, {
            method,
            amount: grandTotal,
            external_reference_id: method === "cash" ? undefined : `manual_${method}`,
          });
        }
      } else {
        await enqueueMutation("POST", "/api/orders", {
          ...orderPayload,
          payment_method: method,
          paid_amount: grandTotal,
        });
      }
    } catch {
      if (orderCreatedOnServer) {
        const fallbackMethod = method === "split" && splitCashNum > 0 ? "upi" : method;
        const fallbackAmount = method === "split" && splitCashNum > 0 ? remainingDue : grandTotal;
        if (fallbackAmount > 0) {
          await enqueueMutation("POST", `/api/orders/${resolvedId}/payments`, {
            payment_method: fallbackMethod,
            method: fallbackMethod,
            amount: fallbackAmount,
            external_reference_id: fallbackMethod === "cash" ? undefined : `manual_${fallbackMethod}`,
          });
        }
      } else {
        await enqueueMutation("POST", "/api/orders", {
          ...orderPayload,
          payment_method: method,
          paid_amount: grandTotal,
        });
      }
    }

    try {
      if (settings.printingEnabled && settings.autoPrintOnCharge) {
        await printOrShareReceipt(buildReceipt(resolvedId), settings.paperWidth);
      }
    } finally {
      clearCart();
      setSubmitting(false);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace("/(tabs)");
      }
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top", "bottom"]}>
      <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center justify-between">
        <Pressable
          onPress={() => router.back()}
          className="flex-row items-center gap-2 min-h-[44px]"
        >
          <ArrowLeft size={20} color="#171717" />
          <Text className="text-base font-sans-bold text-ink">Collect Payment</Text>
        </Pressable>
        <View className="flex-row items-center gap-2">
          {selectedTable ? (
            <StatusPill label={`Table ${selectedTable.table_number}`} variant="saffron" />
          ) : null}
          <Pressable
            onPress={() => router.push("/bill-settings")}
            className="w-9 h-9 rounded-lg border border-border items-center justify-center bg-surface-muted"
          >
            <Settings2 size={16} color="#171717" />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32 }}>
        {/* Payment Method Tabs */}
        <View className="flex-row gap-2">
          {(["upi", "cash", "card", "split"] as PaymentMethod[]).map((m) => {
            const active = method === m;
            return (
              <Pressable
                key={m}
                onPress={() => setMethod(m)}
                className={`flex-1 py-2.5 rounded-full border items-center ${
                  active ? "bg-saffron border-saffron" : "bg-surface border-border"
                }`}
              >
                <Text
                  className={`text-xs font-sans-semibold uppercase ${
                    active ? "text-white" : "text-ink"
                  }`}
                >
                  {m === "upi" ? "UPI QR" : m}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {method === "split" && (
          <View className="bg-surface rounded-xl border border-border p-3.5 gap-1.5">
            <Text className="text-xs font-sans-medium text-ink">Cash Portion (₹)</Text>
            <TextInput
              value={splitCash}
              onChangeText={setSplitCash}
              keyboardType="decimal-pad"
              className="h-11 px-3 rounded-lg border border-border font-mono text-sm text-ink bg-surface-muted"
            />
          </View>
        )}

        {method === "cash" && (
          <View className="bg-surface rounded-xl border border-border p-4 gap-3">
            <Text className="text-xs font-sans-medium text-ink">Cash Tendered (₹)</Text>
            <TextInput
              value={cashTendered}
              onChangeText={setCashTendered}
              keyboardType="decimal-pad"
              className="h-12 px-3 rounded-lg border border-border font-mono text-base text-ink bg-surface-muted"
            />
            <View className="flex-row gap-2">
              {[grandTotal, 500, 1000, 2000].map((amt) => (
                <Pressable
                  key={amt}
                  onPress={() => setCashTendered(String(amt))}
                  className="flex-1 py-2 rounded-lg border border-border bg-surface-muted items-center"
                >
                  <Text className="font-mono text-xs text-ink">
                    {amt === grandTotal ? "Exact" : `₹${amt}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Desktop POS Exact Thermal Receipt Card */}
        <View className="bg-white rounded-xl border border-[#dec1b2] px-4 py-5 shadow-sm">
          {/* Store Header */}
          <View className="items-center pb-3 border-b border-dashed border-[#dec1b2]">
            <Text className="font-mono text-sm font-bold uppercase text-[#1b1c1c] text-center">
              {effectiveStoreName}
            </Text>
            {settings.address ? (
              <Text className="font-mono text-[10px] text-[#574237] text-center mt-0.5">
                {settings.address}
              </Text>
            ) : null}
            {settings.phone ? (
              <Text className="font-mono text-[10px] text-[#574237] text-center">
                Ph: {settings.phone}
              </Text>
            ) : null}
            {settings.gstin ? (
              <Text className="font-mono text-[10px] font-semibold text-[#1b1c1c] text-center mt-0.5">
                GSTIN: {settings.gstin}
              </Text>
            ) : null}
            {settings.billHeader ? (
              <Text className="font-mono text-[10px] text-[#574237] text-center mt-0.5">
                {settings.billHeader}
              </Text>
            ) : null}
          </View>

          {/* Bill Details */}
          <View className="py-2.5 border-b border-dashed border-[#dec1b2] gap-1">
            <View className="flex-row justify-between">
              <Text className="font-mono text-[10.5px] text-[#574237]">Bill No.</Text>
              <Text className="font-mono text-[10.5px] font-bold text-[#1b1c1c]">#DRAFT</Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="font-mono text-[10.5px] text-[#574237]">
                {selectedTable ? "Table" : "Type"}
              </Text>
              <Text className="font-mono text-[10.5px] font-semibold text-[#1b1c1c]">
                {selectedTable ? selectedTable.table_number : orderType.toUpperCase()}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="font-mono text-[10.5px] text-[#574237]">Date</Text>
              <Text className="font-mono text-[10.5px] text-[#1b1c1c]">{nowStr}</Text>
            </View>
            {selectedCustomer ? (
              <View className="flex-row justify-between">
                <Text className="font-mono text-[10.5px] text-[#574237]">Customer</Text>
                <Text className="font-mono text-[10.5px] text-[#1b1c1c]">
                  {selectedCustomer.name}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Items Table Header */}
          <View className="flex-row py-1.5 border-b border-dashed border-[#dec1b2]">
            <Text className="flex-1 font-mono text-[10.5px] font-bold text-[#1b1c1c]">ITEM</Text>
            <Text className="w-12 text-center font-mono text-[10.5px] font-bold text-[#1b1c1c]">
              QTY
            </Text>
            <Text className="w-20 text-right font-mono text-[10.5px] font-bold text-[#1b1c1c]">
              AMOUNT
            </Text>
          </View>

          {/* Item Rows */}
          <View className="py-1 border-b border-dashed border-[#dec1b2]">
            {items.map((item) => {
              const unitWithMods =
                item.product.price +
                item.modifiers.reduce((s, m) => s + m.price * m.quantity, 0);
              const lineTotal = unitWithMods * item.quantity;
              return (
                <View key={item.lineId} className="flex-row py-1.5 items-start">
                  <View className="flex-1 pr-2">
                    <Text className="font-mono text-[11px] font-medium text-[#1b1c1c]">
                      {item.product.name}
                    </Text>
                    <Text className="font-mono text-[10px] text-[#574237]">
                      @ ₹{unitWithMods.toFixed(2)}
                    </Text>
                    {item.specialInstructions ? (
                      <Text className="font-mono text-[10px] italic text-[#574237]">
                        {item.specialInstructions}
                      </Text>
                    ) : null}
                  </View>
                  <Text className="w-12 text-center font-mono text-[11px] text-[#1b1c1c]">
                    {item.quantity}x
                  </Text>
                  <Text className="w-20 text-right font-mono text-[11px] font-medium text-[#1b1c1c]">
                    ₹{lineTotal.toFixed(2)}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Totals & Taxes */}
          <View className="py-2 border-b border-dashed border-[#dec1b2] gap-1">
            <View className="flex-row justify-between">
              <Text className="font-mono text-[11px] text-[#574237]">Subtotal</Text>
              <Text className="font-mono text-[11px] text-[#1b1c1c]">₹{subtotal.toFixed(2)}</Text>
            </View>
            {discountAmount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="font-mono text-[11px] text-[#574237]">Discount</Text>
                <Text className="font-mono text-[11px] text-[#1b1c1c]">
                  -₹{discountAmount.toFixed(2)}
                </Text>
              </View>
            ) : null}
            {settings.gstEnabled ? (
              <>
                <View className="flex-row justify-between">
                  <Text className="font-mono text-[11px] text-[#574237]">
                    CGST ({settings.cgstRate}%)
                  </Text>
                  <Text className="font-mono text-[11px] text-[#1b1c1c]">₹{cgst.toFixed(2)}</Text>
                </View>
                <View className="flex-row justify-between">
                  <Text className="font-mono text-[11px] text-[#574237]">
                    SGST ({settings.sgstRate}%)
                  </Text>
                  <Text className="font-mono text-[11px] text-[#1b1c1c]">₹{sgst.toFixed(2)}</Text>
                </View>
              </>
            ) : null}
          </View>

          {/* Grand Total */}
          <View className="flex-row justify-between items-center py-2.5 border-b-2 border-[#1b1c1c]">
            <Text className="font-mono text-[13px] font-bold text-[#1b1c1c]">GRAND TOTAL</Text>
            <Text className="font-mono text-[13px] font-bold text-[#1b1c1c]">
              ₹{grandTotal.toFixed(2)}
            </Text>
          </View>

          {/* Payment Method Row */}
          <View className="py-2 border-b border-dashed border-[#dec1b2] gap-1">
            <Text className="font-mono text-[10.5px] font-bold text-[#1b1c1c]">PAYMENTS</Text>
            <View className="flex-row justify-between">
              <Text className="font-mono text-[10.5px] font-semibold text-[#1b1c1c]">
                Paid via {method.toUpperCase()}
              </Text>
              <Text className="font-mono text-[10.5px] font-semibold text-[#1b1c1c]">
                ₹{remainingDue.toFixed(2)}
              </Text>
            </View>
          </View>

          {/* Centered UPI QR Block matching Desktop POS */}
          {settings.showUpiQr && (method === "upi" || method === "split") && (
            <View className="items-center pt-4 pb-2 gap-2">
              <Text className="font-mono text-[10px] font-bold tracking-widest text-[#574237] uppercase">
                SCAN TO PAY VIA UPI
              </Text>
              <View className="p-2 border border-[#1b1c1c] bg-white">
                <QRCode value={upiString} size={156} />
              </View>
              <Text className="font-mono text-[10.5px] text-[#574237]">{upiVpa}</Text>
              <View className="items-center self-center">
                <StatusPill label={`Scan to Pay ₹${remainingDue.toFixed(2)}`} variant="success" />
              </View>
            </View>
          )}

          {/* Footer matching Desktop POS */}
          <View className="items-center pt-3">
            <Text className="font-mono text-[11px] font-semibold text-[#1b1c1c] text-center">
              {settings.billFooter || "Thank you for dining with us!"}
            </Text>
            {settings.gstEnabled ? (
              <Text className="font-mono text-[9.5px] text-[#574237] mt-0.5">
                Tax included where applicable
              </Text>
            ) : null}
            <View className="w-full items-center mt-3 pt-2.5 border-t border-dashed border-[#dec1b2]">
              <Text className="font-mono text-base font-bold tracking-[0.2em] text-[#1b1c1c]">
                ORDER IT UP
              </Text>
            </View>
          </View>
        </View>

        {/* Actions */}
        <View className="flex-row gap-2.5 pt-1">
          {settings.printingEnabled ? (
            <Pressable
              onPress={handlePrintPreview}
              disabled={items.length === 0}
              className="flex-1 h-12 rounded-xl border border-border bg-surface flex-row items-center justify-center gap-2"
            >
              <Printer size={16} color="#171717" />
              <Text className="text-xs font-sans-bold text-ink">Print Bill ({settings.paperWidth}mm)</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={handleMarkAsCompleted}
            disabled={submitting || items.length === 0}
            className="flex-[1.4] h-12 rounded-xl bg-saffron flex-row items-center justify-center gap-2"
          >
            <CheckCircle2 size={16} color="#FFFFFF" />
            <Text className="text-white font-sans-bold text-xs">
              {submitting ? "Completing..." : "Mark as Completed"}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
