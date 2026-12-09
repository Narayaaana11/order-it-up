import { create } from "zustand";
import { getSecureItem, setSecureItem } from "../services/storage";

const KEY_BILL_SETTINGS = "oiu_bill_settings";

export interface BillSettings {
  storeName: string;
  address: string;
  phone: string;
  gstin: string;
  gstEnabled: boolean;
  cgstRate: number;
  sgstRate: number;
  upiId: string;
  showUpiQr: boolean;
  printingEnabled: boolean;
  showCustomerOnBill: boolean;
  billHeader: string;
  billFooter: string;
  paperWidth: 58 | 80;
  autoPrintOnCharge: boolean;
}

export const DEFAULT_BILL_SETTINGS: BillSettings = {
  storeName: "",
  address: "",
  phone: "",
  gstin: "",
  gstEnabled: true,
  cgstRate: 2.5,
  sgstRate: 2.5,
  upiId: "orderitup@upi",
  showUpiQr: true,
  printingEnabled: true,
  showCustomerOnBill: true,
  billHeader: "",
  billFooter: "Thank you for dining with us!",
  paperWidth: 80,
  autoPrintOnCharge: true,
};

interface SettingsState {
  settings: BillSettings;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  updateSettings: (partial: Partial<BillSettings>) => Promise<void>;
  resetSettings: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_BILL_SETTINGS,
  isHydrated: false,

  hydrate: async () => {
    try {
      const raw = await getSecureItem(KEY_BILL_SETTINGS);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<BillSettings>;
        set({ settings: { ...DEFAULT_BILL_SETTINGS, ...parsed }, isHydrated: true });
        return;
      }
    } catch {
      // Ignore malformed stored settings
    }
    set({ isHydrated: true });
  },

  updateSettings: async (partial) => {
    const next = { ...get().settings, ...partial };
    set({ settings: next });
    await setSecureItem(KEY_BILL_SETTINGS, JSON.stringify(next));
  },

  resetSettings: async () => {
    set({ settings: DEFAULT_BILL_SETTINGS });
    await setSecureItem(KEY_BILL_SETTINGS, JSON.stringify(DEFAULT_BILL_SETTINGS));
  },
}));
