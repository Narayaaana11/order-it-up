'use client';

import { useState, useEffect, useRef } from 'react';
import api, { createPollingController, isCloudApiActive, isElectronEnvironment } from '@/lib/api';
import { useCloudRealtime } from '@/hooks/useCloudRealtime';
import { useAuthStore } from '@/store/auth';
import { useBranchStore } from '@/store/branch';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { CreditCard, Trash2, RotateCcw, Clock, MessageCircle, Printer, XCircle, Lock, Percent, Banknote, Search, Plus, ChevronDown, ChevronRight, UserPlus, User, ShoppingBag, Send, Loader2, Ban, Download, LayoutGrid, Table as TableIcon, Calendar, CheckCircle2, Bike, Eye, FileText, X } from 'lucide-react';
import toast from 'react-hot-toast';
import PaymentModal from '@/components/pos/PaymentModal';
import CreateCustomerModal from '@/components/pos/CreateCustomerModal';
import { DeliveryDispatchModal } from '@/components/orders/DeliveryDispatchModal';
import { CancelOrderModal } from '@/components/orders/CancelOrderModal';
import { VoidOrderItemModal } from '@/components/orders/VoidOrderItemModal';
import { OrderDiscountModal } from '@/components/orders/OrderDiscountModal';
import { AddOrderItemsModal } from '@/components/orders/AddOrderItemsModal';
import { shareBillViaWhatsApp, sendBillViaOTU } from '@/lib/whatsapp-share';
import { useConfirm } from '@/hooks/use-confirm';
import type { OrderItem, Table, Product, Customer } from '@/lib/types';
import type { Order, Bill } from '@/lib/types';
import { getCurrencySymbol, getCountryByCode } from '@/lib/countries';
import { useCurrencyUnitAdapter } from '@/hooks/useCurrencyUnitAdapter';
import { getDiscountInputStep, normalizeFixedDiscountValue } from '@/lib/currency-input';
import { parseDbTimestamp } from '@/lib/utils';
import { usePrinterStore } from '@/hooks/usePrinter';
import { showPrintWarningsToast } from '@/lib/printer/warnings-toast';
import { formatReceiptErrorToast, extractPrinterErrorMessage } from '@/lib/printer/warnings';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { useHeldOrdersStore } from '@/store/held-orders';
import { useRouter } from 'next/navigation';
import { useCartStore } from '@/store/cart';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useTranslations, useLocale, type AppConfig } from 'use-intl';
import { Ltr } from '@/components/layout/Ltr';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useWhatsAppReady } from '@/hooks/useWhatsAppReady';
import {
  defaultDiscountTypeForMode,
  isDiscountTypeAllowed,
  normalizeDiscountMode,
  type DiscountMode,
  type DiscountType,
} from '@/lib/discount-settings';
import {
  buildAppendItemsFingerprint,
  clearAppendAttempt,
  createSafeAppendAttemptStorage,
  getOrCreateAppendAttempt,
  readAppendAttempt,
  type AppendAttempt,
  type AppendAttemptStorage,
} from '@/lib/append-attempt';
import { preferChildScopedBill } from '@/lib/printer/tax-components';
import { ROLE_ACCESS, hasRole } from '@shared/role-permissions';

type OrdersKey = keyof AppConfig['Messages']['orders'];

const itemStatusConfig: Record<OrderItem['status'], { dot: string; color: string; labelKey: OrdersKey }> = {
  pending: { dot: 'bg-yellow-400', color: 'text-yellow-700', labelKey: 'itemStatusWaiting' },
  preparing: { dot: 'bg-blue-500', color: 'text-blue-700', labelKey: 'itemStatusPreparing' },
  ready: { dot: 'bg-green-500', color: 'text-green-700', labelKey: 'itemStatusReady' },
  served: { dot: 'bg-purple-500', color: 'text-purple-700', labelKey: 'itemStatusServed' },
  cancelled: { dot: 'bg-red-400', color: 'text-red-500', labelKey: 'itemStatusCancelled' },
  voided: { dot: 'bg-red-500', color: 'text-red-600 line-through', labelKey: 'itemStatusVoided' },
  void_adjustment: { dot: 'bg-red-300', color: 'text-red-500 italic', labelKey: 'itemStatusVoidAdjustment' },
};

const orderStatusBadge: Record<Order['status'], { bg: string; text: string; border: string; labelKey: OrdersKey }> = {
  pending: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', labelKey: 'pending' },
  preparing: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', labelKey: 'preparing' },
  ready: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', labelKey: 'ready' },
  served: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', labelKey: 'served' },
  completed: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', labelKey: 'completed' },
  cancelled: { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', labelKey: 'cancelled' },
};

const paymentStatusBadge: Record<'paid' | 'partial' | 'unpaid', { bg: string; text: string; border: string; labelKey: OrdersKey }> = {
  paid: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', labelKey: 'paid' },
  partial: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', labelKey: 'partiallyPaid' },
  unpaid: { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', labelKey: 'unpaidBadge' },
};

// Typed leaf-key order-type map.
const ORDER_TYPE_KEYS = {
  dine_in: 'dineIn',
  takeaway: 'takeaway',
  delivery: 'delivery',
  online: 'online',
} as const satisfies Record<Order['type'], OrdersKey>;

type FilterType = 'all' | 'active' | 'unpaid' | 'held';

const tabLabelKey: Record<FilterType, OrdersKey> = {
  all: 'all',
  active: 'active',
  unpaid: 'unpaidBadge',
  held: 'held',
};

// Consolidated state types
interface Filters {
  search: string;
  table: string;
  type: string;
  status: string;
  date: string;
}

interface CancelModal {
  order: Order;
  reason: string;
  freeTable: boolean;
  overridePin: string;
}

interface VoidItemModal {
  orderId: number;
  itemId: number;
  productName: string;
  overridePin: string;
}

interface DiscountModal {
  order: Order;
  type: DiscountType;
  value: number;
  reason: string;
}

export default function OrdersPage() {
  const [showDeliveryDispatch, setShowDeliveryDispatch] = useState(false);
  const { currentTenant, user } = useAuthStore();
  const { printBill } = usePrinterStore();
  const heldOrdersStore = useHeldOrdersStore();
  const router = useRouter();
  const cartStore = useCartStore();
  const { setTablesRequired, autoPrintBill, printerUseUnicode, printerArabicShaping } = usePosSettingsStore();
  const tOrders = useTranslations('orders');
  const tPos = useTranslations('pos');
  const tCommon = useTranslations('common');
  const tNav = useTranslations('nav');
  const tWhatsappSend = useTranslations('whatsapp.send');

  // sendBillViaOTU (shared with PaymentModal) takes a translator callback;
  // bridge the typed `whatsapp.send` namespace to that contract.
  const whatsappSendT = (key: string): string =>
    tWhatsappSend(
      key.replace(/^whatsapp\.send\./, '') as
        | 'success'
        | 'failed'
        | 'error.notConnected'
        | 'error.notOnWhatsapp'
        | 'error.blocked'
        | 'error.rateLimited',
    );
  const { formatTime, formatDateTime } = useFormatDate();
  const locale = useLocale();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewingBillId, setPreviewingBillId] = useState<number | null>(null);
  // Snapshot of "now" for the "Xm ago" timestamps below — Date.now() can't be called directly
  // during render (impure), so it's held in state and refreshed periodically instead.
  const [now, setNow] = useState(() => Date.now());
  const [tabFilter, setTabFilter] = useState<FilterType>('all');
  const [paymentBill, setPaymentBill] = useState<Bill | null>(null);
  const [tables, setTables] = useState<Table[]>([]);
  const [kdsEnabled, setKdsEnabled] = useState(true);
  const { confirm, ConfirmDialog } = useConfirm();
  const isWhatsAppReady = useWhatsAppReady();

  const getLocalDateString = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Consolidated filter state
  const [filters, setFilters] = useState<Filters>({
    search: '',
    table: '',
    type: '',
    status: '',
    date: getLocalDateString(),
  });
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
      setViewMode('grid');
    }
  }, []);

  // Consolidated cancel modal state
  const [cancelModal, setCancelModal] = useState<CancelModal | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | number | null>(null);
  const [convertingOrderId, setConvertingOrderId] = useState<number | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [receiptPreviewOrder, setReceiptPreviewOrder] = useState<Order | null>(null);
  const [manualPayMethod, setManualPayMethod] = useState<'upi' | 'cash' | 'card'>('upi');
  const [manualPayRef, setManualPayRef] = useState('');
  const [markingPaid, setMarkingPaid] = useState(false);
  const [pendingManualPaidOrderId, setPendingManualPaidOrderId] = useState<number | null>(null);
  const [storeReceiptInfo, setStoreReceiptInfo] = useState<{
    name?: string;
    address?: string;
    phone?: string;
    gstin?: string;
  }>({});

  // Void (in-progress item) modal state
  const [voidItemModal, setVoidItemModal] = useState<VoidItemModal | null>(null);
  const [voidingItem, setVoidingItem] = useState(false);

  // Consolidated discount modal state
  const [discountModal, setDiscountModal] = useState<DiscountModal | null>(null);
  const [discountMode, setDiscountMode] = useState<DiscountMode>('percentage');
  const [discountRequiresApproval, setDiscountRequiresApproval] = useState(false);
  const [discountPin, setDiscountPin] = useState('');

  // Print states
  const [generatingBill, setGeneratingBill] = useState<number | null>(null);
  const [printingBillId, setPrintingBillId] = useState<number | null>(null);
  const [sendingWaOrderId, setSendingWaOrderId] = useState<number | null>(null);
  const [confirmPrintBillId, setConfirmPrintBillId] = useState<number | null>(null);
  const [upiMerchantId, setUpiMerchantId] = useState('');
  const [verifyingPaymentOrderId, setVerifyingPaymentOrderId] = useState<string | number | null>(null);

  // Other states
  const [addItemsOrder, setAddItemsOrder] = useState<Order | null>(null);
  const [printHistoryExpanded, setPrintHistoryExpanded] = useState<Record<number, boolean>>({});
  const [printHistory, setPrintHistory] = useState<Record<number, { id: number; print_type: string; user_name: string; printed_at: string }[]>>({});
  const fetchedBillIdsRef = useRef<Set<number>>(new Set());

  // Multi-outlet branch context for cloud/web sessions (org-scoped & validated)
  const {
    branches: availableBranches,
    selectedBranchId: activeBranchId,
    resolved: branchResolved,
    canSelectAll,
    setSelectedBranchId: setGlobalBranchId,
    getEffectiveBranchId,
  } = useBranchStore();

  // Add Item modal states
  const [products, setProducts] = useState<Product[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedItems, setSelectedItems] = useState<{ product_id: string; product_name: string; quantity: number; special_instructions: string }[]>([]);
  const [addingItems, setAddingItems] = useState(false);
  const addItemsAttemptRef = useRef<AppendAttempt | null>(null);
  const appendAttemptStorageRef = useRef<AppendAttemptStorage | null>(null);
  const appendRecoveryStartedUsersRef = useRef<Set<string>>(new Set());
  const activeUserId = user?.id == null ? null : String(user.id);

  const getAppendAttemptStorage = (): AppendAttemptStorage => {
    if (appendAttemptStorageRef.current) return appendAttemptStorageRef.current;
    let browserStorage: AppendAttemptStorage | null = null;
    let sessionStorage: AppendAttemptStorage | null = null;
    try {
      if (typeof window !== 'undefined') browserStorage = window.localStorage;
    } catch {
      browserStorage = null;
    }
    try {
      if (typeof window !== 'undefined') sessionStorage = window.sessionStorage;
    } catch {
      sessionStorage = null;
    }
    appendAttemptStorageRef.current = createSafeAppendAttemptStorage(
      browserStorage,
      sessionStorage,
    );
    return appendAttemptStorageRef.current;
  };

  // Link Customer states
  const [linkCustomerOrderId, setLinkCustomerOrderId] = useState<number | null>(null);
  const [linkCustomerSearch, setLinkCustomerSearch] = useState('');
  const [linkCustomerResults, setLinkCustomerResults] = useState<Customer[]>([]);
  const [linkingCustomer, setLinkingCustomer] = useState(false);
  const [createCustomerOrderId, setCreateCustomerOrderId] = useState<number | null>(null);
  const [createCustomerSearch, setCreateCustomerSearch] = useState('');
  const linkSearchRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const currency = getCurrencySymbol(currentTenant?.currency || 'INR', getCountryByCode(currentTenant?.country ?? 'IN')?.locale);
  const unitAdapter = useCurrencyUnitAdapter();
  const normalizedDiscountValue = discountModal?.type === 'amount'
    ? normalizeFixedDiscountValue(discountModal.value, unitAdapter.maxDecimals)
    : discountModal?.value ?? 0;
  const fmt = useFormatCurrency();
  const isOwnerOrManager = hasRole(currentTenant?.role, ROLE_ACCESS.ownerManager);
  const canMarkPaidManually = hasRole(currentTenant?.role, ROLE_ACCESS.ownerManagerCashier);

  useEffect(() => {
    api.get('/settings')
      .then((res) => {
        const s = res.data?.settings || {};
        setStoreReceiptInfo({
          name: s.business_name || s.store_name || '',
          address: s.business_address || s.address || '',
          phone: s.business_phone || s.phone || '',
          gstin: s.tax_registration_number || s.gstin || '',
        });
      })
      .catch(() => {});
  }, []);

  const handleManualMarkPaid = async (order: Order) => {
    setMarkingPaid(true);
    try {
      let billId = order.bill?.id;
      let billTotal = Number(order.bill?.total ?? order.total ?? (order as unknown as { grand_total?: number }).grand_total ?? 0);
      let paidAmount = Number(order.bill?.paid_amount ?? 0);
      if (!billId) {
        const gen = await api.post('/bills/generate', { order_id: order.id });
        billId = gen.data?.bill?.id;
        billTotal = Number(gen.data?.bill?.total ?? billTotal);
        paidAmount = Number(gen.data?.bill?.paid_amount ?? 0);
      }
      if (!billId) {
        toast.error('Could not generate bill for this order');
        return;
      }
      const due = Number(Math.max(0, billTotal - paidAmount).toFixed(2));
      const amountToPay = due > 0 ? due : billTotal;
      const res = await api.post(`/bills/${billId}/payments`, {
        payments: [{
          method: manualPayMethod,
          amount: amountToPay,
          ...(manualPayRef.trim() ? { reference: manualPayRef.trim(), transaction_ref: manualPayRef.trim() } : {}),
          verification_status: 'manual_unverified',
          manual_confirmation: true,
        }],
      });
      const updatedBill = res.data?.bill as Bill | undefined;
      toast.success('Order marked as paid (manual confirmation)');
      setManualPayRef('');
      if (updatedBill) {
        setReceiptPreviewOrder((prev) =>
          prev && prev.id === order.id ? { ...prev, bill: updatedBill } : prev,
        );
        setOrders((prev) =>
          prev.map((o) => (o.id === order.id ? { ...o, bill: updatedBill } : o)),
        );
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to mark order as paid');
    } finally {
      setMarkingPaid(false);
    }
  };

  useEffect(() => {
    if (pendingManualPaidOrderId === null) return;
    const target = receiptPreviewOrder && receiptPreviewOrder.id === pendingManualPaidOrderId
      ? receiptPreviewOrder
      : orders.find((o) => o.id === pendingManualPaidOrderId);
    setPendingManualPaidOrderId(null);
    if (target) {
      void handleManualMarkPaid(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingManualPaidOrderId]);

  if (discountModal && !isDiscountTypeAllowed(discountMode, discountModal.type)) {
    setDiscountModal({
      ...discountModal,
      type: defaultDiscountTypeForMode(discountMode),
      value: 0,
    });
    setDiscountPin('');
  }

  const fetchPrintHistory = async (billId: number) => {
    // Print history is an Electron-desktop local route only
    if (!isElectronEnvironment()) return;
    try {
      const { data } = await api.get(`/bills/${billId}/print-history`);
      setPrintHistory(prev => ({ ...prev, [billId]: data.prints || [] }));
    } catch {
      // Ignore error
    }
  };

  const fetchOrders = async (branchIdOverride?: string) => {
    const branchToUse = branchIdOverride !== undefined ? branchIdOverride : activeBranchId;
    if (isCloudApiActive() && (!branchResolved || !branchToUse)) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const params: Record<string, any> = { per_page: 50 };
      if (isCloudApiActive()) {
        if (branchToUse && branchToUse !== 'all') {
          params.branch_id = branchToUse;
        }
        params.limit = 50;
      }
      const { data } = await api.get('/orders', { params });
      const orders = data.orders || [];
      setOrders(orders);
      if (isElectronEnvironment()) {
        orders.forEach((order: Order) => {
          if (order.bill?.id && !fetchedBillIdsRef.current.has(order.bill.id)) {
            fetchedBillIdsRef.current.add(order.bill.id);
            fetchPrintHistory(order.bill.id);
          }
        });
      }
    } catch {
      toast.error(tOrders('loadOrdersFailed'));
    } finally {
      setLoading(false);
    }
  };

  const handleBranchChange = (newBranchId: string) => {
    setGlobalBranchId(newBranchId);
    setOrders([]);
    fetchedBillIdsRef.current.clear();
    fetchOrders(newBranchId);
  };

  const realtimeBranchId = getEffectiveBranchId();
  const { connected: cloudWsConnected } = useCloudRealtime({
    enabled: isCloudApiActive() && branchResolved && Boolean(realtimeBranchId),
    branchId: realtimeBranchId || undefined,
    types: ['order.created', 'order.updated', 'kds.updated'],
    onEvent: () => {
      void fetchOrders(activeBranchId);
    },
  });

  // Visibility-aware live cross-device order polling with exponential backoff
  useEffect(() => {
    if (!isElectronEnvironment() && (!branchResolved || !activeBranchId)) return;

    const controller = createPollingController(async () => {
      try {
        const params: Record<string, any> = { per_page: 50 };
        if (!isElectronEnvironment()) {
          if (activeBranchId && activeBranchId !== 'all') {
            params.branch_id = activeBranchId;
          }
          params.limit = 50;
        }
        const { data } = await api.get('/orders', { params });
        const orders = data.orders || [];
        setOrders(orders);
        if (isElectronEnvironment()) {
          orders.forEach((order: Order) => {
            if (order.bill?.id && !fetchedBillIdsRef.current.has(order.bill.id)) {
              fetchedBillIdsRef.current.add(order.bill.id);
              fetchPrintHistory(order.bill.id);
            }
          });
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') return;
      } finally {
        setLoading(false);
      }
    }, cloudWsConnected ? 30000 : 5000);

    controller.start();
    return () => {
      controller.stop();
    };
  }, [activeBranchId, cloudWsConnected]);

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
    api.post(`/orders/${pendingAttempt.orderId}/items`, {
      items: pendingAttempt.items,
      special_instructions: pendingAttempt.specialInstructions,
    }, { headers: { 'Idempotency-Key': pendingAttempt.idempotencyKey } }).then(() => {
      if (!clearAppendAttempt(getAppendAttemptStorage(), pendingAttempt!)) throw new Error('Unable to clear append retry state');
      if (addItemsAttemptRef.current?.idempotencyKey !== pendingAttempt!.idempotencyKey) return;
      addItemsAttemptRef.current = null;
      toast.success(tOrders('itemsAdded', { count: pendingAttempt!.items.length }));
      fetchOrders();
    }).catch(() => {
      toast.error(tOrders('addItemsFailed'));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserId]);

  useEffect(() => {
    api.get('/settings/kds_enabled')
      .then((res) => setKdsEnabled(res.data?.setting?.value !== 'false'))
      .catch(() => setKdsEnabled(true));
  }, []);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const initPage = async () => {
      let isTablesRequired = true;
      try {
        const { data } = await api.get('/settings/business');
        isTablesRequired = typeof data.tables_required === 'boolean' ? data.tables_required : true;
        setTablesRequired(isTablesRequired);
      } catch {
        // Ignore and fallback to default (true)
      }

      fetchOrders();

      if (isTablesRequired) {
        heldOrdersStore.fetchHeldOrders();
        api.get('/tables')
          .then((res) => setTables(res.data.tables || []))
          .catch(() => {});
      }

      api.get('/settings/discount')
        .then((res) => {
          setDiscountMode(normalizeDiscountMode(res.data.discount_mode));
          setDiscountRequiresApproval(!!res.data.discount_requires_approval);
        })
        .catch(() => {});
    };

    initPage();

    // 10-second backup polling interval for desktop local server (Cloud uses createPollingController + WebSocket)
    const interval = isElectronEnvironment() ? setInterval(fetchOrders, 10000) : null;

    // Live WebSocket connection to trigger immediate updates (desktop local server only)
    let ws: globalThis.WebSocket | null = null;
    let reconnectTimeout: NodeJS.Timeout | null = null;

    const connectWS = () => {
      if (!isElectronEnvironment()) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/kds`;
      
      try {
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          const token = localStorage.getItem('token');
          if (token) {
            ws?.send(JSON.stringify({ type: 'auth', token }));
          }
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'order_updated' || data.type === 'orders' || data.type === 'initial_data') {
              fetchOrders();
            }
          } catch {
            // Ignore parse errors
          }
        };

        ws.onclose = () => {
          reconnectTimeout = setTimeout(connectWS, 3000);
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        // WS not supported
      }
    };

    connectWS();

    return () => {
      if (interval) clearInterval(interval);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
     
    api.get('/settings/upi_merchant_id')
      .then((res) => {
        const val = String(res.data?.setting?.value || '').trim();
        if (val) setUpiMerchantId(val);
      })
      .catch(() => {});

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setTablesRequired]);

  const isOrderPaid = (order: Order) => {
    const raw = order.bill?.payment_status ?? (order as unknown as { payment_status?: string }).payment_status;
    return raw === 'paid';
  };

  const paymentStatusOf = (order: Order): 'paid' | 'partial' | 'unpaid' | null => {
    if (order.status === 'cancelled') return null;
    const raw = order.bill?.payment_status ?? (order as unknown as { payment_status?: string }).payment_status;
    if (raw === 'paid') return 'paid';
    if (raw === 'partial' || raw === 'partially_paid') return 'partial';
    return 'unpaid';
  };

  const handleVerifyUpiPayment = async (order: Order, total: number) => {
    setVerifyingPaymentOrderId(order.id);
    try {
      await api.post('/payments/verify', {
        order_id: order.id,
        merchant_id: upiMerchantId || undefined,
        amount: total,
      });
      if (isElectronEnvironment()) {
        let billId = order.bill?.id;
        if (!billId) {
          const { data } = await api.post('/bills/generate', { order_id: order.id });
          billId = data?.bill?.id;
        }
        if (billId) {
          await api.post(`/bills/${billId}/payments`, {
            payments: [{ method: 'upi', amount: total }],
          });
        }
      }
      toast.success(upiMerchantId ? `UPI payment verified (${upiMerchantId})` : 'UPI payment verified');
      await fetchOrders();
    } catch {
      toast.error('Failed to verify UPI payment');
    } finally {
      setVerifyingPaymentOrderId(null);
    }
  };

  const getTimeSince = (dateStr?: string | null) => {
    if (!dateStr) return '—';
    const parsed = parseDbTimestamp(dateStr).getTime();
    if (!Number.isFinite(parsed)) return '—';
    const minutes = Math.max(0, Math.floor((now - parsed) / 60000));
    if (minutes < 1) return tCommon('justNow');
    if (minutes < 60) return tCommon('timeMinutesAgo', { m: minutes });
    return tCommon('timeHoursMinutesAgo', { h: Math.floor(minutes / 60), m: minutes % 60 });
  };

  const handleCreateNewOrderForCustomer = async (order: Order) => {
    if (!order.customer) return;

    // Check for active POS cart items to avoid accidental loss of progress
    if (cartStore.items.length > 0) {
      const proceed = await confirm(
        tOrders('cartClearConfirm')
      );
      if (!proceed) return;
    }

    cartStore.clearCart();
    cartStore.setCustomer(order.customer);

    const posOrderType = (order.type === 'dine_in' || order.type === 'takeaway' || order.type === 'delivery')
      ? order.type
      : 'takeaway';
    cartStore.setOrderType(posOrderType);

    if (posOrderType === 'dine_in' && order.table_id) {
      cartStore.setTableId(order.table_id);
    }

    if (posOrderType === 'delivery' && order.customer.address) {
      cartStore.setDeliveryAddress(order.customer.address);
    }

    router.push('/pos');
    toast.success(tOrders('newOrderStarted', { name: order.customer.name }));
  };

  const searchCustomersForLink = (query: string) => {
    clearTimeout(linkSearchRef.current);
    if (query.length < 2) {
      setLinkCustomerResults([]);
      return;
    }
    linkSearchRef.current = setTimeout(async () => {
      try {
        const { data } = await api.get(`/customers-search?q=${encodeURIComponent(query)}`);
        setLinkCustomerResults(Array.isArray(data) ? data : (data.customers || []));
      } catch {
        setLinkCustomerResults([]);
      }
    }, 300);
  };

  const handleLinkCustomer = async (orderId: number, customerId: string) => {
    setLinkingCustomer(true);
    try {
      await api.patch(`/orders/${orderId}/customer`, { customer_id: customerId });
      toast.success(tOrders('customerLinked'));
      setLinkCustomerOrderId(null);
      setLinkCustomerSearch('');
      setLinkCustomerResults([]);
      fetchOrders();
    } catch {
      toast.error(tOrders('linkCustomerFailed'));
    } finally {
      setLinkingCustomer(false);
    }
  };

  // Completed prepaid orders remain active while unserved kitchen items exist (when KDS enabled).
  const isOrderActive = (order: Order) => {
    if (order.status === 'cancelled') return false;
    if (order.status === 'completed') {
      return kdsEnabled && (order.items || []).some((item) => !['served', 'cancelled'].includes(item.status));
    }
    return true;
  };

  const filteredOrders = orders.filter((order) => {
    // Tab filter
    if (tabFilter === 'active' && !isOrderActive(order)) return false;
    // Filter unpaid orders using resolved payment status since bills are generated at checkout.
    if (tabFilter === 'unpaid' && !['unpaid', 'partial'].includes(paymentStatusOf(order) || '')) return false;

    // Search by order number
    if (filters.search && !order.order_number.toLowerCase().includes(filters.search.toLowerCase())) {
      return false;
    }
    // Filter by table
    if (filters.table && String(order.table_id) !== filters.table) {
      return false;
    }
    // Filter by type
    const resolvedOrderType = order.type || (order as unknown as { order_type?: string }).order_type;
    if (filters.type && resolvedOrderType !== filters.type) {
      return false;
    }
    // Filter by status
    if (filters.status === 'active' && !isOrderActive(order)) {
      return false;
    }
    if (filters.status === 'completed' && order.status !== 'completed') {
      return false;
    }
    // Filter by date (compare in local calendar date so UTC timestamps match today's date)
    if (filters.date) {
      const rawDate = order.created_at || (order as unknown as { ordered_at?: string }).ordered_at || '';
      const ts = rawDate ? parseDbTimestamp(rawDate) : null;
      const d = ts && Number.isFinite(ts.getTime())
        ? `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, '0')}-${String(ts.getDate()).padStart(2, '0')}`
        : rawDate.slice(0, 10);
      if (d !== filters.date) return false;
    }
    return true;
  });

  // Daily stats for selected date (or all orders if date filter cleared)
  const dateFilteredAll = orders.filter((o) => {
    if (!filters.date) return true;
    const rawDate = o.created_at || (o as unknown as { ordered_at?: string }).ordered_at || '';
    const ts = rawDate ? parseDbTimestamp(rawDate) : null;
    const d = ts && Number.isFinite(ts.getTime())
      ? `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, '0')}-${String(ts.getDate()).padStart(2, '0')}`
      : rawDate.slice(0, 10);
    return d === filters.date;
  });

  const dailyStats = {
    totalCount: dateFilteredAll.length,
    totalRevenue: dateFilteredAll.reduce((acc, o) => {
      if (o.status === 'cancelled') return acc;
      const rawTotal = o.bill
        ? o.bill.total
        : (o.total ?? (o as unknown as { grand_total?: number }).grand_total ?? o.subtotal ?? 0);
      return acc + (Number.isFinite(Number(rawTotal)) ? Number(rawTotal) : 0);
    }, 0),
    completedCount: dateFilteredAll.filter((o) => o.status === 'completed').length,
    activeCount: dateFilteredAll.filter((o) => isOrderActive(o)).length,
    unpaidCount: dateFilteredAll.filter((o) => ['unpaid', 'partial'].includes(paymentStatusOf(o) || '')).length,
  };

  const handleCheckout = async (orderId: number) => {
    setGeneratingBill(orderId);
    try {
      const { data } = await api.post('/bills/generate', { order_id: orderId });
      setPaymentBill(data.bill);
    } catch {
      toast.error(tOrders('generateBillFailed'));
    } finally {
      setGeneratingBill(null);
    }
  };

  const handlePaymentComplete = async () => {
    const bill = paymentBill; // capture before clearing state
    setPaymentBill(null);
    fetchOrders();

    if (bill && autoPrintBill) {
      try {
        const fallbackOrder = orders.find((o) => o.bill?.id === bill.id);
        const { data } = await api.get(`/bills/${bill.id}`);
        const latestBill = preferChildScopedBill(data.bill as Bill, fallbackOrder);
        const printWarnings = await printBill(
          latestBill,
          {
            business_name: currentTenant?.business_name || tCommon('businessNameFallback'),
            currency: currentTenant?.currency || 'INR',
            country: currentTenant?.country || 'IN',
            timezone: currentTenant?.timezone || 'UTC',
            currency_display: currentTenant?.currency_display,
            number_digits: currentTenant?.number_digits,
            calendar: currentTenant?.calendar,
          },
          { isReprint: false }
        );
        showPrintWarningsToast(printWarnings);
        try {
          await api.post(`/bills/${bill.id}/print`, { print_type: 'receipt' });
        } catch { /* best-effort history tracking */ }
      } catch (err) {
        const msg = extractPrinterErrorMessage(err);
        toast.error(formatReceiptErrorToast(msg, tOrders('receiptPrintFailedHint')));
      }
    }
  };

  const handlePrint = async (billId: number) => {
    const order = orders.find((o) => o.bill?.id === billId);
    if (!order?.bill) {
      toast.error(tOrders('billNotFound'));
      return;
    }
    const isReprint = (printHistory[billId]?.length ?? 0) > 0;
    setPrintingBillId(billId);
    try {
      const { data } = await api.get(`/bills/${billId}`);
      const latestBill = preferChildScopedBill(data.bill as Bill, order);
      // Actually attempt the print first — only log/report success if the printer accepted the job,
      // otherwise a disconnected printer would silently report "success" (it was only logging before).
      const printWarnings = await printBill(
        latestBill,
        {
          business_name: currentTenant?.business_name || tCommon('businessNameFallback'),
          currency: currentTenant?.currency || 'INR',
          country: currentTenant?.country || 'IN',
          timezone: currentTenant?.timezone || 'UTC',
          currency_display: currentTenant?.currency_display,
          number_digits: currentTenant?.number_digits,
          calendar: currentTenant?.calendar,
        },
        { isReprint }
      );
      toast.success(isReprint ? tOrders('printReceiptReprint') : tOrders('printReceipt'));
      showPrintWarningsToast(printWarnings);
      try {
        await api.post(`/bills/${billId}/print`, { print_type: isReprint ? 'reprint' : 'receipt' });
        fetchPrintHistory(billId);
      } catch { /* best-effort history tracking */ }
    } catch (err) {
      const detail = extractPrinterErrorMessage(err);
      toast.error(formatReceiptErrorToast(detail, tOrders('printReceiptFailed')));
    } finally {
      setPrintingBillId(null);
      setConfirmPrintBillId(null);
    }
  };

  const handleDownloadPrintPreview = async (billId: number) => {
    setPreviewingBillId(billId);
    try {
      const isReprint = (printHistory[billId]?.length ?? 0) > 0;
      const { data } = await api.post<{
        columns: number;
        printer: { name: string };
        text: string;
      }>('/printers/print-bill', {
        billId,
        useUnicode: printerUseUnicode,
        arabicShaping: printerArabicShaping,
        isReprint,
        preview: true,
      });
      const contents = `Printer: ${data.printer.name}\nColumns: ${data.columns}\n\n${data.text}\n`;
      const url = URL.createObjectURL(new Blob([contents], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `receipt-${billId}-${data.columns}cols.txt`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(tOrders('printPreviewDownloaded'));
    } catch {
      toast.error(tOrders('printPreviewFailed'));
    } finally {
      setPreviewingBillId(null);
    }
  };

  const deleteItem = async (orderId: number, itemId: number) => {
    if (!isOwnerOrManager) {
      toast.error(tOrders('onlyOwnersRemove'));
      return;
    }
    if (!await confirm(tOrders('removeItemConfirm'), { destructive: true, confirmLabel: tCommon('remove') })) return;
    try {
      await api.patch(`/orders/${orderId}/items/${itemId}/cancel`, { reason: tOrders('removedByManager') });
      toast.success(tOrders('itemRemoved'));
      fetchOrders();
    } catch {
      toast.error(tOrders('removeItemFailed'));
    }
  };

  const handleVoidItem = async () => {
    if (!voidItemModal) return;
    setVoidingItem(true);
    try {
      await api.patch(`/orders/${voidItemModal.orderId}/items/${voidItemModal.itemId}/cancel`, {
        reason: tOrders('removedByManager'),
        override_pin: voidItemModal.overridePin || undefined,
      });
      toast.success(tOrders('itemVoided'));
      setVoidItemModal(null);
      fetchOrders();
    } catch {
      toast.error(tOrders('voidItemFailed'));
    } finally {
      setVoidingItem(false);
    }
  };

  const restoreItem = async (orderId: number, itemId: number) => {
    if (!isOwnerOrManager) return;
    try {
      await api.patch(`/orders/${orderId}/items/${itemId}/restore`);
      toast.success(tOrders('itemRestored'));
      fetchOrders();
    } catch {
      toast.error(tOrders('restoreItemFailed'));
    }
  };

  const handleWhatsAppShare = (order: Order) => {
    if (!order.bill) {
      toast.error(tOrders('billNotFound'));
      return;
    }
    if (!order.customer?.phone) {
      toast.error(tOrders('customerPhoneMissing'));
      return;
    }

    try {
      shareBillViaWhatsApp(
        order.bill,
        { phone: order.customer.phone, country_code: order.customer.country_code },
        {
          business_name: currentTenant?.business_name || tCommon('businessNameFallback'),
          currency,
          country: currentTenant?.country || 'IN',
        },
        { pointsEarned: order.bill.points_earned ?? 0 },
        locale,
      );
    } catch {
      toast.error(tOrders('whatsappFailed'));
    }
  };

  const handleSendViaFlo = async (order: Order) => {
    if (!order.bill) {
      toast.error(tOrders('billNotFound'));
      return;
    }
    if (!order.customer?.phone) {
      toast.error(tWhatsappSend('customerPhoneRequired'));
      return;
    }
    setSendingWaOrderId(order.id);
    try {
      await sendBillViaOTU(
        order.bill,
        order.customer.phone,
        {
          business_name: currentTenant?.business_name || tCommon('businessNameFallback'),
          currency: currentTenant?.currency || 'INR',
          country: currentTenant?.country || 'IN',
        },
        whatsappSendT,
        { pointsEarned: order.bill.points_earned ?? 0 },
        locale,
      );
    } finally {
      setSendingWaOrderId(null);
    }
  };

  const handleApplyDiscount = async () => {
    if (!discountModal) return;

    if (discountModal.type === 'amount' && discountModal.value > 0 && normalizedDiscountValue <= 0) {
      toast.error(tOrders('discountFailed'));
      return;
    }

    // Check if PIN is required
    if (discountRequiresApproval && normalizedDiscountValue > 0 && !discountPin) {
      toast.error(tOrders('managerPinRequired'));
      return;
    }
    if (normalizedDiscountValue > 0 && !isDiscountTypeAllowed(discountMode, discountModal.type)) {
      toast.error(tOrders('discountFailed'));
      return;
    }

    try {
      await api.patch(`/orders/${discountModal.order.id}/discount`, {
        discount_type: discountModal.type,
        discount_value: normalizedDiscountValue,
        discount_reason: discountModal.reason || undefined,
        override_pin: discountRequiresApproval && normalizedDiscountValue > 0 ? discountPin : undefined,
      });
      toast.success(tOrders('discountApplied'));
      fetchOrders();
    } catch {
      toast.error(tOrders('discountFailed'));
    } finally {
      setDiscountModal(null);
      setDiscountPin('');
    }
  };

  const showCheckout = (order: Order) => {
    return !isOrderPaid(order) && !['completed', 'cancelled'].includes(order.status);
  };

  const handleConvertToTakeaway = async (order: Order) => {
    const tableNote = order.table ? tOrders('freeTableSuffix', { name: order.table.name }) : '';
    if (!await confirm(tOrders('convertToTakeawayConfirm', { number: order.order_number, tableNote }))) return;
    setConvertingOrderId(order.id);
    try {
      await api.patch(`/orders/${order.id}/convert-to-takeaway`);
      toast.success(tOrders('orderConvertedTakeaway'));
      fetchOrders();
    } catch {
      toast.error(tOrders('convertOrderFailed'));
    } finally {
      setConvertingOrderId(null);
    }
  };

  const openAddItemsModal = (order: Order | null) => {
    setSelectedItems([]);
    setProductSearch('');
    setAddItemsOrder(order);
  };

  useEffect(() => {
    if (!addItemsOrder) return;
    api.get('/products', { params: { per_page: 200 } })
      .then(({ data }) => setProducts(data.products || []))
      .catch(() => toast.error(tOrders('menuLoadFailed')));
  }, [addItemsOrder, tOrders]);

  const handleAddItemToSelection = (product: Product) => {
    setSelectedItems(prev => {
      const existing = prev.find(i => i.product_id === product.id);
      if (existing) {
        return prev.map(i => i.product_id === product.id ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { product_id: product.id, product_name: product.name, quantity: 1, special_instructions: '' }];
    });
  };

  const handleRemoveFromSelection = (productId: string) => {
    setSelectedItems(prev => prev.filter(i => i.product_id !== productId));
  };

  const handleUpdateSelectionQty = (productId: string, quantity: number) => {
    if (quantity < 1) return;
    setSelectedItems(prev => prev.map(i => i.product_id === productId ? { ...i, quantity } : i));
  };

  const handleUpdateSelectionNotes = (productId: string, notes: string) => {
    setSelectedItems(prev => prev.map(i => i.product_id === productId ? { ...i, special_instructions: notes } : i));
  };

  const handleSubmitAddItems = async () => {
    if (!addItemsOrder || selectedItems.length === 0) return;
    setAddingItems(true);
    try {
      const items = selectedItems.map(i => ({
        product_id: i.product_id,
        quantity: i.quantity,
        special_instructions: i.special_instructions || undefined,
      }));
      const fingerprint = buildAppendItemsFingerprint(addItemsOrder.id, items);
      const storage = getAppendAttemptStorage();
      const attempt = getOrCreateAppendAttempt(storage, {
        userId: activeUserId || '',
        orderId: addItemsOrder.id,
        fingerprint,
        createKey: () => typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID()
          : `items-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        items,
        orderNumber: addItemsOrder.order_number,
      });
      addItemsAttemptRef.current = attempt;
      await api.post(`/orders/${addItemsOrder.id}/items`, {
        items,
      }, { headers: { 'Idempotency-Key': attempt.idempotencyKey } });
      if (!clearAppendAttempt(storage, attempt)) throw new Error('Unable to clear append retry state');
      addItemsAttemptRef.current = null;
      toast.success(tOrders('itemsAdded', { count: selectedItems.length }));
      openAddItemsModal(null);
      fetchOrders();
    } catch {
      toast.error(tOrders('addItemsFailed'));
    } finally {
      setAddingItems(false);
    }
  };

  const canCancelOrder = (order: Order) => {
    const role = String(user?.role || '').toLowerCase();
    const allowedRole = ['owner', 'super_admin', 'manager', 'branch_manager', 'cashier'].includes(role);
    return allowedRole && !isOrderPaid(order) && order.status !== 'cancelled' && order.status !== 'completed';
  };

  const openCancelModal = (order: Order) => {
    setCancelModal({
      order,
      reason: '',
      freeTable: Boolean(order.table_id || order.table),
      overridePin: '',
    });
  };

  const handleCancelOrder = async () => {
    if (!cancelModal) return;

    setCancellingOrderId(cancelModal.order.id);
    try {
      await api.patch(`/orders/${cancelModal.order.id}/status`, {
        status: 'cancelled',
        reason: cancelModal.reason || undefined,
        cancellation_reason: cancelModal.reason || undefined,
        free_table: cancelModal.freeTable,
        override_pin: cancelModal.overridePin || undefined,
      });
      toast.success(tOrders('orderCancelled'));
      setSelectedOrder(null);
      fetchOrders(activeBranchId);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || tOrders('cancelOrderFailed'));
    } finally {
      setCancellingOrderId(null);
      setCancelModal(null);
    }
  };

  // Helper to update cancel modal state
  const updateCancelModal = (updates: Partial<Omit<CancelModal, 'order'>>) => {
    if (cancelModal) {
      setCancelModal({ ...cancelModal, ...updates });
    }
  };

  // Helper to update discount modal state
  const updateDiscountModal = (updates: Partial<Omit<DiscountModal, 'order'>>) => {
    if (discountModal) {
      setDiscountModal({ ...discountModal, ...updates });
    }
  };

  return (
    <div className="flex flex-col md:h-[calc(100vh-4rem)] pb-4 md:pb-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <h1 className="text-2xl font-bold text-foreground">{tNav('orders')}</h1>
          <Button type="button" size="sm" variant="outline" onClick={() => setShowDeliveryDispatch(true)}>
            <Bike size={14} className="me-1.5" /> Delivery Dispatch
          </Button>
          <DeliveryDispatchModal open={showDeliveryDispatch} onClose={() => setShowDeliveryDispatch(false)} />
          {/* View mode toggle */}
          <div className="flex items-center bg-card border border-border rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('table')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                viewMode === 'table'
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Tabular View"
            >
              <TableIcon size={14} />
              <span>Table</span>
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all ${
                viewMode === 'grid'
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Card Grid View"
            >
              <LayoutGrid size={14} />
              <span>Cards</span>
            </button>
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          {(['all', 'active', 'unpaid', 'held'] as FilterType[]).map((f) => (
            <button
              key={f}
              onClick={() => setTabFilter(f)}
              className={`px-4 py-1.5 rounded-xl text-sm font-semibold transition-all ${
                tabFilter === f
                  ? 'bg-brand text-white shadow-xs'
                  : 'bg-card text-muted-foreground border border-border hover:border-brand/40 hover:text-foreground'
              }`}
            >
              {tOrders(tabLabelKey[f])}
            </button>
          ))}
        </div>
      </div>

      {/* Daily Performance Stats Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 mb-4">
        <div className="bg-card border border-border rounded-xl p-3 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground">Orders Placed</div>
          <div className="text-xl font-black text-foreground mt-0.5">{dailyStats.totalCount}</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">{filters.date ? `Date: ${filters.date}` : 'All Dates'}</div>
        </div>

        <div className="bg-card border border-border rounded-xl p-3 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground">Day Revenue</div>
          <div className="text-xl font-black text-foreground mt-0.5">{fmt(dailyStats.totalRevenue)}</div>
          <div className="text-[10px] text-emerald-600 font-semibold mt-0.5">Gross Invoiced</div>
        </div>

        <div className="bg-card border border-border rounded-xl p-3 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground">Completed</div>
          <div className="text-xl font-black text-emerald-600 mt-0.5">{dailyStats.completedCount}</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Settled & Served</div>
        </div>

        <div className="bg-card border border-border rounded-xl p-3 shadow-xs">
          <div className="text-[11px] font-medium text-muted-foreground">In Kitchen / Active</div>
          <div className="text-xl font-black text-blue-600 mt-0.5">{dailyStats.activeCount}</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Prep or Dining</div>
        </div>

        <div className="bg-card border border-border rounded-xl p-3 shadow-xs col-span-2 sm:col-span-1">
          <div className="text-[11px] font-medium text-muted-foreground">Unpaid Bills</div>
          <div className="text-xl font-black text-amber-600 mt-0.5">{dailyStats.unpaidCount}</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">Awaiting Checkout</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        {/* Branch filter (Cloud / Multi-outlet web context) */}
        {!isElectronEnvironment() && availableBranches.length > 0 && (
          <AppSelect
            value={activeBranchId}
            onValueChange={handleBranchChange}
            aria-label="Active Store Branch"
            className="border-brand/50 bg-brand/5 text-brand font-semibold"
            options={[
              ...(canSelectAll ? [{ value: 'all', label: `All Outlets (${availableBranches.length})` }] : []),
              ...availableBranches.map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
        )}

        {/* Search by order number */}
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px]">
          <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder={tOrders('search')}
            value={filters.search}
            onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
            className="w-full min-h-10 ps-9 pe-3 py-2 border border-border bg-card rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>

        {/* Table filter */}
        <AppSelect
          value={filters.table}
          onValueChange={(value) => setFilters(prev => ({ ...prev, table: value }))}
          aria-label={tOrders('allTables')}
          className="w-full sm:w-auto min-h-10"
          options={[
            { value: '', label: tOrders('allTables') },
            ...tables.map((table: Table) => ({
              value: String(table.id),
              label: table.name || (table as unknown as { table_number?: string }).table_number || `Table ${table.id}`,
            })),
          ]}
        />

        {/* Type filter */}
        <AppSelect
          value={filters.type}
          onValueChange={(value) => setFilters(prev => ({ ...prev, type: value }))}
          aria-label={tOrders('allTypes')}
          options={[
            { value: '', label: tOrders('allTypes') },
            { value: 'dine_in', label: tOrders('dineIn') },
            { value: 'takeaway', label: tOrders('takeaway') },
            { value: 'delivery', label: tOrders('delivery') },
            { value: 'online', label: tOrders('online') },
          ]}
        />

        {/* Status filter */}
        <AppSelect
          value={filters.status}
          onValueChange={(value) => setFilters(prev => ({ ...prev, status: value }))}
          aria-label={tOrders('allStatuses')}
          options={[
            { value: '', label: tOrders('allStatuses') },
            { value: 'active', label: tOrders('active') },
            { value: 'completed', label: tOrders('completed') },
            { value: 'cancelled', label: tOrders('cancelled') },
          ]}
        />

        {/* Date filter with Quick select */}
        <div className="flex items-center gap-1.5">
          <DatePicker
            value={filters.date}
            onChange={(value) => setFilters(prev => ({ ...prev, date: value }))}
            clearable
            placeholder="All Dates"
            aria-label="Filter by date"
          />
          {filters.date ? (
            <button
              type="button"
              onClick={() => setFilters(prev => ({ ...prev, date: '' }))}
              className="text-xs text-muted-foreground hover:text-foreground underline px-1"
            >
              All Dates
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFilters(prev => ({ ...prev, date: getLocalDateString() }))}
              className="text-xs text-brand hover:underline px-1 font-semibold"
            >
              Today
            </button>
          )}
        </div>
      </div>

      {/* Orders List */}
      {tabFilter === 'held' ? (
        loading ? (
          <div className="flex items-center justify-center flex-1">
            <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
          </div>
        ) : Object.keys(heldOrdersStore.orders).length === 0 ? (
          <div className="flex items-center justify-center flex-1 text-gray-400">
            <p>{tOrders('heldEmpty')}</p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 content-start items-start auto-rows-max">
            {Object.values(heldOrdersStore.orders).map((heldOrder) => (
              <div key={heldOrder.tableId} className="bg-card rounded-xl border border-blue-200 overflow-hidden flex flex-col shadow-sm hover:shadow-md transition-shadow">
                 <div className="p-4 border-b border-border bg-blue-50/50 flex justify-between items-center">
                   <div>
                     <p className="font-bold text-foreground">{tables.find(t => t.id === heldOrder.tableId)?.name || tCommon('tableFallback')}</p>
                     <p className="text-xs text-muted-foreground">{formatTime(heldOrder.heldAt)}</p>
                   </div>
                   <span className="bg-blue-100 text-blue-700 text-xs px-2 py-1 rounded-full font-bold tracking-wide">{tOrders('held')}</span>
                 </div>
                 <div className="p-4 flex-1">
                   {heldOrder.items.map((item, idx) => (
                     <div key={idx} className="flex justify-between text-sm py-1 text-foreground">
                       <span>{item.quantity}x {item.product.name}</span>
                     </div>
                   ))}
                   {heldOrder.orderNotes && (
                     <div className="mt-3 text-sm italic text-muted-foreground bg-muted p-2 rounded-lg">
                       &quot;{heldOrder.orderNotes}&quot;
                     </div>
                   )}
                 </div>
                 <div className="p-4 bg-muted border-t border-border flex gap-2">
                    <Button onClick={async () => {
                      try {
                        const held = await heldOrdersStore.restoreOrder(heldOrder.tableId);
                        if (held) {
                          cartStore.loadItems(held.items, heldOrder.tableId, held.customerId, held.guestCount, held.orderNotes, held.id);
                          cartStore.setOrderType('dine_in');
                          router.push('/pos');
                        } else {
                          await heldOrdersStore.fetchHeldOrders();
                          toast.error(tOrders('resumeFailed'));
                        }
                      } catch {
                        toast.error(tOrders('resumeFailed'));
                      }
                    }} variant="default" className="flex-1 bg-brand hover:bg-brand/90 text-white">{tOrders('resumeInPos')}</Button>
                    <Button onClick={async () => {
                      if (await confirm(tOrders('deleteHeldConfirm'), { destructive: true })) {
                        try {
                          const deleted = await heldOrdersStore.removeHeldOrder(heldOrder.tableId, heldOrder.id);
                          if (deleted) {
                            toast.success(tOrders('heldOrderRemoved'));
                          } else {
                            await heldOrdersStore.fetchHeldOrders();
                            toast.error(tOrders('removeHeldOrderFailed'));
                          }
                        } catch {
                          toast.error(tOrders('removeHeldOrderFailed'));
                        }
                      }
                    }} variant="outline" className="flex-1 text-red-600 hover:text-red-700 hover:bg-red-50">{tOrders('delete')}</Button>
                 </div>
              </div>
            ))}
          </div>
        )
      ) : loading ? (
        <div className="flex items-center justify-center flex-1">
          <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="flex items-center justify-center flex-1 text-gray-400">
          <p>{tOrders('empty')}</p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="md:flex-1 md:overflow-y-auto border border-border rounded-xl bg-card shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm border-collapse">
              <thead>
                <tr className="border-b border-border bg-muted/60 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  <th className="py-3.5 px-4">Order & Time</th>
                  <th className="py-3.5 px-4">Type & Table</th>
                  <th className="py-3.5 px-4">Customer</th>
                  <th className="py-3.5 px-4">Items</th>
                  <th className="py-3.5 px-4">Amount</th>
                  <th className="py-3.5 px-4">Payment</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredOrders.map((order) => {
                  const paid = isOrderPaid(order);
                  const payStatus = paymentStatusOf(order);
                  const payBadge = payStatus ? paymentStatusBadge[payStatus] : null;
                  const bill = order.bill;
                  const rawTotal = bill ? bill.total : (order.total ?? (order as unknown as { grand_total?: number }).grand_total ?? order.subtotal);
                  const rawSubtotal = bill ? bill.subtotal : order.subtotal;
                  const total = Number.isFinite(Number(rawTotal)) ? Number(rawTotal) : 0;
                  const subtotal = Number.isFinite(Number(rawSubtotal)) ? Number(rawSubtotal) : total;
                  const activeItems = (order.items || []).filter((i: OrderItem) => i.status !== 'cancelled');
                  const statusBadge = orderStatusBadge[order.status];

                  return (
                    <tr
                      key={order.id}
                      onClick={() => setSelectedOrder(order)}
                      className="hover:bg-muted/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-foreground flex items-center gap-1.5">
                          #{order.order_number}
                          {order.online_platform && (
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold uppercase ${
                              order.online_platform === 'zomato' ? 'bg-red-500 text-white' : 'bg-orange-500 text-white'
                            }`}>
                              {order.online_platform}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Clock size={11} />
                          {getTimeSince(order.created_at || (order as unknown as { ordered_at?: string }).ordered_at)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground text-xs">
                          {(() => {
                            const orderType = order.type || (order as unknown as { order_type?: string }).order_type || 'dine_in';
                            const key = ORDER_TYPE_KEYS[orderType as keyof typeof ORDER_TYPE_KEYS];
                            return key ? tOrders(key) : orderType;
                          })()}
                        </div>
                        {order.table && (
                          <div className="text-xs text-brand font-semibold mt-0.5">
                            {order.table.name}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {order.customer ? (
                          <div>
                            <div className="font-medium text-xs text-foreground">{order.customer.name}</div>
                            {order.customer.phone && (
                              <div className="text-[11px] text-muted-foreground font-mono">{order.customer.phone}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">Walk-in</span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-[240px]">
                        <div className="text-xs text-foreground truncate" title={activeItems.map((item) => `${item.quantity}x ${item.product_name || 'Item'}`).join(', ')}>
                          {activeItems.map((item) => `${item.quantity}x ${item.product_name || 'Item'}`).join(', ') || 'No items'}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {activeItems.length} items
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-black text-sm text-foreground font-mono">
                          {fmt(total)}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          Subtotal: {fmt(subtotal)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {payBadge ? (
                          <div className="flex flex-col items-start gap-1">
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${payBadge.bg} ${payBadge.text} ${payBadge.border}`}>
                              {tOrders(payBadge.labelKey)}
                            </span>
                            {order.bill?.payment_details && order.bill.payment_details.length > 0 && (
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {order.bill.payment_details.map((p) => String(p.method || '').toUpperCase()).join(' + ')}
                              </span>
                            )}
                            {upiMerchantId && (
                              <span className="text-[10px] text-muted-foreground font-mono">
                                MID: {upiMerchantId}
                              </span>
                            )}
                            {payStatus !== 'paid' && order.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => void handleVerifyUpiPayment(order, total)}
                                disabled={verifyingPaymentOrderId === order.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <CheckCircle2 size={10} />
                                {verifyingPaymentOrderId === order.id ? 'Verifying...' : 'Verify UPI'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {statusBadge ? (
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadge.bg} ${statusBadge.text} ${statusBadge.border}`}>
                            {tOrders(statusBadge.labelKey)}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">{order.status}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-end" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="p-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                            title="Order details"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReceiptPreviewOrder(order)}
                            className="p-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                            title="Receipt preview"
                          >
                            <FileText size={14} />
                          </button>
                          {canCancelOrder(order) && (
                            <button
                              type="button"
                              onClick={() => openCancelModal(order)}
                              className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
                              title={tOrders('cancel')}
                            >
                              <Ban size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 content-start items-start auto-rows-max">
          {filteredOrders.map((order) => {
            const activeItems = (order.items || []).filter((i: OrderItem) => i.status !== 'cancelled');
            const cancelledItems = (order.items || []).filter((i: OrderItem) => i.status === 'cancelled');
            const paid = isOrderPaid(order);
            const payStatus = paymentStatusOf(order);
            const payBadge = payStatus ? paymentStatusBadge[payStatus] : null;
            const bill = order.bill;
            const discount = bill ? Number(bill.discount_amount) : Number(order.discount_amount);
            const tax = bill ? Number(bill.tax_amount) : Number(order.tax_amount);
            const rawSubtotal = bill ? bill.subtotal : order.subtotal;
            const rawTotal = bill ? bill.total : (order.total ?? (order as unknown as { grand_total?: number }).grand_total ?? order.subtotal);
            const total = Number.isFinite(Number(rawTotal)) ? Number(rawTotal) : 0;
            const subtotal = Number.isFinite(Number(rawSubtotal)) ? Number(rawSubtotal) : total;

            return (
              <div
                key={order.id}
                className={`bg-card rounded-xl border-2 overflow-hidden flex flex-col shadow-sm transition-shadow hover:shadow-md ${
                  order.status === 'cancelled'
                    ? 'border-red-200 opacity-70'
                    : paid
                    ? 'border-emerald-200'
                    : payStatus === 'partial'
                    ? 'border-amber-200'
                    : 'border-border'
                }`}
              >
                {/* Top bar */}
                <div className={`flex items-center justify-between gap-2 px-4 py-3 border-b border-border ${
                  order.status === 'cancelled' ? 'bg-red-50 dark:bg-red-900/10'
                  : paid ? 'bg-emerald-50 dark:bg-emerald-900/10'
                  : 'bg-muted'
                }`}>
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="font-black text-lg text-foreground">#<Ltr>{order.order_number}</Ltr></span>
                    {(() => { const badge = orderStatusBadge[order.status]; return badge ? (
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badge.bg} ${badge.text} ${badge.border}`}>{tOrders(badge.labelKey)}</span>
                    ) : null; })()}
                    <span className="text-sm text-muted-foreground font-medium">
                      {(() => {
                        const orderType = order.type || (order as unknown as { order_type?: string }).order_type || 'dine_in';
                        const key = ORDER_TYPE_KEYS[orderType as keyof typeof ORDER_TYPE_KEYS];
                        return key ? tOrders(key) : orderType;
                      })()}
                    </span>
                    {order.table && (
                      <span className="text-sm text-brand font-semibold bg-brand/10 px-2 py-0.5 rounded-full">{order.table.name}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock size={11} />
                      {getTimeSince(order.created_at || (order as unknown as { ordered_at?: string }).ordered_at)}
                    </span>
                    {payBadge && (
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${payBadge.bg} ${payBadge.text} ${payBadge.border}`}>
                        {tOrders(payBadge.labelKey)}
                      </span>
                    )}
                    {paid && order.customer?.phone && (
                      <button
                        onClick={() => isWhatsAppReady ? handleSendViaFlo(order) : handleWhatsAppShare(order)}
                        disabled={sendingWaOrderId === order.id}
                        className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-70"
                        title={isWhatsAppReady ? tCommon('sendViaFlo') : tCommon('shareViaWhatsApp')}
                      >
                        {sendingWaOrderId === order.id ? <Loader2 className="size-4 animate-spin" /> : isWhatsAppReady ? <Send size={14} /> : <MessageCircle size={14} />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(order)}
                      className="p-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      title="Order details"
                    >
                      <Eye size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptPreviewOrder(order)}
                      className="p-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      title="Receipt preview"
                    >
                      <FileText size={14} />
                    </button>
                    {canCancelOrder(order) && (
                      <button
                        type="button"
                        onClick={() => openCancelModal(order)}
                        className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
                        title={tOrders('cancel')}
                      >
                        <Ban size={14} />
                      </button>
                    )}
                    {order.bill && (
                      <button
                        onClick={() => setConfirmPrintBillId(order.bill!.id)}
                        disabled={printingBillId === order.bill.id}
                        className="p-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted disabled:opacity-50 transition-colors"
                        title={(printHistory[order.bill.id]?.length ?? 0) > 0 ? tCommon('reprint') : tCommon('print')}
                      >
                        <Printer size={14} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Order notes */}
                {order.special_instructions && (
                  <div className="px-4 py-2 bg-amber-50 border-b border-amber-100">
                    <p className="text-sm text-amber-700 font-medium break-words">
                      📝 {order.special_instructions}
                    </p>
                  </div>
                )}

                {/* Customer info strip */}
                {order.customer ? (
                  <div className="px-4 py-2 bg-blue-50 border-b border-blue-100 flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      <User size={14} className="text-blue-600 shrink-0" />
                      <span className="text-sm font-medium text-blue-800 truncate">{order.customer.name}</span>
                      {order.customer.phone && (
                        <span className="text-xs text-blue-600 shrink-0"><Ltr>{order.customer.phone}</Ltr></span>
                      )}
                    </div>
                    <button
                      onClick={() => handleCreateNewOrderForCustomer(order)}
                      className="flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900 bg-blue-100 hover:bg-blue-200 px-2.5 py-1 rounded-lg transition-colors shrink-0"
                      title={tOrders('startNewOrderForCustomer')}
                    >
                      <Plus size={12} /> {tOrders('newOrder')}
                    </button>
                  </div>
                ) : isOwnerOrManager && !['completed', 'cancelled'].includes(order.status) ? (
                  <div className="px-4 py-2 bg-muted border-b border-border">
                    {linkCustomerOrderId === order.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={linkCustomerSearch}
                          onChange={(e) => {
                            setLinkCustomerSearch(e.target.value);
                            searchCustomersForLink(e.target.value);
                          }}
                          placeholder={tOrders('searchCustomer')}
                          className="flex-1 px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                          autoFocus
                        />
                        <button
                          onClick={() => {
                            setLinkCustomerOrderId(null);
                            setLinkCustomerSearch('');
                            setLinkCustomerResults([]);
                          }}
                          className="text-gray-400 hover:text-muted-foreground"
                        >
                          <XCircle size={16} />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setLinkCustomerOrderId(order.id)}
                        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-blue-600 transition-colors"
                      >
                        <UserPlus size={14} />
                        {tOrders('linkCustomer')}
                      </button>
                    )}
                    {linkCustomerOrderId === order.id && (
                      <div className="mt-2 space-y-1">
                        {linkCustomerResults.map((customer) => (
                          <button
                            key={customer.id}
                            onClick={() => handleLinkCustomer(order.id, String(customer.id))}
                            disabled={linkingCustomer}
                            className="w-full flex items-center justify-between px-3 py-2 bg-card rounded-lg border border-border hover:border-blue-300 hover:bg-blue-50 transition-colors text-start disabled:opacity-50"
                          >
                            <div>
                              <span className="text-sm font-medium text-foreground">{customer.name}</span>
                              {customer.phone && (
                                <span className="text-xs text-muted-foreground ms-2"><Ltr>{customer.phone}</Ltr></span>
                              )}
                            </div>
                            {linkingCustomer && <span className="text-xs text-gray-400">{tOrders('linking')}</span>}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            setCreateCustomerSearch(linkCustomerSearch);
                            setCreateCustomerOrderId(order.id);
                          }}
                          disabled={linkingCustomer}
                          className="w-full flex items-center gap-1.5 px-3 py-2 text-sm text-blue-600 bg-card hover:bg-blue-50 rounded-lg border border-dashed border-blue-300 transition-colors font-medium text-start disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Plus size={15} />
                          {linkCustomerSearch.trim()
                            ? `${tPos('addCustomer')} "${linkCustomerSearch.trim()}"`
                            : tPos('addCustomer')}
                        </button>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Items — presented like a bill */}
                <div className="px-4 py-3 flex-1">
                  <div className="divide-y divide-gray-50">
                    {activeItems.map((item: OrderItem) => {
                      const config = itemStatusConfig[item.status] || itemStatusConfig.pending;
                      return (
                        <div key={item.id} className="py-1.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${config.dot}`} title={tOrders(config.labelKey)} />
                              <span className={`text-sm font-medium ${config.color}`}>
                                {item.quantity}x
                              </span>
                              <span className="text-sm text-foreground truncate">{item.product_name}</span>
                              {item.special_instructions && (
                                <span className="text-xs text-red-500 italic break-words">&quot;{item.special_instructions}&quot;</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm text-muted-foreground">{fmt(Number(item.total ?? (item as unknown as { subtotal?: number }).subtotal ?? 0))}</span>
                              {item.status === 'pending' && isOwnerOrManager && !paid && (
                                <button
                                  onClick={() => deleteItem(order.id, item.id)}
                                  className="p-1 rounded hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                                  title={tCommon('removeItem')}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                              {(item.status === 'preparing' || item.status === 'ready') && isOwnerOrManager && !paid && (
                                <button
                                  onClick={() => setVoidItemModal({ orderId: order.id, itemId: item.id, productName: item.product_name, overridePin: '' })}
                                  className="p-1 rounded hover:bg-red-50 text-red-400 hover:text-red-600 transition-colors"
                                  title={tOrders('voidItem')}
                                >
                                  <Ban size={14} />
                                </button>
                              )}
                              {!['cancelled', 'voided', 'void_adjustment', 'refunded'].includes(item.status) && isOwnerOrManager && !paid && !(item as any).is_comp && (
                                <button
                                  onClick={async () => {
                                    const reason = window.prompt(`Comp reason for ${item.product_name}:`);
                                    if (!reason?.trim()) return;
                                    try {
                                      await api.post(`/orders/${order.id}/items/${item.id}/comp`, { comp_reason: reason.trim() });
                                      toast.success('Item comped');
                                      void fetchOrders();
                                    } catch (err: any) {
                                      toast.error(err?.response?.data?.error || 'Failed to comp item');
                                    }
                                  }}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-amber-300 text-amber-700 hover:bg-amber-50"
                                  title="Comp Item (100%)"
                                >
                                  COMP
                                </button>
                              )}
                            </div>
                          </div>
                          {item.addons && item.addons.length > 0 && (
                            <div className="ps-4 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                              {item.addons.map((addon, idx) => (
                                <span key={addon.id ?? `${item.id}-${idx}`} className="text-xs text-gray-400">
                                  + {addon.name}{(addon.quantity || 1) > 1 ? ` ×${addon.quantity}` : ''}{addon.price ? ` (${fmt(Number(addon.price) * (addon.quantity || 1))})` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Bill summary */}
                  <div className="mt-3 pt-3 border-t border-dashed border-border space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{tCommon('subtotal')}</span>
                      <span className="text-foreground font-medium">{fmt(subtotal)}</span>
                    </div>
                    {discount > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-purple-600">{tCommon('discount')}</span>
                        <span className="text-purple-600 font-medium">-{fmt(discount)}</span>
                      </div>
                    )}
                    {tax > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">{tCommon('tax')}</span>
                        <span className="text-foreground font-medium">{fmt(tax)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-lg font-black pt-2 border-t-2 border-border">
                      <span className="text-foreground">{tCommon('total')}</span>
                      <span className="text-foreground">{fmt(total)}</span>
                    </div>
                    {bill && payStatus === 'partial' && (
                      <div className="flex justify-between text-xs text-muted-foreground pt-0.5">
                        <span>{tOrders('paid')} {fmt(Number(bill.paid_amount))}</span>
                        <span>{tOrders('balance')} {fmt(Number(bill.balance))}</span>
                      </div>
                    )}
                  </div>

                  {/* Cancelled items */}
                  {cancelledItems.length > 0 && isOwnerOrManager && (
                    <div className="mt-2 pt-2 border-t border-gray-50">
                      {cancelledItems.map((item: OrderItem) => (
                        <div key={item.id} className="flex items-center justify-between py-1 opacity-50">
                          <div className="flex items-center gap-2">
                            <span className="text-xs">❌</span>
                            <span className="text-xs text-gray-400 line-through">
                              {item.quantity}x {item.product_name}
                            </span>
                          </div>
                          {!paid && order.status !== 'completed' && order.status !== 'cancelled' && (
                            <button
                              onClick={() => restoreItem(order.id, item.id)}
                              className="p-1 rounded hover:bg-green-50 text-green-400 hover:text-green-600"
                              title={tCommon('restore')}
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {order.bill && printHistory[order.bill.id]?.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-border">
                      <button
                        onClick={() => {
                          setPrintHistoryExpanded(prev => ({ ...prev, [order.bill!.id]: !prev[order.bill!.id] }));
                        }}
                        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                      >
                        {printHistoryExpanded[order.bill!.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} className="rtl-flip" />}
                        {tOrders('printHistory')}
                      </button>

                      {printHistoryExpanded[order.bill!.id] && (
                        <div className="mt-2 ps-4 space-y-1">
                          {printHistory[order.bill!.id].map((print, index) => (
                            <div key={print.id} className="text-xs text-muted-foreground">
                              {index + 1}. {tOrders('printHistoryEntry', { printedType: print.print_type === 'reprint' ? tOrders('reprint') : tOrders('printed'), user: print.user_name, time: formatDateTime(print.printed_at) })}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payment Modal */}
      {paymentBill && (
        <PaymentModal
          bill={paymentBill}
          currency={currency}
          onClose={() => setPaymentBill(null)}
          onPaid={handlePaymentComplete}
          onBillUpdate={(updated) => setPaymentBill(updated)}
        />
      )}

      {/* Print Confirmation Modal */}
      {confirmPrintBillId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card rounded-xl shadow-xl p-6 w-full max-w-sm mx-4">
            <h2 className="text-lg font-bold text-foreground mb-2">
              {(printHistory[confirmPrintBillId]?.length ?? 0) > 0 ? tOrders('reprintReceiptTitle') : tOrders('printReceiptTitle')}
            </h2>
            <p className="text-sm text-muted-foreground mb-6">
              {(printHistory[confirmPrintBillId]?.length ?? 0) > 0
                ? tOrders('reprintReceiptWarning')
                : tOrders('printReceiptConfirm')}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmPrintBillId(null)}
              >
                {tCommon('cancel')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleDownloadPrintPreview(confirmPrintBillId)}
                disabled={previewingBillId === confirmPrintBillId}
                title={tOrders('downloadPrintPreview')}
                aria-label={tOrders('downloadPrintPreview')}
                className="w-9 px-0"
              >
                {previewingBillId === confirmPrintBillId
                  ? <Loader2 size={14} className="animate-spin" />
                  : <Download size={14} />}
              </Button>
              <Button
                size="sm"
                onClick={() => handlePrint(confirmPrintBillId)}
                disabled={printingBillId === confirmPrintBillId}
              >
                <Printer size={14} className="me-1.5" />
                {printingBillId === confirmPrintBillId
                  ? tOrders('printing')
                  : (printHistory[confirmPrintBillId]?.length ?? 0) > 0
                    ? tOrders('confirmReprint')
                    : tOrders('confirmPrint')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            className="bg-card w-full max-w-md h-full shadow-2xl border-s border-border flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  #<Ltr>{selectedOrder.order_number}</Ltr>
                </h2>
                <p className="text-xs text-muted-foreground">
                  {selectedOrder.table?.name ? `${selectedOrder.table.name} • ` : ''}
                  {selectedOrder.status} • {paymentStatusOf(selectedOrder) || 'unpaid'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted"
                aria-label="Close order details"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {selectedOrder.customer && (
                <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
                  <div className="font-semibold text-foreground">{selectedOrder.customer.name}</div>
                  {selectedOrder.customer.phone && (
                    <div className="text-xs text-muted-foreground font-mono">{selectedOrder.customer.phone}</div>
                  )}
                </div>
              )}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Items</h3>
                {(selectedOrder.items || []).map((item, idx) => (
                  <div key={`${item.id ?? idx}`} className="flex items-start justify-between gap-2 py-2 border-b border-border/60 text-sm">
                    <div className="min-w-0">
                      <div className={`font-medium ${item.status === 'cancelled' ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                        {item.quantity}× {item.product_name || 'Item'}
                      </div>
                      {item.special_instructions && (
                        <div className="text-xs text-amber-600 mt-0.5">{item.special_instructions}</div>
                      )}
                    </div>
                    <div className="font-mono text-foreground shrink-0">
                      {fmt(Number(item.subtotal ?? (Number(item.unit_price || 0) * Number(item.quantity || 1))))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="font-mono">{fmt(Number(selectedOrder.bill?.subtotal ?? selectedOrder.subtotal ?? 0))}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Tax</span>
                  <span className="font-mono">{fmt(Number(selectedOrder.bill?.tax_amount ?? selectedOrder.tax_amount ?? 0))}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Discount</span>
                  <span className="font-mono">-{fmt(Number(selectedOrder.bill?.discount_amount ?? selectedOrder.discount_amount ?? 0))}</span>
                </div>
                <div className="flex justify-between font-bold text-foreground pt-1.5 border-t border-border">
                  <span>Total</span>
                  <span className="font-mono">{fmt(Number(selectedOrder.bill?.total ?? selectedOrder.total ?? (selectedOrder as unknown as { grand_total?: number }).grand_total ?? 0))}</span>
                </div>
              </div>
            </div>
            <div className="p-4 border-t border-border flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setReceiptPreviewOrder(selectedOrder);
                }}
              >
                <FileText size={14} className="me-1.5" /> Receipt Preview
              </Button>
              {canCancelOrder(selectedOrder) && (
                <Button
                  type="button"
                  variant="destructive"
                  className="flex-1"
                  onClick={() => {
                    const target = selectedOrder;
                    setSelectedOrder(null);
                    openCancelModal(target);
                  }}
                >
                  <Ban size={14} className="me-1.5" /> {tOrders('cancel')}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {receiptPreviewOrder && (() => {
        const previewStatus = (paymentStatusOf(receiptPreviewOrder) || 'unpaid').toLowerCase();
        const isUnpaidOrPartial = previewStatus !== 'paid';
        const previewSubtotal = Number(receiptPreviewOrder.bill?.subtotal ?? receiptPreviewOrder.subtotal ?? 0);
        const previewDiscount = Number(receiptPreviewOrder.bill?.discount_amount ?? receiptPreviewOrder.discount_amount ?? 0);
        const previewTax = Number(receiptPreviewOrder.bill?.tax_amount ?? receiptPreviewOrder.tax_amount ?? 0);
        const previewTotal = Number(receiptPreviewOrder.bill?.total ?? receiptPreviewOrder.total ?? (receiptPreviewOrder as unknown as { grand_total?: number }).grand_total ?? 0);
        const rawBreakdown = receiptPreviewOrder.bill?.tax_breakdown ?? receiptPreviewOrder.tax_breakdown;
        let taxLines: Array<{ label: string; rate?: number; amount: number }> = [];
        try {
          const parsed = typeof rawBreakdown === 'string' ? JSON.parse(rawBreakdown) : rawBreakdown;
          if (Array.isArray(parsed)) {
            taxLines = parsed.map((row: any) => ({
              label: String(row.title || row.label || row.name || 'Tax'),
              rate: typeof row.rate === 'number' ? row.rate : undefined,
              amount: Number(row.amount || 0),
            })).filter((r) => r.amount > 0);
          }
        } catch {}

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setReceiptPreviewOrder(null)}
          >
            <div
              className="bg-card rounded-xl shadow-2xl w-full max-w-md border border-border overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
                <h2 className="font-bold text-sm text-foreground flex items-center gap-2">
                  <FileText size={15} className="text-brand" />
                  <span>Bill / Receipt — #<Ltr>{receiptPreviewOrder.bill?.bill_number || receiptPreviewOrder.order_number}</Ltr></span>
                </h2>
                <button
                  type="button"
                  onClick={() => setReceiptPreviewOrder(null)}
                  className="p-1 rounded-lg text-muted-foreground hover:bg-muted"
                  aria-label="Close receipt preview"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-4 font-mono text-xs space-y-3 bg-white dark:bg-card max-h-[60vh] overflow-y-auto">
                {/* Thermal-style Store Header */}
                <div className="text-center border-b border-dashed border-border pb-3 space-y-0.5">
                  <div className="font-bold text-base text-foreground tracking-tight">
                    {storeReceiptInfo.name || currentTenant?.business_name || currentTenant?.name || 'Order It Up'}
                  </div>
                  {storeReceiptInfo.address && (
                    <div className="text-[11px] text-muted-foreground">{storeReceiptInfo.address}</div>
                  )}
                  {storeReceiptInfo.phone && (
                    <div className="text-[11px] text-muted-foreground">Ph: {storeReceiptInfo.phone}</div>
                  )}
                  {storeReceiptInfo.gstin && (
                    <div className="text-[11px] font-semibold text-foreground">GSTIN: {storeReceiptInfo.gstin}</div>
                  )}
                </div>

                {/* Bill Meta */}
                <div className="grid grid-cols-2 gap-1 text-[11px] border-b border-dashed border-border pb-2">
                  <div><span className="text-muted-foreground">Order:</span> #{receiptPreviewOrder.order_number}</div>
                  <div className="text-end capitalize"><span className="text-muted-foreground">Type:</span> {String((receiptPreviewOrder as any).type || (receiptPreviewOrder as any).order_type || 'dine_in').replace('_', ' ')}</div>
                  {receiptPreviewOrder.table?.name && (
                    <div><span className="text-muted-foreground">Table:</span> {receiptPreviewOrder.table.name}</div>
                  )}
                  {receiptPreviewOrder.created_at && (
                    <div className="text-end text-muted-foreground">{formatDateTime(receiptPreviewOrder.created_at)}</div>
                  )}
                </div>

                {/* Itemized Table */}
                <div className="space-y-1.5 border-b border-dashed border-border pb-2">
                  <div className="flex justify-between text-[10px] font-semibold uppercase text-muted-foreground pb-1 border-b border-border/50">
                    <span>Item</span>
                    <span>Amount</span>
                  </div>
                  {(receiptPreviewOrder.items || []).filter((i) => i.status !== 'cancelled').map((item, idx) => (
                    <div key={`${item.id ?? idx}`} className="flex justify-between gap-2">
                      <span className="truncate">{item.quantity}x {item.product_name || 'Item'}</span>
                      <span className="shrink-0 tabular-nums">
                        {fmt(Number(item.subtotal ?? (Number(item.unit_price || 0) * Number(item.quantity || 1))))}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Totals & Tax Breakdown */}
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{fmt(previewSubtotal)}</span>
                  </div>
                  {previewDiscount > 0 && (
                    <div className="flex justify-between text-purple-700 dark:text-purple-400">
                      <span>Discount</span>
                      <span className="tabular-nums">-{fmt(previewDiscount)}</span>
                    </div>
                  )}
                  {taxLines.length > 0 ? taxLines.map((line, i) => (
                    <div key={i} className="flex justify-between text-muted-foreground">
                      <span>{line.label}{line.rate !== undefined ? ` (${line.rate}%)` : ''}</span>
                      <span className="tabular-nums">{fmt(line.amount)}</span>
                    </div>
                  )) : (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Tax</span>
                      <span className="tabular-nums">{fmt(previewTax)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-sm pt-2 mt-1 border-t border-dashed border-foreground/40">
                    <span>TOTAL</span>
                    <span className="tabular-nums">{fmt(previewTotal)}</span>
                  </div>
                  <div className="pt-2 flex justify-center">
                    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                      previewStatus === 'paid'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : previewStatus === 'partial'
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : 'bg-red-100 text-red-800 border border-red-200'
                    }`}>
                      {previewStatus === 'paid' && <CheckCircle2 size={12} />}
                      {previewStatus}
                    </span>
                  </div>
                </div>
              </div>

              {/* Manual Payment Confirmation Panel (when merchant verification isn't possible) */}
              {isUnpaidOrPartial && canMarkPaidManually && (
                <div className="px-4 py-3 bg-emerald-50/70 dark:bg-emerald-950/30 border-t border-emerald-200 dark:border-emerald-900 space-y-2">
                  <div className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                    Manual Payment Confirmation (when merchant verification is unavailable)
                  </div>
                  <div className="flex gap-1.5">
                    {(['upi', 'cash', 'card'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setManualPayMethod(m)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-semibold uppercase border transition-colors ${
                          manualPayMethod === m
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-card text-foreground border-border hover:border-emerald-500'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={manualPayRef}
                    onChange={(e) => setManualPayRef(e.target.value)}
                    placeholder="UTR / Reference # (optional)"
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-card font-mono outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <Button
                    type="button"
                    onClick={() => setPendingManualPaidOrderId(receiptPreviewOrder.id)}
                    disabled={markingPaid}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    <CheckCircle2 size={15} className="me-1.5" />
                    {markingPaid ? 'Marking as Paid...' : `Mark as Paid (Manual • ${fmt(previewTotal)})`}
                  </Button>
                </div>
              )}

              <div className="p-3 border-t border-border flex items-center gap-2 bg-muted/20">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setReceiptPreviewOrder(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() => {
                    if (receiptPreviewOrder.bill?.id) {
                      const billId = receiptPreviewOrder.bill.id;
                      setReceiptPreviewOrder(null);
                      setConfirmPrintBillId(billId);
                    } else {
                      window.print();
                    }
                  }}
                >
                  <Printer size={14} className="me-1.5" /> Print
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {cancelModal && (
        <CancelOrderModal
          cancelModal={cancelModal}
          cancellingOrderId={cancellingOrderId}
          onUpdate={updateCancelModal}
          onCancel={() => setCancelModal(null)}
          onConfirm={handleCancelOrder}
        />
      )}

      {voidItemModal && (
        <VoidOrderItemModal
          voidItemModal={voidItemModal}
          voidingItem={voidingItem}
          onChangePin={(overridePin) => setVoidItemModal({ ...voidItemModal, overridePin })}
          onCancel={() => setVoidItemModal(null)}
          onConfirm={handleVoidItem}
        />
      )}

      {discountModal && (
        <OrderDiscountModal
          discountModal={discountModal}
          discountMode={discountMode}
          discountRequiresApproval={discountRequiresApproval}
          discountPin={discountPin}
          currency={currency}
          maxDecimals={unitAdapter.maxDecimals}
          formatInput={unitAdapter.formatInput}
          normalizedDiscountValue={normalizedDiscountValue}
          onUpdate={updateDiscountModal}
          onChangePin={setDiscountPin}
          onCancel={() => setDiscountModal(null)}
          onApply={handleApplyDiscount}
        />
      )}

      {addItemsOrder && (
        <AddOrderItemsModal
          order={addItemsOrder}
          products={products}
          productSearch={productSearch}
          selectedItems={selectedItems}
          addingItems={addingItems}
          onSearchChange={setProductSearch}
          onAddProduct={handleAddItemToSelection}
          onUpdateNotes={handleUpdateSelectionNotes}
          onUpdateQty={handleUpdateSelectionQty}
          onRemove={handleRemoveFromSelection}
          onCancel={() => openAddItemsModal(null)}
          onSubmit={handleSubmitAddItems}
        />
      )}
      {createCustomerOrderId !== null && (
        <CreateCustomerModal
          initialSearch={createCustomerSearch}
          onClose={() => {
            setCreateCustomerOrderId(null);
            setCreateCustomerSearch('');
          }}
          onCreated={async (newCustomer) => {
            const orderId = createCustomerOrderId;
            setCreateCustomerOrderId(null);
            setCreateCustomerSearch('');
            await handleLinkCustomer(orderId, String(newCustomer.id));
          }}
        />
      )}
      {ConfirmDialog}
    </div>
  );
}
