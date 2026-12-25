'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import api, { isCloudApiActive, isElectronEnvironment } from '@/lib/api';
import { useCloudRealtime } from '@/hooks/useCloudRealtime';
import { getPosCacheKey, usePosDataCacheStore } from '@/store/pos-data-cache';
import { useAuthStore } from '@/store/auth';
import { useBranchStore } from '@/store/branch';
import { useCartStore } from '@/store/cart';
import { useHeldOrdersStore } from '@/store/held-orders';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useSidebar } from '@/components/ui/sidebar';
import toast from 'react-hot-toast';
import { ShoppingCart, X } from 'lucide-react';
import type { Addon, Category, Product, Table, Bill, Order, CartItem } from '@/lib/types';
import { useConfirm } from '@/hooks/use-confirm';
import {
  Drawer, DrawerContent, DrawerTrigger,
} from '@/components/ui/drawer';

import ProductGrid from '@/components/pos/ProductGrid';
import CartPanel from '@/components/pos/CartPanel';
import AddonModal from '@/components/pos/AddonModal';
import { PosScreenLockModal } from '@/components/pos/PosScreenLockModal';
import { CustomerPromptModal } from '@/components/pos/CustomerPromptModal';
import TablePickerModal from '@/components/pos/TablePickerModal';
import TableCheckoutModal from '@/components/pos/TableCheckoutModal';
import PaymentModal from '@/components/pos/PaymentModal';
import PrepaidCheckoutModal, { type PrepaidPayment, type PrepaidDiscount } from '@/components/pos/PrepaidCheckoutModal';
import PosTopbar from '@/components/pos/PosTopbar';
import { usePrinterStore } from '@/hooks/usePrinter';
import { showPrintWarningsToast } from '@/lib/printer/warnings-toast';
import { formatKotErrorToast, formatReceiptErrorToast } from '@/lib/printer/warnings';
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner';
import { useTranslations } from 'use-intl';
import { Ltr } from '@/components/layout/Ltr';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { useSupportTicketStatus } from '@/hooks/useSupportTicketStatus';
import { useSupportDiagnosticsPreview } from '@/hooks/useSupportDiagnosticsPreview';
import { getCurrencySymbol, getCountryByCode } from '@/lib/countries';
import { resolveScannedProduct } from '@/lib/scale-barcode';
import {
  buildAppendItemsFingerprint,
  clearAppendAttempt,
  createSafeAppendAttemptStorage,
  getOrCreateAppendAttempt,
  LEGACY_POSTPAID_ATTEMPT_STORAGE_KEY,
  getPostpaidOrderAttemptStorageKey,
  migrateLegacyAppendAttempt,
  readAppendAttempt,
  type AppendAttempt,
  type AppendAttemptStorage,
} from '@/lib/append-attempt';

const PREPAID_ATTEMPT_STORAGE_KEY = 'oiu.prepaid.checkout.attempt';
const POSTPAID_ATTEMPT_STORAGE_KEY = 'oiu.postpaid.order.attempt';

interface PostpaidAttempt {
  userId: string;
  fingerprint: string;
  idempotencyKey: string;
  order?: Order;
}

interface PrepaidAttempt {
  userId: string;
  cartFingerprint: string;
  paymentFingerprint: string;
  discount: PrepaidDiscount | null;
  order?: Order;
  bill?: Bill;
  orderIdempotencyKey: string;
  paymentIdempotencyKey: string;
}

export default function POSPage() {
  const { currentTenant, user, pinLogin } = useAuthStore();
  const [autoLockMinutes, setAutoLockMinutes] = useState(0);
  const [screenLocked, setScreenLocked] = useState(false);
  const isRestaurant = (currentTenant?.business_type ?? 'restaurant') === 'restaurant';
  const cart = useCartStore();
  const heldOrders = useHeldOrdersStore();
  const { customerMandatory, autoPrintKot, autoPrintBill, billingType, tablesRequired, kotPrintingEnabled, setBillingType, setTablesRequired, setKotPrintingEnabled } = usePosSettingsStore();
  const { open: leftSidebarOpen } = useSidebar();
  const t = useTranslations('pos');
  const tSupport = useTranslations('support');
  const currencyFmt = useFormatCurrency();
  const { confirm, ConfirmDialog } = useConfirm();

  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  // Modal state
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [addonProduct, setAddonProduct] = useState<Product | null>(null);
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);
  const [checkoutTable, setCheckoutTable] = useState<Table | null>(null);
  const [paymentBill, setPaymentBill] = useState<Bill | null>(null);
  const [showCustomerPrompt, setShowCustomerPrompt] = useState(false);
  const [showPrepaidCheckout, setShowPrepaidCheckout] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<Order | null>(null);
  const [supportError, setSupportError] = useState<{ code: string; message: string; payload: Record<string, unknown> } | null>(null);
  const [sentTicketId, setSentTicketId] = useState<string | null>(null);
  const delivery = useSupportTicketStatus(sentTicketId);
  const diagnosticsPreview = useSupportDiagnosticsPreview(
    supportError ? String(supportError.payload.category || 'general') : null,
  );
  const activeUserId = user?.id == null ? null : String(user.id);
  const prepaidAttemptRef = useRef<PrepaidAttempt | null>(null);
  const postpaidAttemptRef = useRef<PostpaidAttempt | null>(null);
  const postpaidAttemptKeyRef = useRef<string | null>(null);
  const postpaidAttemptWasLegacyRef = useRef(false);
  const addItemsAttemptRef = useRef<AppendAttempt | null>(null);
  const appendRecoveryStartedUsersRef = useRef<Set<string>>(new Set());
  const appendAttemptStorageRef = useRef<AppendAttemptStorage | null>(null);

  const getAppendAttemptStorage = (): AppendAttemptStorage => {
    if (appendAttemptStorageRef.current) return appendAttemptStorageRef.current;
    let browserStorage: AppendAttemptStorage | null = null;
    let sessionStorage: AppendAttemptStorage | null = null;
    try {
      if (typeof window !== 'undefined') browserStorage = window.localStorage;
    } catch {
      // Private/restricted renderers may throw while reading localStorage.
    }
    try {
      if (typeof window !== 'undefined') sessionStorage = window.sessionStorage;
    } catch {
      // Session storage may also be restricted.
    }
    appendAttemptStorageRef.current = createSafeAppendAttemptStorage(
      browserStorage,
      sessionStorage,
    );
    return appendAttemptStorageRef.current;
  };

  const readPostpaidAttempt = () => {
    if (typeof window === 'undefined') return null;
    let sharedLegacyAppendRetained = false;
    try {
      const migratedAppend = migrateLegacyAppendAttempt(getAppendAttemptStorage(), { userId: activeUserId || undefined });
      sharedLegacyAppendRetained = migratedAppend !== null
        && getAppendAttemptStorage().getItem(LEGACY_POSTPAID_ATTEMPT_STORAGE_KEY) !== null;
    } catch {
      throw new Error('Unable to recover append retry state');
    }
    if (postpaidAttemptRef.current?.userId === activeUserId) return postpaidAttemptRef.current;
    postpaidAttemptRef.current = null;
    postpaidAttemptKeyRef.current = null;
    postpaidAttemptWasLegacyRef.current = false;
    try {
      const userStorageKey = activeUserId ? getPostpaidOrderAttemptStorageKey(activeUserId) : null;
      const stored = userStorageKey ? window.localStorage.getItem(userStorageKey) : null;
      const parsed = stored ? JSON.parse(stored) as PostpaidAttempt : null;
      if (parsed && parsed.userId === activeUserId) {
        postpaidAttemptRef.current = parsed;
        postpaidAttemptKeyRef.current = userStorageKey;
        return parsed;
      }
      if (userStorageKey && stored !== null) window.localStorage.removeItem(userStorageKey);
      const legacyStored = sharedLegacyAppendRetained ? null : window.localStorage.getItem(POSTPAID_ATTEMPT_STORAGE_KEY);
      const legacyParsed = legacyStored ? JSON.parse(legacyStored) as PostpaidAttempt : null;
      if (legacyParsed && legacyParsed.userId === activeUserId) {
        postpaidAttemptRef.current = legacyParsed;
        postpaidAttemptKeyRef.current = POSTPAID_ATTEMPT_STORAGE_KEY;
        postpaidAttemptWasLegacyRef.current = true;
      } else if (legacyStored !== null) {
        window.localStorage.removeItem(POSTPAID_ATTEMPT_STORAGE_KEY);
      }
    } catch {
      if (activeUserId) window.localStorage.removeItem(getPostpaidOrderAttemptStorageKey(activeUserId));
      if (!sharedLegacyAppendRetained) window.localStorage.removeItem(POSTPAID_ATTEMPT_STORAGE_KEY);
      return null;
    }
    return postpaidAttemptRef.current;
  };
  const savePostpaidAttempt = (attempt: PostpaidAttempt): boolean => {
    postpaidAttemptRef.current = attempt;
    try {
      if (!activeUserId) return false;
      const storageKey = getPostpaidOrderAttemptStorageKey(activeUserId);
      window.localStorage.setItem(storageKey, JSON.stringify(attempt));
      postpaidAttemptKeyRef.current = storageKey;
      return true;
    } catch {
      return false;
    }
  };
  const clearPostpaidAttempt = () => {
    postpaidAttemptRef.current = null;
    try {
      if (postpaidAttemptKeyRef.current) window.localStorage.removeItem(postpaidAttemptKeyRef.current);
      if (postpaidAttemptWasLegacyRef.current) window.localStorage.removeItem(POSTPAID_ATTEMPT_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup failures.
    }
    postpaidAttemptKeyRef.current = null;
    postpaidAttemptWasLegacyRef.current = false;
  };

  const readPrepaidAttempt = () => {
    if (prepaidAttemptRef.current?.userId === activeUserId) return prepaidAttemptRef.current;
    prepaidAttemptRef.current = null;
    if (typeof window === 'undefined') return null;
    try {
      const stored = window.localStorage.getItem(PREPAID_ATTEMPT_STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) as PrepaidAttempt : null;
      if (parsed && parsed.userId === activeUserId) {
        if (parsed.discount && 'override_pin' in parsed.discount) {
          const safeDiscount = { ...parsed.discount };
          delete safeDiscount.override_pin;
          parsed.discount = safeDiscount;
          window.localStorage.setItem(PREPAID_ATTEMPT_STORAGE_KEY, JSON.stringify(parsed));
        }
        prepaidAttemptRef.current = parsed;
      } else window.localStorage.removeItem(PREPAID_ATTEMPT_STORAGE_KEY);
    } catch {
      window.localStorage.removeItem(PREPAID_ATTEMPT_STORAGE_KEY);
    }
    return prepaidAttemptRef.current;
  };
  const savePrepaidAttempt = (attempt: PrepaidAttempt): boolean => {
    try {
      const safeAttempt = { ...attempt };
      if (safeAttempt.discount) {
        const safeDiscount = { ...safeAttempt.discount };
        delete safeDiscount.override_pin;
        safeAttempt.discount = safeDiscount;
      }
      prepaidAttemptRef.current = safeAttempt;
      window.localStorage.setItem(PREPAID_ATTEMPT_STORAGE_KEY, JSON.stringify(safeAttempt));
      return true;
    } catch {
      return false;
    }
  };
  const clearPrepaidAttempt = () => {
    prepaidAttemptRef.current = null;
    try {
      window.localStorage.removeItem(PREPAID_ATTEMPT_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup failures.
    }
  };
  const newIdempotencyKey = () => typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `payment-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const currency = getCurrencySymbol(currentTenant?.currency || 'INR', getCountryByCode(currentTenant?.country ?? 'IN')?.locale);
  const { printBill, printKot } = usePrinterStore();
  const billingIsPrepaid = billingType === 'prepaid';
  const shouldTakePaymentNow = billingIsPrepaid;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const typeParam = params.get('type');
    const platformParam = params.get('platform');
    if (typeParam === 'online') {
      cart.setOrderType('online');
      if (platformParam) {
        cart.setOnlinePlatform(platformParam.toLowerCase());
      }
    }
    // Only apply URL prefill once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const printKotIfEnabled = async (order: Order, force = false) => {
    // Master kot_printing_enabled check gates both manual and automatic prints.
    if (!kotPrintingEnabled) return;
    if (!force && !autoPrintKot) return;

    const copies = Math.min(3, Math.max(1, usePosSettingsStore.getState().kotPrintCopies || 1));
    try {
      for (let copy = 0; copy < copies; copy += 1) {
        const printWarnings = await printKot(order, order.items ? { items: order.items } : undefined);
        if (copy === 0) showPrintWarningsToast(printWarnings);
      }
    } catch (err) {
      console.error('[POS] KOT print failed:', err);
      const msg = err instanceof Error ? err.message : 'print failed';
      const code = `print.kot.${msg.toLowerCase().includes('spool') ? 'spooler_timeout' : 'failed'}`;
      setSupportError({
        code,
        message: t('kotPrintFailed'),
        payload: { event_code: code, message: msg, category: 'printer', diagnostics: { order_id: order.id, stage: 'kot_print' } },
      });
      toast.error(formatKotErrorToast(msg, t('kotPrintFailed')));
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (window.electronAPI?.getWindowState) {
      window.electronAPI
        .getWindowState()
        .then((state) => {
          if (state && typeof state === 'object' && 'isMaximized' in state) {
            setFullscreen(Boolean(state.isMaximized || state.isFullScreen));
          }
        })
        .catch(() => {});

      if (window.electronAPI.onWindowStateChanged) {
        return window.electronAPI.onWindowStateChanged((state) => {
          setFullscreen(Boolean(state?.isMaximized || state?.isFullScreen));
        });
      }
      return;
    }

    const syncFullscreen = () => setFullscreen(document.fullscreenElement != null);
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const { connected: cloudWsConnected } = useCloudRealtime({
    enabled: isCloudApiActive(),
    types: ['table.updated', 'order.created', 'order.updated'],
    onEvent: () => {
      void api.get('/tables').then((res) => {
        if (Array.isArray(res.data?.tables)) setTables(res.data.tables);
      }).catch(() => {});
    },
  });

  // Multi-terminal sync: poll table state (30s safety-net when Cloud WS is live, 10s otherwise) and support fast POS keyboard shortcuts.
  useEffect(() => {
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void api.get('/tables').then((res) => {
          if (Array.isArray(res.data?.tables)) setTables(res.data.tables);
        }).catch(() => {});
      }
    }, cloudWsConnected ? 30_000 : 10_000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowTablePicker(false);
        setCheckoutTable(null);
        setEditingCartItem(null);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (!isElectronEnvironment()) {
          toast('Cash drawer hardware requires Desktop POS');
          return;
        }
        void api.post('/printers/open-drawer', { reason: 'F8 shortcut drawer open' })
          .then(() => toast.success('Cash drawer opened'))
          .catch((err: any) => toast.error(err?.response?.data?.error || 'Could not open cash drawer'));
      } else if (e.key === 'F2') {
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search" i]');
        input?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Optional POS inactivity auto-lock (configured via settings.pos_auto_lock_minutes)
  useEffect(() => {
    api.get('/settings/pos_auto_lock_minutes')
      .then((res) => {
        const mins = Number(res.data?.setting?.value || 0);
        if (Number.isFinite(mins) && mins > 0) setAutoLockMinutes(mins);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (autoLockMinutes <= 0 || screenLocked) return;
    let timer: ReturnType<typeof setTimeout>;
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setScreenLocked(true), autoLockMinutes * 60_000);
    };
    resetTimer();
    const events = ['pointerdown', 'keydown'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [autoLockMinutes, screenLocked]);

  const toggleFullscreen = useCallback(async () => {
    if (typeof window === 'undefined') return;

    if (window.electronAPI?.windowAction) {
      try {
        await window.electronAPI.windowAction('toggle-maximize');
      } catch {
        toast.error(t('fullscreenUnavailable'));
      }
      return;
    }

    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      toast.error(t('fullscreenUnavailable'));
    }
  }, [t]);

  const fetchLatestBill = async (billId: number): Promise<Bill> => {
    const { data } = await api.get(`/bills/${billId}`);
    return data.bill as Bill;
  };

  const printBillForTenant = async (bill: Bill, force = false) => {
    if (!currentTenant) return;
    if (!force && !autoPrintBill) return;

    const copies = Math.min(3, Math.max(1, usePosSettingsStore.getState().billPrintCopies || 1));
    try {
      for (let copy = 0; copy < copies; copy += 1) {
        const printWarnings = await printBill(bill, currentTenant);
        if (copy === 0) showPrintWarningsToast(printWarnings);
      }
    } catch (err) {
      // Non-fatal: print failure should not block the checkout flow.
      const msg = err instanceof Error ? err.message : 'print failed';
      const supportMessage = msg.startsWith('Receipt not printed:')
        ? 'Receipt not printed: unsupported financial row'
        : msg;
      const code = 'print.receipt.failed';
      setSupportError({
        code,
        message: t('receiptPrintFailed'),
        payload: { event_code: code, message: supportMessage, category: 'printer', diagnostics: { bill_id: bill.id, stage: 'receipt_print' } },
      });
      toast.error(formatReceiptErrorToast(msg, t('receiptPrintFailed')));
    }
  };

  const refreshTables = async () => {
    if (!isRestaurant || !tablesRequired) return;
    try {
      const { data } = await api.get('/tables?active=1');
      setTables(data.tables || []);
    } catch { /* ignore */ }
  };

  // Replay persisted append attempt on reload to recover lost in-flight responses.
  useEffect(() => {
    if (!activeUserId || appendRecoveryStartedUsersRef.current.has(activeUserId)) return;

    let pendingAttempt: AppendAttempt | null = null;
    try {
      pendingAttempt = readAppendAttempt(getAppendAttemptStorage(), { userId: activeUserId });
    } catch {
      return;
    }
    if (!pendingAttempt) return;

    appendRecoveryStartedUsersRef.current.add(activeUserId);
    addItemsAttemptRef.current = pendingAttempt;
    api.post(
      `/orders/${pendingAttempt.orderId}/items`,
      {
        items: pendingAttempt.items,
        special_instructions: pendingAttempt.specialInstructions,
      },
      { headers: { 'Idempotency-Key': pendingAttempt.idempotencyKey } },
    ).then(() => {
      const storage = getAppendAttemptStorage();
      if (!clearAppendAttempt(storage, pendingAttempt!)) throw new Error('Unable to clear append retry state');
      if (addItemsAttemptRef.current?.idempotencyKey !== pendingAttempt!.idempotencyKey) return;
      addItemsAttemptRef.current = null;
      // Do not clear cart or checkout state that may have been started while
      // recovery was in flight. A reload starts empty; any current UI is newer.
      toast.success(t('itemsAddedToOrder', { number: pendingAttempt!.orderNumber || pendingAttempt!.orderId }));
      refreshTables();
    }).catch(() => {
      toast.error(t('addItemsFailed'));
    });
  // Runs once per user session to recover persisted append state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserId]);

  useEffect(() => {
    const applyPosSettings = (s: Record<string, any>) => {
      const store = usePosSettingsStore.getState();
      if (s.kot_printing_enabled !== undefined) {
        setKotPrintingEnabled(s.kot_printing_enabled !== 'false');
      }
      if (s.auto_print_kot !== undefined) {
        store.setAutoPrintKot(s.auto_print_kot === 'true');
      }
      if (s.auto_print_bill !== undefined) {
        store.setAutoPrintBill(s.auto_print_bill !== 'false');
      }
      if (s.preorder_flow_mode === 'direct' || s.preorder_flow_mode === 'qr_slip_auto') {
        store.setPreorderFlowMode(s.preorder_flow_mode);
      }
      if (
        s.place_order_print_mode === 'kot_only'
        || s.place_order_print_mode === 'bill_only'
        || s.place_order_print_mode === 'both'
        || s.place_order_print_mode === 'none'
      ) {
        store.setPlaceOrderPrintMode(s.place_order_print_mode);
      }
      if (s.kot_print_copies !== undefined) {
        store.setKotPrintCopies(Number(s.kot_print_copies) || 1);
      }
      if (s.bill_print_copies !== undefined) {
        store.setBillPrintCopies(Number(s.bill_print_copies) || 1);
      }
      if (s.bill_show_payment_qr !== undefined) {
        store.setBillShowPaymentQr(s.bill_show_payment_qr !== 'false');
      }
      if (s.bill_show_upi_qr_on_screen !== undefined) {
        store.setShowUpiQrOnScreen(s.bill_show_upi_qr_on_screen !== 'false');
      }
      if (s.bill_template) {
        store.setBillTemplate(s.bill_template);
      }
      if (s.paper_size === '58mm' || s.paper_size === 'thermal58') {
        store.setPrinterPaperSize('thermal58');
      } else if (s.paper_size === '80mm' || s.paper_size === 'thermal80') {
        store.setPrinterPaperSize('thermal80');
      }
    };

    const fetchData = async () => {
      const cacheKey = getPosCacheKey();
      const cached = usePosDataCacheStore.getState().getSnapshot(cacheKey);
      if (cached) {
        if (cached.business) {
          setBillingType(cached.business.billing_type === 'prepaid' ? 'prepaid' : 'postpaid');
          setTablesRequired(typeof cached.business.tables_required === 'boolean' ? cached.business.tables_required : false);
        }
        if (cached.settings) applyPosSettings(cached.settings);
        if (cached.categories.length > 0) setCategories(cached.categories);
        if (cached.products.length > 0) setProducts(cached.products);
        if (cached.tables.length > 0) setTables(cached.tables);
      }

      try {
        if (isCloudApiActive()) {
          const { data: boot } = await api.get('/pos/bootstrap');
          const d = boot?.business || {};
          setBillingType(d.billing_type === 'prepaid' ? 'prepaid' : 'postpaid');
          const isTablesRequired = typeof d.tables_required === 'boolean' ? d.tables_required : false;
          setTablesRequired(isTablesRequired);
          const s = boot?.settings || {};
          applyPosSettings(s);
          const cats = (boot?.categories as Category[]) || [];
          const prods = (boot?.products as Product[]) || [];
          const tbls = isTablesRequired ? ((boot?.tables as Table[]) || []) : [];
          setCategories(cats);
          setProducts(prods);
          setTables(tbls);
          usePosDataCacheStore.getState().setSnapshot(cacheKey, {
            business: d,
            settings: s,
            categories: cats,
            products: prods,
            tables: tbls,
          });
          if (isTablesRequired) {
            void heldOrders.fetchHeldOrders();
          }
          return;
        }

        // 1. Fetch business settings first (local Express)
        const settingsRes = await api.get('/settings/business');
        const d = settingsRes.data;
        setBillingType(d.billing_type === 'prepaid' ? 'prepaid' : 'postpaid');
        const isTablesRequired = typeof d.tables_required === 'boolean' ? d.tables_required : false;
        setTablesRequired(isTablesRequired);

        api.get('/settings')
          .then((res) => {
            const s = res.data?.settings || {};
            applyPosSettings(s);
          })
          .catch(() => {});

        // 2. Fetch other menu data
        const requests: Promise<{ data: Record<string, unknown> }>[] = [
          api.get('/categories?active=1'),
          api.get('/products?active=1'),
        ];
        
        if (isRestaurant && isTablesRequired) {
          requests.push(api.get('/tables?active=1'));
        }
        
        const [catRes, prodRes, tableRes] = await Promise.all(requests);
        const cats = (catRes.data.categories as Category[]) || [];
        const prods = (prodRes.data.products as Product[]) || [];
        const tbls = tableRes ? ((tableRes.data.tables as Table[]) || []) : [];
        setCategories(cats);
        setProducts(prods);
        setTables(tbls);
        usePosDataCacheStore.getState().setSnapshot(cacheKey, {
          business: d,
          categories: cats,
          products: prods,
          tables: tbls,
        });

        // 3. Fetch held orders conditionally
        if (isTablesRequired) {
          await heldOrders.fetchHeldOrders();
        }
      } catch {
        if (!cached) toast.error(t('menuLoadFailed'));
      }
    };
    fetchData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRestaurant, setBillingType, setTablesRequired, setKotPrintingEnabled]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tableId = params.get('table_id');
      if (tableId && cart.tableId !== tableId) {
        cart.setTableId(tableId);
      }
    }
  }, [cart]);

  const handleProductClick = (product: Product) => {
    if (product.addon_groups && product.addon_groups.length > 0) {
      setAddonProduct(product);
    } else {
      cart.addItem(product, 1);
    }
  };

  const handleAddonAdd = (product: Product, quantity: number, addons: Addon[], instructions: string) => {
    cart.addItem(product, quantity, addons, instructions);
  };

  const handleEditItemSave = (_product: Product, quantity: number, addons: Addon[], instructions: string) => {
    if (!editingCartItem) return;
    cart.updateItemDetails(editingCartItem.id, quantity, addons, instructions);
  };

  // A modal already open means the scan (if one lands) isn't meant for the
  // product grid — e.g. it could be a barcode field inside that modal.
  const anyModalOpen = showTablePicker || !!addonProduct || !!editingCartItem || !!checkoutTable
    || !!paymentBill || showCustomerPrompt || showPrepaidCheckout;

  useBarcodeScanner((code) => {
    const scan = resolveScannedProduct(code, products);
    if (scan) {
      if (scan.scaleBarcode) cart.addItem(scan.product, scan.quantity);
      else handleProductClick(scan.product);
    } else {
      toast.error(t('barcodeNotFound', { code }));
    }
  }, !anyModalOpen);

  const handlePlaceOrder = async () => {
    if (cart.items.length === 0) {
      toast.error(t('cartEmpty'));
      return;
    }
    if (customerMandatory && !cart.customerId) {
      setShowCustomerPrompt(true);
      return;
    }

    // Prepaid stores collect payment before finishing the order (online aggregator orders auto-settle).
    if (shouldTakePaymentNow && cart.orderType !== 'online') {
      setShowPrepaidCheckout(true);
      return;
    }

    // Postpaid store / unpaid order → place order, kitchen gets the ticket, payment collected later
    setSubmitting(true);
    try {
      let orderForKot: Order;

      if (pendingOrder) {
        // Add new items to an existing order with a durable retry key.
        const newItems = cart.items.map((item) => ({
          product_id: item.product.id,
          quantity: item.quantity,
          addons: item.addons.length > 0
            ? item.addons.map((a) => ({ id: a.id, name: a.name, price: a.price, quantity: a.quantity || 1 }))
            : null,
          special_instructions: item.special_instructions || null,
        }));
        const specialInstructions = cart.orderNotes || undefined;
        const itemFingerprint = buildAppendItemsFingerprint(pendingOrder.id, newItems, specialInstructions);
        const storage = getAppendAttemptStorage();
        const itemAttempt = getOrCreateAppendAttempt(storage, {
          userId: activeUserId || '',
          orderId: pendingOrder.id,
          fingerprint: itemFingerprint,
          createKey: newIdempotencyKey,
          items: newItems,
          specialInstructions,
          orderNumber: pendingOrder.order_number,
        });
        addItemsAttemptRef.current = itemAttempt;
        const { data } = await api.post(
          `/orders/${pendingOrder.id}/items`,
          { items: newItems, special_instructions: specialInstructions },
          { headers: { 'Idempotency-Key': itemAttempt.idempotencyKey } },
        );
        toast.success(t('itemsAddedToOrder', { number: pendingOrder.order_number }));
        const updatedOrder = data.order as Order;
        const existingItemIds = new Set((pendingOrder.items || []).map((item) => Number(item.id)));
        const appendedItems = (updatedOrder.items || []).filter((item) => !existingItemIds.has(Number(item.id)));
        orderForKot = appendedItems.length > 0 ? { ...updatedOrder, items: appendedItems } : updatedOrder;
        if (!clearAppendAttempt(storage, itemAttempt)) throw new Error('Unable to clear append retry state');
        addItemsAttemptRef.current = null;
        setPendingOrder(null);
      } else {
        const selectedBranchId = useBranchStore.getState().getEffectiveBranchId()
          || (currentTenant as { branch_id?: string } | null)?.branch_id
          || undefined;
        const isOnlineOrder = cart.orderType === 'online';
        const parsedTabletTotal = isOnlineOrder && cart.tabletTotal.trim() !== '' && Number.isFinite(Number(cart.tabletTotal))
          ? Number(cart.tabletTotal)
          : undefined;
        const orderPayload = {
          branch_id: selectedBranchId,
          table_id: cart.tableId,
          customer_id: cart.customerId,
          customer_name: cart.customer?.name || undefined,
          customer_phone: cart.customer?.phone || undefined,
          type: cart.orderType,
          guest_count: cart.guestCount,
          special_instructions: cart.orderNotes || undefined,
          delivery_address: cart.orderType === 'delivery' ? cart.deliveryAddress || undefined : undefined,
          online_platform: isOnlineOrder ? cart.onlinePlatform || undefined : undefined,
          external_order_id: isOnlineOrder ? cart.externalOrderId || undefined : undefined,
          packaging_charge: isOnlineOrder && cart.packagingCharge > 0 ? cart.packagingCharge : undefined,
          tablet_total: parsedTabletTotal,
          auto_settle_aggregator: isOnlineOrder ? true : undefined,
          items: cart.items.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
            addons: item.addons.length > 0
              ? item.addons.map((a) => ({ id: a.id, name: a.name, price: a.price, quantity: a.quantity || 1 }))
              : null,
            special_instructions: item.special_instructions || null,
          })),
        };
        const orderFingerprint = JSON.stringify(orderPayload);
        const priorOrderAttempt = readPostpaidAttempt();
        const orderAttempt: PostpaidAttempt = priorOrderAttempt?.userId === activeUserId && priorOrderAttempt.fingerprint === orderFingerprint
          ? priorOrderAttempt
          : { userId: activeUserId || '', fingerprint: orderFingerprint, idempotencyKey: newIdempotencyKey() };
        if (!savePostpaidAttempt(orderAttempt)) throw new Error(t('placeOrderFailed'));
        const { data } = orderAttempt.order
          ? { data: { order: orderAttempt.order } }
          : await api.post('/orders', orderPayload, { headers: { 'Idempotency-Key': orderAttempt.idempotencyKey } });
        if (!orderAttempt.order) savePostpaidAttempt({ ...orderAttempt, order: data.order as Order });
        toast.success(t('orderPlaced', { number: data.order.order_number }));
        const selectedTable = cart.tableId ? tables.find((tbl) => String(tbl.id) === String(cart.tableId)) : undefined;
        orderForKot = {
          ...(data.order as Order),
          type: (data.order as Order).type || cart.orderType,
          created_at: (data.order as Order).created_at || new Date().toISOString(),
          table: (data.order as Order).table || (selectedTable ? { name: selectedTable.name } : undefined),
          special_instructions: (data.order as Order).special_instructions || cart.orderNotes || undefined,
          ...(user?.name ? { created_by_name: user.name } : {}),
        } as Order;
        clearPostpaidAttempt();
      }

      const tableIdToClear = cart.tableId;
      const heldIdToClear = cart.heldOrderId || undefined;
      const skipBillPrintForOnline = cart.orderType === 'online';
      cart.clearCart({ preserveOnlineChannel: cart.stayInOnlineMode });
      setMobileCartOpen(false);
      setSubmitting(false);

      // Run secondary cleanup, table refresh, and auto-printing in the background
      // so slow secondary calls never leave the Place Order button stuck on "Placing...".
      void (async () => {
        if (tableIdToClear) {
          try {
            const deleted = await heldOrders.removeHeldOrder(tableIdToClear, heldIdToClear);
            if (!deleted) await heldOrders.fetchHeldOrders();
          } catch (heldOrderError) {
            console.error('Failed to clear held order after placing order', heldOrderError);
          }
        }
        await refreshTables().catch(() => {});

        const { placeOrderPrintMode, kotPrintingEnabled: ktEnabled } = usePosSettingsStore.getState();
        const shouldPrintKotOnOrder = ktEnabled && (placeOrderPrintMode === 'kot_only' || placeOrderPrintMode === 'both');
        const shouldPrintBillOnOrder = !skipBillPrintForOnline && (placeOrderPrintMode === 'bill_only' || placeOrderPrintMode === 'both');

        if (shouldPrintKotOnOrder) {
          await printKotIfEnabled(orderForKot, true).catch(() => {});
        }

        if (shouldPrintBillOnOrder) {
          try {
            const { data: generatedBillData } = await api.post('/bills/generate', { order_id: orderForKot.id });
            if (generatedBillData?.bill) {
              await printBillForTenant(generatedBillData.bill, true);
            }
          } catch (billErr) {
            console.error('Auto-bill generation/print failed on Place Order', billErr);
          }
        }
      })();
    } catch {
      toast.error(t('placeOrderFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  // Handle prepaid checkout - place order and pay in one step
  const handlePrepaidCheckout = async (payments: PrepaidPayment[], walletAmount: number, discount: PrepaidDiscount | null) => {
    const isPrepaidCheckout = shouldTakePaymentNow;
    setShowPrepaidCheckout(false);
    setSubmitting(true);
    const orderItems = cart.items.map((item) => ({
      product_id: item.product.id,
      quantity: item.quantity,
      addons: item.addons.length > 0
        ? item.addons.map((a) => ({ id: a.id, name: a.name, price: a.price, quantity: a.quantity || 1 }))
        : null,
      special_instructions: item.special_instructions || null,
    }));
    const paymentLines = payments
      .filter((p) => p.amount > 0)
      .map((p) => ({
        method: p.method,
        ...(p.payment_method_id !== undefined ? { payment_method_id: p.payment_method_id } : {}),
        amount: p.amount,
      }));
    if (walletAmount > 0) paymentLines.push({ method: 'wallet', amount: walletAmount });
    const paymentFingerprint = JSON.stringify({ payments: paymentLines, customer_id: cart.customerId });
    const cartFingerprint = JSON.stringify({
      table_id: cart.tableId,
      customer_id: cart.customerId,
      type: cart.orderType,
      guest_count: cart.guestCount,
      special_instructions: cart.orderNotes,
      online_platform: cart.orderType === 'online' ? cart.onlinePlatform : undefined,
      external_order_id: cart.orderType === 'online' ? cart.externalOrderId : undefined,
      items: orderItems,
    });
    const storedAttempt = readPrepaidAttempt();
    const existingAttempt = storedAttempt && storedAttempt.userId === activeUserId && storedAttempt.cartFingerprint === cartFingerprint
      && storedAttempt.orderIdempotencyKey && storedAttempt.paymentIdempotencyKey
      ? storedAttempt
      : null;
    const currentDiscount = discount && discount.value > 0 ? discount : null;
    const discountFingerprint = (value: PrepaidDiscount | null | undefined) => JSON.stringify(
      value ? { type: value.type, value: value.value, reason: value.reason } : null,
    );
    const discountChanged = !!existingAttempt
      && discountFingerprint(existingAttempt.discount) !== discountFingerprint(currentDiscount);
    const retryDiscount = currentDiscount;
    let attempt: PrepaidAttempt = existingAttempt
      ? {
        ...existingAttempt,
        discount: retryDiscount,
        bill: discountChanged ? undefined : existingAttempt.bill,
        paymentFingerprint,
        paymentIdempotencyKey: existingAttempt.paymentFingerprint === paymentFingerprint && !discountChanged
          ? existingAttempt.paymentIdempotencyKey
          : newIdempotencyKey(),
      }
      : {
        userId: activeUserId || '',
        cartFingerprint,
        paymentFingerprint,
        discount: discount && discount.value > 0 ? discount : null,
        orderIdempotencyKey: newIdempotencyKey(),
        paymentIdempotencyKey: newIdempotencyKey(),
      };
    // Persist the key before the first order mutation. The server replays the
    // order response if this renderer loses the response or restarts.
    if (!savePrepaidAttempt(attempt)) {
      clearPrepaidAttempt();
      toast.error(t('processOrderFailed'));
      setSubmitting(false);
      return;
    }
    let orderData: { order: Order };
    let billData: { bill: Bill };
    try {
      if (existingAttempt?.bill && discountChanged) {
        try {
          const { data: currentBillData } = await api.get(`/bills/${existingAttempt.bill.id}`);
          if (currentBillData.bill?.payment_status === 'paid') {
            // A lost payment response wins over a later UI edit; replay the
            // original request instead of mutating an already-settled bill.
            attempt = {
              ...attempt,
              discount: existingAttempt.discount,
              bill: existingAttempt.bill,
              paymentFingerprint: existingAttempt.paymentFingerprint,
              paymentIdempotencyKey: existingAttempt.paymentIdempotencyKey,
            };
            savePrepaidAttempt(attempt);
          }
        } catch {
          // An unknown bill state must replay the original request. Applying a
          // new discount/key could turn a committed payment into a stuck retry.
          attempt = {
            ...attempt,
            discount: existingAttempt.discount,
            bill: existingAttempt.bill,
            paymentFingerprint: existingAttempt.paymentFingerprint,
            paymentIdempotencyKey: existingAttempt.paymentIdempotencyKey,
          };
          savePrepaidAttempt(attempt);
        }
      }
      if (attempt.order) {
        orderData = { order: attempt.order };
      } else {
        const { data } = await api.post('/orders', {
          table_id: cart.tableId,
          customer_id: cart.customerId,
          customer_name: cart.customer?.name || undefined,
          customer_phone: cart.customer?.phone || undefined,
          type: cart.orderType,
          guest_count: cart.guestCount,
          special_instructions: cart.orderNotes || undefined,
          delivery_address: cart.orderType === 'delivery' ? cart.deliveryAddress || undefined : undefined,
          online_platform: cart.orderType === 'online' ? cart.onlinePlatform || undefined : undefined,
          external_order_id: cart.orderType === 'online' ? cart.externalOrderId || undefined : undefined,
          items: orderItems,
        }, { headers: { 'Idempotency-Key': attempt.orderIdempotencyKey } });
        orderData = data;
        savePrepaidAttempt({ ...attempt, order: data.order });
      }
      const orderId = orderData.order.id;

      // Apply discount before bill generation so bill totals reflect discounted net amounts.
      const effectiveDiscount = attempt.discount;
      const discountForRequest = effectiveDiscount && currentDiscount
        && discountFingerprint(effectiveDiscount) === discountFingerprint(currentDiscount)
        ? { ...effectiveDiscount, override_pin: currentDiscount.override_pin }
        : effectiveDiscount;
      let discountAlreadyApplied = false;
      if (!attempt.bill && (discountChanged || (effectiveDiscount && effectiveDiscount.value > 0)) && attempt.order) {
        try {
          const { data: currentOrderData } = await api.get(`/orders/${orderId}`);
          const serverDiscount = currentOrderData.order?.discount_type && Number(currentOrderData.order.discount_value) > 0
            ? {
              type: currentOrderData.order.discount_type,
              value: Number(currentOrderData.order.discount_value),
              reason: currentOrderData.order.discount_reason || undefined,
            }
            : null;
          discountAlreadyApplied = discountFingerprint(serverDiscount) === discountFingerprint(effectiveDiscount);
        } catch {
          // If the order cannot be read, retain the safe retry behavior below;
          // an approval PIN may be required to reapply an uncertain discount.
        }
      }
      if (!attempt.bill && !discountAlreadyApplied && (discountChanged || (effectiveDiscount && effectiveDiscount.value > 0))) {
        await api.patch(`/orders/${orderId}/discount`, {
          discount_type: discountForRequest?.type || 'percentage',
          discount_value: discountForRequest?.value || 0,
          discount_reason: discountForRequest?.reason,
          override_pin: discountForRequest?.override_pin,
        });
      }

      if (attempt.bill) {
        billData = { bill: attempt.bill };
      } else {
        const { data: generatedBill } = await api.post('/bills/generate', { order_id: orderId });
        billData = generatedBill;
        savePrepaidAttempt({ ...attempt, order: orderData.order, bill: generatedBill.bill });
      }

      // Record every split in one atomic request. The persisted bill/key pair
      // makes a lost response safe to retry without creating a second order.
      const paymentResponse = await api.post(
        `/bills/${billData.bill.id}/payments`,
        { payments: paymentLines, customer_id: cart.customerId },
        { headers: { 'Idempotency-Key': attempt.paymentIdempotencyKey } },
      );
      const paidBill: Bill = paymentResponse.data?.bill || billData.bill;
      const pointsEarned = paymentResponse.data?.loyaltyPointsEarned > 0
        ? paymentResponse.data.loyaltyPointsEarned
        : 0;

      if (paidBill.payment_status !== 'paid') {
        toast.error(t('paymentIncomplete', {
          amount: currencyFmt(Number(paidBill.balance) || 0),
        }));
        return;
      }

      const successMsg = pointsEarned > 0
        ? t('orderPaidWithPoints', { number: orderData.order.order_number, points: pointsEarned })
        : t('orderPaid', { number: orderData.order.order_number });
      toast.success(successMsg);
      const tableIdToClear = cart.tableId;
      const heldIdToClear = cart.heldOrderId || undefined;
      cart.clearCart();
      clearPrepaidAttempt();
      setMobileCartOpen(false);
      setSubmitting(false);

      void (async () => {
        if (tableIdToClear) {
          try {
            const deleted = await heldOrders.removeHeldOrder(tableIdToClear, heldIdToClear);
            if (!deleted) await heldOrders.fetchHeldOrders();
          } catch (heldOrderError) {
            console.error('Failed to clear held order after payment', heldOrderError);
          }
        }
        await refreshTables().catch(() => {});
        await printKotIfEnabled(orderData.order).catch(() => {});
        await printBillForTenant(paidBill, isPrepaidCheckout).catch(() => {});
      })();
    } catch {
      toast.error(t('processOrderFailed'));
    } finally {
      setSubmitting(false);
    }
  };


  const handleSelectAvailableTable = (tableId: string, customer?: { id: number; name: string; phone: string } | null) => {
    cart.setTableId(tableId);
    if (customer) {
      cart.setCustomer({ ...customer, email: null, visits_count: 0, total_spent: 0, last_visit_at: null, country_code: '' });
    }
    setShowTablePicker(false);
  };

  const handleSelectOccupiedTable = async (table: Table) => {
    const activeOrder = table.current_order || table.activeOrder || null;
    const activeCustomerId = activeOrder?.customer_id;
    const activeCustomerName = activeOrder?.customer?.name || t('anotherCustomer');

    if (
      cart.customerId != null &&
      activeCustomerId != null &&
      String(cart.customerId) !== String(activeCustomerId)
    ) {
      const shouldProceed = await confirm(
        t('customerMismatchWarning', { customer: activeCustomerName }),
        {
          title: t('customerMismatchTitle'),
          confirmLabel: t('proceedAnyway'),
        },
      );

      if (!shouldProceed) return;
    }

    setShowTablePicker(false);
    setCheckoutTable(table);
  };

  const handleSelectHeldTable = async (tableId: string) => {
    try {
      const held = await heldOrders.restoreOrder(tableId);
      if (held) {
        cart.loadItems(held.items, tableId, held.customerId, held.guestCount, held.orderNotes, held.id);
        cart.setOrderType('dine_in');
      } else {
        await heldOrders.fetchHeldOrders();
        toast.error(t('loadOrderFailed'));
      }
    } catch {
      toast.error(t('loadOrderFailed'));
    } finally {
      setShowTablePicker(false);
      await refreshTables();
    }
  };

  const handleHoldTable = async (tableId: string) => {
    if (cart.items.length === 0) {
      toast.error(t('cartEmpty'));
      return;
    }
    const tableName = tables.find((t) => t.id === tableId)?.name || tableId;
    try {
      await heldOrders.holdOrder(tableId, cart.items, cart.customerId, cart.guestCount, cart.orderNotes);
      cart.clearCart();
      setShowTablePicker(false);
      toast.success(t('orderHeld', { tableName }));
      await refreshTables();
    } catch {
      toast.error(t('holdOrderFailed'));
    }
  };

  const handleAddItemsToOrder = (table: Table, order: Order) => {
    setCheckoutTable(null);
    cart.setTableId(table.id);
    cart.setOrderType('dine_in');
    cart.setGuestCount(order.guest_count || 1);
    cart.setOrderNotes(order.special_instructions || '');
    setPendingOrder(order);
    toast(`${t('addingItemsToOrder', { number: order.order_number })} ${t('placeOrderReady')}`, { icon: 'ℹ️' });
  };

  // Add cart items directly to existing order
  const handleAddCartToOrder = async (table: Table, order: Order) => {
    if (cart.items.length === 0) {
      toast.error(t('cartEmpty'));
      return;
    }
    setSubmitting(true);
    try {
      const items = cart.items.map((item) => ({
        product_id: item.product.id,
        quantity: item.quantity,
        addons: item.addons.length > 0
          ? item.addons.map((a) => ({ id: a.id, name: a.name, price: a.price, quantity: a.quantity || 1 }))
          : null,
        special_instructions: item.special_instructions || null,
      }));
      const specialInstructions = order.special_instructions || undefined;
      const fingerprint = buildAppendItemsFingerprint(order.id, items, specialInstructions);
      const storage = getAppendAttemptStorage();
      const itemAttempt = getOrCreateAppendAttempt(storage, {
        userId: activeUserId || '',
        orderId: order.id,
        fingerprint,
        createKey: newIdempotencyKey,
        items,
        specialInstructions,
        orderNumber: order.order_number,
      });
      addItemsAttemptRef.current = itemAttempt;
      const { data } = await api.post(`/orders/${order.id}/items`, {
        items,
        special_instructions: specialInstructions,
      }, { headers: { 'Idempotency-Key': itemAttempt.idempotencyKey } });
      // A resolved response is the confirmation boundary. Keep the durable
      // attempt through all network errors so a lost response can replay it.
      if (!clearAppendAttempt(storage, itemAttempt)) throw new Error('Unable to clear append retry state');
      addItemsAttemptRef.current = null;
      toast.success(t('itemsAddedToOrder', { number: order.order_number }));
      const updatedOrder = data.order as Order;
      const existingItemIds = new Set((order.items || []).map((item) => Number(item.id)));
      const appendedItems = (updatedOrder.items || []).filter((item) => !existingItemIds.has(Number(item.id)));
      await printKotIfEnabled(appendedItems.length > 0 ? { ...updatedOrder, items: appendedItems } : updatedOrder);
      cart.clearCart();
      setCheckoutTable(null);
      refreshTables();
    } catch {
      toast.error(t('addItemsFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaymentComplete = async () => {
    const bill = paymentBill; // capture before clearing state
    setPaymentBill(null);
    setCheckoutTable(null);
    refreshTables();

    if (bill) {
      try {
        await printBillForTenant(await fetchLatestBill(bill.id));
      } catch {
        toast.error(t('receiptPrintFailed'));
      }
    }
  };

  const cartPanelProps = {
    tables,
    currency,
    submitting,
    onPlaceOrder: handlePlaceOrder,
    onShowTablePicker: () => setShowTablePicker(true),
    onEditItem: setEditingCartItem,
    existingOrder: pendingOrder,
  };

  const itemCount = cart.itemCount();

  return (
    <>
      <PosScreenLockModal
        open={screenLocked}
        pinLogin={pinLogin}
        onUnlocked={() => setScreenLocked(false)}
      />
      {supportError && (
        <div className="fixed bottom-4 start-4 z-50 w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-red-200 bg-card p-4 shadow-xl">
          {sentTicketId ? (
            <>
              <p className="font-semibold text-red-800">{tSupport('requestQueued')}</p>
              {delivery.status === 'delivered' && delivery.supportCode ? (
                <>
                  <p className="mt-1 text-sm font-semibold text-foreground">{tSupport('supportCode')}: <Ltr as="span" className="font-mono">{delivery.supportCode}</Ltr></p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{tSupport('supportCodeHint')}</p>
                </>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  {delivery.status === 'failed' ? tSupport('stillQueuedLocally') : tSupport('confirmingDelivery')}
                </p>
              )}
              <div className="mt-3">
                <button className="rounded border px-3 py-2 text-sm" onClick={() => { setSupportError(null); setSentTicketId(null); }}>{tSupport('dismiss')}</button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold text-red-800">{t('printingFailed')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{supportError.message}</p>
              {typeof supportError.payload.diagnostics === 'object' && supportError.payload.diagnostics && 'message' in (supportError.payload.diagnostics as Record<string, unknown>) ? (
                <p className="mt-1 text-xs text-muted-foreground">{String((supportError.payload.diagnostics as Record<string, unknown>).message)}</p>
              ) : null}
              <details className="mt-2 text-xs text-muted-foreground">
                <summary className="cursor-pointer">{tSupport('showPayload')}</summary>
                <Ltr as="pre" className="mt-2 max-h-32 overflow-auto rounded bg-muted p-2">{JSON.stringify(
                  diagnosticsPreview
                    ? { ...supportError.payload, diagnostics: { ...(supportError.payload.diagnostics as Record<string, unknown> | undefined), ...diagnosticsPreview } }
                    : supportError.payload,
                  null, 2,
                )}</Ltr>
              </details>
              <div className="mt-3 flex gap-2">
                <button
                  className="rounded bg-brand px-3 py-2 text-sm font-medium text-white"
                  onClick={async () => {
                    const clientTicketId = crypto.randomUUID();
                    try {
                      await api.post('/support-ticket', {
                        ...supportError.payload,
                        subject: 'Order It Up printing problem',
                        correlation_id: crypto.randomUUID(),
                        client_ticket_id: clientTicketId,
                      });
                      toast.success(tSupport('queued'));
                      setSentTicketId(clientTicketId);
                    } catch {
                      toast.error(t('supportRequestQueueFailed'));
                    }
                  }}
                >{tSupport('getHelp')}</button>
                <button className="rounded border px-3 py-2 text-sm" onClick={() => setSupportError(null)}>{tSupport('dismiss')}</button>
              </div>
            </>
          )}
        </div>
      )}
      <PosTopbar
        tables={tables}
        onShowTablePicker={() => setShowTablePicker(true)}
        fullscreen={fullscreen}
        onToggleFullscreen={toggleFullscreen}
        search={search}
        setSearch={setSearch}
        onSearchEnter={(term) => {
          const trimmed = term.trim();
          if (!trimmed) return;
          const match = resolveScannedProduct(trimmed, products);
          if (match) {
            if (match.scaleBarcode) cart.addItem(match.product, match.quantity);
            else handleProductClick(match.product);
            setSearch('');
          }
        }}
      />

      {/* Main content area */}
      <div className="flex flex-1 min-h-0 overflow-hidden bg-background">
        {/* Product Grid (contains its own left sidebar for categories) */}
        <div className="flex-1 min-w-0 h-full flex flex-col">
          <ProductGrid
            categories={categories}
            products={products}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            search={search}
            setSearch={setSearch}
            currency={currency}
            onProductClick={handleProductClick}
            sidebarOpen={leftSidebarOpen}
          />
        </div>

        {/* Desktop & Landscape Tablet Cart — always open at lg+ (1024px+), drawer below lg */}
        <div className="hidden lg:flex lg:w-[300px] xl:w-[340px] lg:shrink-0 h-full min-h-0 border-l border-border bg-card">
          <CartPanel {...cartPanelProps} />
        </div>
      </div>

      {/* Mobile & Portrait Tablet: Floating Cart Pill / Button + Bottom Sheet — outside flex container */}
      <Drawer open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <DrawerTrigger asChild>
          <button
            data-testid="mobile-cart-trigger"
            className={`touch-target fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 end-3 sm:end-5 z-40 bg-brand text-white rounded-full shadow-lg hover:bg-brand-hover active:bg-brand-hover transition-all lg:hidden flex items-center justify-center gap-2 ${
              itemCount > 0 ? 'h-12 px-4' : 'w-13 h-13'
            }`}
            aria-label={t('cart')}
          >
            <ShoppingCart size={20} />
            {itemCount > 0 && (
              <>
                <span className="text-xs font-bold tabular-nums">{itemCount}</span>
                <span className="text-xs opacity-75">·</span>
                <span className="text-sm font-bold tabular-nums">{currencyFmt(cart.subtotal())}</span>
              </>
            )}
          </button>
        </DrawerTrigger>
        <DrawerContent className="max-h-[85dvh]">
          <div className="overflow-y-auto max-h-[80dvh] px-2 pb-2">
            <CartPanel {...cartPanelProps} variant="drawer" />
          </div>
        </DrawerContent>
      </Drawer>

      {/* Modals */}
      {isRestaurant && showTablePicker && (
        <TablePickerModal
          tables={tables}
          selectedTableId={cart.tableId}
          onSelectAvailable={handleSelectAvailableTable}
          onSelectOccupied={handleSelectOccupiedTable}
          onSelectHeld={handleSelectHeldTable}
          onPlaceOrder={handlePlaceOrder}
          onHoldTable={handleHoldTable}
          onClose={() => setShowTablePicker(false)}
        />
      )}

      {addonProduct && (
        <AddonModal
          product={addonProduct}
          currency={currency}
          onAdd={handleAddonAdd}
          onClose={() => setAddonProduct(null)}
        />
      )}

      {editingCartItem && (
        <AddonModal
          product={editingCartItem.product}
          currency={currency}
          mode="edit"
          initialQuantity={editingCartItem.quantity}
          initialAddons={editingCartItem.addons}
          initialInstructions={editingCartItem.special_instructions}
          onAdd={handleEditItemSave}
          onClose={() => setEditingCartItem(null)}
        />
      )}

      {checkoutTable && (
        <TableCheckoutModal
          table={checkoutTable}
          currency={currency}
          cartItemCount={cart.itemCount()}
          onClose={() => setCheckoutTable(null)}
          onAddItems={handleAddItemsToOrder}
          onPayment={(bill) => { setCheckoutTable(null); setPaymentBill(bill); }}
          onAddCartToOrder={handleAddCartToOrder}
        />
      )}

      {paymentBill && (
        <PaymentModal
          bill={paymentBill}
          currency={currency}
          onClose={() => setPaymentBill(null)}
          onPaid={handlePaymentComplete}
          onBillUpdate={(updated) => setPaymentBill(updated)}
        />
      )}

      <CustomerPromptModal
        open={showCustomerPrompt}
        onClose={() => setShowCustomerPrompt(false)}
      />

      {ConfirmDialog}

      {/* Prepaid Checkout Modal - Payment BEFORE order is placed */}
      {showPrepaidCheckout && (
        <PrepaidCheckoutModal
          currency={currency}
          onClose={() => setShowPrepaidCheckout(false)}
          onConfirm={handlePrepaidCheckout}
        />
      )}

    </>
  );
}
