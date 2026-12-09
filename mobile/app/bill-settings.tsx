import { useRouter } from "expo-router";
import { ArrowLeft, Check, Printer, QrCode, Receipt, RotateCcw } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuthStore } from "../src/store/authStore";
import { DEFAULT_BILL_SETTINGS, useSettingsStore } from "../src/store/settingsStore";

export default function BillSettingsScreen() {
  const router = useRouter();
  const businessName = useAuthStore((s) => s.businessName);
  const { settings, updateSettings, resetSettings } = useSettingsStore();

  const [storeName, setStoreName] = useState(settings.storeName || businessName);
  const [address, setAddress] = useState(settings.address);
  const [phone, setPhone] = useState(settings.phone);
  const [gstin, setGstin] = useState(settings.gstin);
  const [gstEnabled, setGstEnabled] = useState(settings.gstEnabled);
  const [cgstRate, setCgstRate] = useState(String(settings.cgstRate));
  const [sgstRate, setSgstRate] = useState(String(settings.sgstRate));
  const [upiId, setUpiId] = useState(settings.upiId);
  const [showUpiQr, setShowUpiQr] = useState(settings.showUpiQr);
  const [printingEnabled, setPrintingEnabled] = useState(settings.printingEnabled);
  const [showCustomerOnBill, setShowCustomerOnBill] = useState(settings.showCustomerOnBill);
  const [billHeader, setBillHeader] = useState(settings.billHeader);
  const [billFooter, setBillFooter] = useState(settings.billFooter);
  const [paperWidth, setPaperWidth] = useState<58 | 80>(settings.paperWidth);
  const [autoPrintOnCharge, setAutoPrintOnCharge] = useState(settings.autoPrintOnCharge);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    setStoreName(settings.storeName || businessName);
    setAddress(settings.address);
    setPhone(settings.phone);
    setGstin(settings.gstin);
    setGstEnabled(settings.gstEnabled);
    setCgstRate(String(settings.cgstRate));
    setSgstRate(String(settings.sgstRate));
    setUpiId(settings.upiId);
    setShowUpiQr(settings.showUpiQr);
    setPrintingEnabled(settings.printingEnabled);
    setShowCustomerOnBill(settings.showCustomerOnBill);
    setBillHeader(settings.billHeader);
    setBillFooter(settings.billFooter);
    setPaperWidth(settings.paperWidth);
    setAutoPrintOnCharge(settings.autoPrintOnCharge);
  }, [settings, businessName]);

  const handleSave = async () => {
    const parsedCgst = Math.max(0, Number.parseFloat(cgstRate) || 0);
    const parsedSgst = Math.max(0, Number.parseFloat(sgstRate) || 0);
    await updateSettings({
      storeName: storeName.trim(),
      address: address.trim(),
      phone: phone.trim(),
      gstin: gstin.trim().toUpperCase(),
      gstEnabled,
      cgstRate: parsedCgst,
      sgstRate: parsedSgst,
      upiId: upiId.trim() || DEFAULT_BILL_SETTINGS.upiId,
      showUpiQr,
      printingEnabled,
      showCustomerOnBill,
      billHeader: billHeader.trim(),
      billFooter: billFooter.trim() || DEFAULT_BILL_SETTINGS.billFooter,
      paperWidth,
      autoPrintOnCharge,
    });
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2500);
  };

  const handleReset = async () => {
    await resetSettings();
    Alert.alert("Settings Reset", "Restored default GST and bill settings.");
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-muted" edges={["top", "bottom"]}>
      <View className="h-14 bg-surface border-b border-border px-4 flex-row items-center justify-between">
        <Pressable
          onPress={() => router.back()}
          className="flex-row items-center gap-2 min-h-[44px]"
        >
          <ArrowLeft size={20} color="#171717" />
          <Text className="text-base font-sans-bold text-ink">GST, UPI & Bill Settings</Text>
        </Pressable>
        <Pressable
          onPress={handleReset}
          className="px-2.5 py-1.5 rounded-lg border border-border flex-row items-center gap-1"
        >
          <RotateCcw size={13} color="#737373" />
          <Text className="text-xs font-sans-medium text-ink-muted">Reset</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}>
        {savedBanner ? (
          <View className="bg-success-light border border-success/40 rounded-xl px-4 py-3 flex-row items-center gap-2">
            <Check size={16} color="#047857" />
            <Text className="text-xs font-sans-semibold text-success-text">
              Bill & GST settings saved and applied to POS.
            </Text>
          </View>
        ) : null}

        {/* GST Configuration */}
        <View className="bg-surface rounded-xl border border-border p-4 gap-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Receipt size={16} color="#F07928" />
              <Text className="text-sm font-sans-bold text-ink">GST & Tax Configuration</Text>
            </View>
            <Switch
              value={gstEnabled}
              onValueChange={setGstEnabled}
              trackColor={{ false: "#D4D4D4", true: "#F07928" }}
            />
          </View>

          {gstEnabled ? (
            <View className="flex-row gap-3">
              <View className="flex-1 gap-1">
                <Text className="text-xs font-sans-medium text-ink-muted">CGST (%)</Text>
                <TextInput
                  value={cgstRate}
                  onChangeText={setCgstRate}
                  keyboardType="decimal-pad"
                  placeholder="2.5"
                  className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
                />
              </View>
              <View className="flex-1 gap-1">
                <Text className="text-xs font-sans-medium text-ink-muted">SGST (%)</Text>
                <TextInput
                  value={sgstRate}
                  onChangeText={setSgstRate}
                  keyboardType="decimal-pad"
                  placeholder="2.5"
                  className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
                />
              </View>
            </View>
          ) : (
            <Text className="text-xs text-ink-muted">
              GST is disabled. Bills will be generated without CGST/SGST tax lines.
            </Text>
          )}

          <View className="gap-1">
            <Text className="text-xs font-sans-medium text-ink-muted">GSTIN Number (Optional)</Text>
            <TextInput
              value={gstin}
              onChangeText={setGstin}
              autoCapitalize="characters"
              placeholder="e.g. 07AABCU9603R1ZM"
              placeholderTextColor="#9CA3AF"
              className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
            />
          </View>
        </View>

        {/* UPI QR Configuration */}
        <View className="bg-surface rounded-xl border border-border p-4 gap-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <QrCode size={16} color="#F07928" />
              <Text className="text-sm font-sans-bold text-ink">UPI Payment QR</Text>
            </View>
            <Switch
              value={showUpiQr}
              onValueChange={setShowUpiQr}
              trackColor={{ false: "#D4D4D4", true: "#F07928" }}
            />
          </View>
          {showUpiQr ? (
            <View className="gap-1">
              <Text className="text-xs font-sans-medium text-ink-muted">Merchant UPI ID (VPA)</Text>
              <TextInput
                value={upiId}
                onChangeText={setUpiId}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="yourstore@upi"
                placeholderTextColor="#9CA3AF"
                className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
              />
            </View>
          ) : (
            <Text className="text-xs text-ink-muted">
              UPI QR code is hidden on the payment screen and printed bills.
            </Text>
          )}
        </View>

        {/* Store & Receipt Customization */}
        <View className="bg-surface rounded-xl border border-border p-4 gap-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Printer size={16} color="#F07928" />
              <Text className="text-sm font-sans-bold text-ink">Receipt Printing & Layout</Text>
            </View>
            <Switch
              value={printingEnabled}
              onValueChange={setPrintingEnabled}
              trackColor={{ false: "#D4D4D4", true: "#F07928" }}
            />
          </View>
          {!printingEnabled ? (
            <Text className="text-xs text-ink-muted">
              Receipt printing is disabled. Orders will complete without opening print/share.
            </Text>
          ) : null}

          <View className="gap-1">
            <Text className="text-xs font-sans-medium text-ink-muted">Receipt Store Name</Text>
            <TextInput
              value={storeName}
              onChangeText={setStoreName}
              placeholder={businessName}
              placeholderTextColor="#9CA3AF"
              className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
            />
          </View>

          <View className="gap-1">
            <Text className="text-xs font-sans-medium text-ink-muted">Store Address</Text>
            <TextInput
              value={address}
              onChangeText={setAddress}
              placeholder="Connaught Place, New Delhi"
              placeholderTextColor="#9CA3AF"
              className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
            />
          </View>

          <View className="gap-1">
            <Text className="text-xs font-sans-medium text-ink-muted">Store Phone</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+91 98765 43210"
              placeholderTextColor="#9CA3AF"
              className="h-11 px-3 rounded-lg border border-border bg-surface-muted font-mono text-sm text-ink"
            />
          </View>

          <View className="gap-1">
            <Text className="text-xs font-sans-medium text-ink-muted">Custom Header Note</Text>
            <TextInput
              value={billHeader}
              onChangeText={setBillHeader}
              placeholder="e.g. Authentic Indian Kitchen"
              placeholderTextColor="#9CA3AF"
              className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
            />
          </View>

          <View className="gap-1">
            <Text className="text-xs font-sans-medium text-ink-muted">Custom Footer Note</Text>
            <TextInput
              value={billFooter}
              onChangeText={setBillFooter}
              placeholder="Thank you for dining with us!"
              placeholderTextColor="#9CA3AF"
              className="h-11 px-3 rounded-lg border border-border bg-surface-muted text-sm text-ink"
            />
          </View>

          {printingEnabled ? (
            <>
              <View className="gap-1.5 pt-1">
                <Text className="text-xs font-sans-medium text-ink-muted">Thermal Paper Width</Text>
                <View className="flex-row gap-2">
                  {([58, 80] as const).map((w) => {
                    const active = paperWidth === w;
                    return (
                      <Pressable
                        key={w}
                        onPress={() => setPaperWidth(w)}
                        className={`flex-1 py-2.5 rounded-lg border items-center ${
                          active ? "bg-saffron-light border-saffron" : "bg-white border-border"
                        }`}
                      >
                        <Text
                          className={`text-xs font-sans-semibold ${
                            active ? "text-saffron-hover" : "text-ink"
                          }`}
                        >
                          {w}mm Roll
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="flex-row items-center justify-between pt-2 border-t border-border">
                <View className="flex-1 pr-3">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Show Customer Details on Bill
                  </Text>
                  <Text className="text-[11px] text-ink-muted">
                    Include customer name and phone on printed receipts
                  </Text>
                </View>
                <Switch
                  value={showCustomerOnBill}
                  onValueChange={setShowCustomerOnBill}
                  trackColor={{ false: "#D4D4D4", true: "#F07928" }}
                />
              </View>

              <View className="flex-row items-center justify-between pt-2 border-t border-border">
                <View className="flex-1 pr-3">
                  <Text className="text-xs font-sans-semibold text-ink">
                    Auto-Print Receipt on Charge
                  </Text>
                  <Text className="text-[11px] text-ink-muted">
                    Automatically open bill print/share when completing payment
                  </Text>
                </View>
                <Switch
                  value={autoPrintOnCharge}
                  onValueChange={setAutoPrintOnCharge}
                  trackColor={{ false: "#D4D4D4", true: "#F07928" }}
                />
              </View>
            </>
          ) : null}
        </View>

        <Pressable
          onPress={handleSave}
          className="h-12 rounded-xl bg-saffron items-center justify-center"
        >
          <Text className="text-sm font-sans-bold text-white">Save Bill & GST Settings</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
