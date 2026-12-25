'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getLandingUrl } from '@/lib/urls';
import { useAuthStore } from '@/store/auth';
import { useBranchStore } from '@/store/branch';
import { useConnectionModeStore } from '@/store/connection-mode';
import { useSubscriptionStore } from '@/store/subscription';
import api, { isCloudApiActive } from '@/lib/api';
import { useCloudRealtime } from '@/hooks/useCloudRealtime';
import { Banknote, ChefHat, Clock, LayoutGrid, TrendingUp, ClipboardList, ArrowRight, Timer, Trophy, Tags, BarChart3, Wallet, RotateCcw, ReceiptText, Hourglass, Lock } from 'lucide-react';
import { DatePicker, MonthPicker } from '@/components/ui/date-picker';
import { useTranslations, useLocale, type AppConfig } from 'use-intl';
import { Ltr } from '@/components/layout/Ltr';
import { CashCloseModal } from '@/components/dashboard/CashCloseModal';
import { useCashClose } from '@/hooks/useCashClose';
import toast from 'react-hot-toast';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { useFormatDate } from '@/hooks/useFormatDate';
import { Button } from '@/components/ui/button';
import { PAYMENT_METHODS } from '@/lib/payment-methods';
import { ORDER_STATUS_LABEL_KEYS } from '@/lib/i18n-enums';
import { splitHoursMinutes } from '@/lib/table-timing';
import { ROLE_ACCESS, hasRole } from '@shared/role-permissions';


interface PaymentMethodBreakdown {
  method: string | null;
  count: number;
  total: number;
}

interface DailyStats {
  sales: number;
  runningOrders: number;
  pendingOrders: number;
  tablesOccupied: number;
  avgTableTurnMinutes?: number | null;
  paymentMethods: PaymentMethodBreakdown[];
}

interface DaySummary {
  date: string;
  orders: { count: number; total: number };
  bills: { count: number; total: number; collected: number };
  customers: { new: number | null };
  paymentMethods: PaymentMethodBreakdown[];
}

interface RefundActivity {
  id: number;
  amount: number;
  method: string;
  reason: string | null;
  created_at: string;
  bill_number: string;
  paid_at: string;
  order_number: string;
  approved_by_name: string;
}

interface FinancialSummary {
  startDate: string;
  endDate: string;
  grossCollected: number;
  refunded: number;
  netCollected: number;
  billCount: number;
  refundCount: number;
  averageOrderValue: number;
  paymentMethods: PaymentMethodBreakdown[];
  refunds: RefundActivity[];
}

interface TopProduct {
  product_id: number;
  product_name: string;
  total_quantity: number;
  total_revenue: number;
  order_count: number;
}

interface RecentOrder {
  id: number;
  order_number: string;
  status: string;
  total: number;
  customer_name: string | null;
  table_name: string | null;
  created_at: string;
}

interface TopStaff {
  user_id: string;
  name: string;
  role: string;
  revenue: number;
  orderCount: number;
}

interface TopCategory {
  category_id: string | null;
  name: string;
  quantity: number;
  revenue: number;
}

interface HourBucket {
  hour: number;
  orderCount: number;
}

interface DayBucket {
  dayIndex: number;
  orderCount: number;
}


interface Insights {
  windowDays: number;
  aov: number;
  avgPrepTimeMinutes: number | null;
  topStaff: TopStaff[];
  topCategories: TopCategory[];
  busiestHour: HourBucket | null;
  idlestHour: HourBucket | null;
  busiestDayOfWeek: DayBucket | null;
  idlestDayOfWeek: DayBucket | null;
}

/** Today's date as YYYY-MM-DD in a given IANA timezone (not UTC — avoids an
 *  off-by-one-day default near midnight relative to the tenant's locale). */
function getLocalDateString(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD by convention — a convenient built-in shortcut.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function getMonthRange(month: string): { startDate: string; endDate: string } {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { startDate: `${month}-01`, endDate: `${month}-${String(lastDay).padStart(2, '0')}` };
}

/** Formats a 0-23 local hour index as a locale-appropriate time label (e.g. "2 PM"). */
function formatHourLabel(hour: number, locale: string): string {
  const reference = new Date(Date.UTC(2000, 0, 1, hour));
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' }).format(reference);
}

/** Formats a 0=Sunday..6=Saturday index as a locale-appropriate weekday name. */
function formatWeekdayLabel(dayIndex: number, locale: string): string {
  // Reference Sunday date for locale weekday formatting.
  const reference = new Date(2000, 0, 2 + dayIndex);
  return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(reference);
}

const orderStatusColor: Record<string, string> = {
  pending: 'text-yellow-600',
  preparing: 'text-blue-600',
  ready: 'text-green-600',
  served: 'text-purple-600',
  completed: 'text-muted-foreground',
  cancelled: 'text-red-500',
};

type OrdersKey = keyof AppConfig['Messages']['orders'];
type PosKey = keyof AppConfig['Messages']['pos'];

// Built-in payment method label keys mapped to typed `pos` leaf keys.
const BUILT_IN_PAYMENT_KEYS: Record<string, PosKey> = {
  cash: 'methodCash',
  card: 'methodCard',
  upi: 'methodUpi',
  wallet: 'methodWallet',
} as const;

export default function DashboardPage() {
  const { currentTenant } = useAuthStore();
  const t = useTranslations('dashboard');
  const tCommon = useTranslations('common');
  const tPos = useTranslations('pos');
  const tOrders = useTranslations('orders');
  const router = useRouter();
  const [stats, setStats] = useState<DailyStats | null>(null);
  const [daySummary, setDaySummary] = useState<DaySummary | null>(null);
  const [financialSummary, setFinancialSummary] = useState<FinancialSummary | null>(null);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportError, setReportError] = useState(false);
  const [reloadReports, setReloadReports] = useState(0);

  const isOwnerOrManager = hasRole(currentTenant?.role, ROLE_ACCESS.ownerManager);
  const fmt = useFormatCurrency();
  const { formatDateTime } = useFormatDate();
  const locale = useLocale();
  const timeZone = currentTenant?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const todayLocal = getLocalDateString(new Date(), timeZone);
  const [selectedDate, setSelectedDate] = useState(todayLocal);
  const [selectedMonth, setSelectedMonth] = useState(todayLocal.slice(0, 7));
  const [periodMode, setPeriodMode] = useState<'day' | 'month'>('day');
  const isToday = periodMode === 'day' && selectedDate === todayLocal;
  const range = periodMode === 'month'
    ? getMonthRange(selectedMonth)
    : { startDate: selectedDate, endDate: selectedDate };

  useEffect(() => {
    if (currentTenant && !isOwnerOrManager) {
      router.replace('/pos');
    }
  }, [currentTenant, isOwnerOrManager, router]);

  // Reset loading state during render when query parameters change.
  const syncKey = `${isOwnerOrManager}:${periodMode}:${range.startDate}:${range.endDate}`;
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    if (isOwnerOrManager) setLoading(true);
  }

  const { selectedBranchId, resolved: branchResolved } = useBranchStore();
  const subscriptionLoaded = useSubscriptionStore((s) => s.loaded);
  const canViewReports = useSubscriptionStore((s) => s.hasFeature('advancedReports'));
  const currentPlan = useSubscriptionStore((s) => s.subscription?.plan || 'starter');
  const isOnline = useConnectionModeStore((s) => s.isOnline);
  const wasOfflineRef = useRef(!isOnline);

  useEffect(() => {
    if (isOnline && wasOfflineRef.current && reportError) {
      setLoading(true);
      setReloadReports((v) => v + 1);
    }
    wasOfflineRef.current = !isOnline;
  }, [isOnline, reportError]);

  const realtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useCloudRealtime({
    enabled: isOwnerOrManager && isCloudApiActive() && branchResolved,
    types: ['order.created', 'order.updated', 'order.cancelled', 'payment.updated', 'table.updated', 'dashboard.metrics.updated'],
    onEvent: () => {
      if (realtimeRefreshTimerRef.current) clearTimeout(realtimeRefreshTimerRef.current);
      realtimeRefreshTimerRef.current = setTimeout(() => {
        setReloadReports((v) => v + 1);
      }, 1500);
    },
  });

  useEffect(() => {
    return () => {
      if (realtimeRefreshTimerRef.current) clearTimeout(realtimeRefreshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOwnerOrManager) return;
    if (isCloudApiActive() && (!branchResolved || !subscriptionLoaded)) return;
    if (isCloudApiActive() && !canViewReports) {
      setLoading(false);
      setReportError(false);
      return;
    }
    const controller = new AbortController();
    if (isCloudApiActive()) {
      api.get('/reports/dashboard-bundle', {
        params: {
          ...(selectedBranchId && selectedBranchId !== 'all' ? { branch_id: selectedBranchId } : {}),
          period_mode: periodMode,
          is_today: String(isToday),
          start_date: range.startDate,
          end_date: range.endDate,
          recent_start_date: periodMode === 'month' ? range.startDate : selectedDate,
          recent_end_date: periodMode === 'month' ? range.endDate : selectedDate,
          days: 30,
        },
        signal: controller.signal,
      })
        .then(({ data }) => {
          setReportError(false);
          setStats(isToday ? (data.stats || null) : null);
          setDaySummary(!isToday ? (data.summary || null) : null);
          setFinancialSummary(data.financialSummary || null);
          setTopProducts(data.topProducts || []);
          setRecentOrders(data.recentOrders || []);
          setInsights(data.insights || null);
        })
        .catch((err: unknown) => {
          if (err instanceof Error && (err.name === 'CanceledError' || err.name === 'AbortError')) return;
          setStats(null);
          setDaySummary(null);
          setFinancialSummary(null);
          setTopProducts([]);
          setRecentOrders([]);
          setInsights(null);
          setReportError(true);
          toast.error(tCommon('somethingWrong'));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
      return () => controller.abort();
    }
    const scopedSummary = periodMode === 'month'
      ? Promise.resolve(null)
      : isToday
        ? api.get('/reports/daily-stats', { params: { date: selectedDate }, signal: controller.signal })
        : api.get('/reports/summary', { params: { date: selectedDate }, signal: controller.signal });
    Promise.all([
      scopedSummary,
      api.get('/reports/financial-summary', { params: { start_date: range.startDate, end_date: range.endDate }, signal: controller.signal }),
      api.get('/reports/topProducts', { params: { start_date: range.startDate, end_date: range.endDate, limit: 5 }, signal: controller.signal }),
      api.get('/reports/recentOrders', {
        params: periodMode === 'month'
          ? { start_date: range.startDate, end_date: range.endDate, limit: 6 }
          : { date: selectedDate, limit: 6 },
        signal: controller.signal,
      }),
      api.get('/reports/insights', { params: { days: 30 }, signal: controller.signal }),
    ])
      .then(([statsRes, financialRes, topRes, recentRes, insightsRes]) => {
        setReportError(false);
        setStats(isToday && statsRes ? statsRes.data : null);
        setDaySummary(!isToday && statsRes ? statsRes.data.summary : null);
        setFinancialSummary(financialRes.data.financialSummary);
        setTopProducts(topRes.data.topProducts || []);
        setRecentOrders(recentRes.data.recentOrders || []);
        setInsights(insightsRes.data);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && (err.name === 'CanceledError' || err.name === 'AbortError')) return;
        setStats(null);
        setDaySummary(null);
        setFinancialSummary(null);
        setTopProducts([]);
        setRecentOrders([]);
        setInsights(null);
        setReportError(true);
        toast.error(tCommon('somethingWrong'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwnerOrManager, periodMode, selectedDate, selectedMonth, reloadReports, selectedBranchId, branchResolved, subscriptionLoaded, canViewReports]);

  // Day-close wizard lives in useCashClose + CashCloseModal; the page
  // only opens it and mounts it.
  const cashClose = useCashClose();

  if (!isOwnerOrManager) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center max-w-lg mx-auto">
        <div className="w-16 h-16 rounded-2xl bg-orange-500/10 border border-orange-500/20 text-orange-500 flex items-center justify-center mb-4">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold tracking-tight text-foreground">Operational Role Guidance</h2>
        <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
          Store management dashboards and financial audits are reserved for Restaurant Owners and Managers.
          Point of Sale billing is dedicated to the Order It Up Desktop Application.
        </p>
        <div className="mt-6 flex flex-wrap gap-3 justify-center">
          <a
            href={getLandingUrl('/dashboard/')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm transition-colors shadow-sm"
          >
            Open Cloud HQ Portal
          </a>
        </div>
      </div>
    );
  }

  const paymentMethods = financialSummary?.paymentMethods ?? [];
  const paymentMethodsTotal = paymentMethods.reduce((sum, pm) => sum + Number(pm.total), 0);

  // Live counters (running orders, occupied tables) only apply to today; past dates use daily totals.
  const dateScopedTiles = periodMode === 'month'
    ? [
        {
          label: t('billsCollected'),
          value: financialSummary?.billCount ?? 0,
          icon: ReceiptText,
          iconBg: 'bg-blue-50',
          iconColor: 'text-blue-700',
          href: '/orders',
        },
        {
          label: t('refundCount'),
          value: financialSummary?.refundCount ?? 0,
          icon: RotateCcw,
          iconBg: 'bg-rose-50',
          iconColor: 'text-rose-700',
          href: '/orders',
        },
      ]
    : isToday
    ? [
        {
          label: t('runningOrders'),
          value: stats?.runningOrders ?? 0,
          icon: ChefHat,
          iconBg: 'bg-blue-50',
          iconColor: 'text-blue-700',
          href: '/orders',
        },
        {
          label: t('pendingOrders'),
          value: stats?.pendingOrders ?? 0,
          icon: Clock,
          iconBg: 'bg-amber-50',
          iconColor: 'text-amber-700',
          href: '/orders',
        },
        {
          label: t('tablesOccupied'),
          value: stats?.tablesOccupied ?? 0,
          icon: LayoutGrid,
          iconBg: 'bg-purple-50',
          iconColor: 'text-purple-700',
          href: '/tables',
        },
        {
          label: t('avgTableTurn'),
          value: (() => {
            if (stats?.avgTableTurnMinutes == null) return '—';
            const { h, m } = splitHoursMinutes(stats.avgTableTurnMinutes);
            return h > 0 ? tCommon('timeHoursMinutes', { h, m }) : tCommon('timeMinutes', { m });
          })(),
          icon: Hourglass,
          iconBg: 'bg-cyan-50',
          iconColor: 'text-cyan-700',
          href: '/tables',
        },
      ]
    : [
        {
          label: t('orders'),
          value: daySummary?.orders.count ?? 0,
          icon: ChefHat,
          iconBg: 'bg-blue-50',
          iconColor: 'text-blue-700',
          href: '/orders',
        },
        {
          label: t('newCustomers'),
          value: daySummary?.customers.new ?? '—',
          icon: Clock,
          iconBg: 'bg-amber-50',
          iconColor: 'text-amber-700',
          href: '/customers',
        },
      ];

  const financialTiles = periodMode === 'month'
    ? [
        {
          label: t('grossCollections'),
          value: fmt(financialSummary?.grossCollected ?? 0),
          icon: Banknote,
          iconBg: 'bg-emerald-50',
          iconColor: 'text-emerald-700',
          href: '/orders',
        },
        {
          label: t('refunds'),
          value: fmt(financialSummary?.refunded ?? 0),
          icon: RotateCcw,
          iconBg: 'bg-rose-50',
          iconColor: 'text-rose-700',
          href: '/orders',
        },
      ]
    : [];

  const tiles = [
    {
      label: periodMode === 'month' ? t('netCollections') : isToday ? t('todaySales') : t('sales'),
      value: fmt(financialSummary?.netCollected ?? 0),
      icon: Banknote,
      iconBg: 'bg-emerald-50',
      iconColor: 'text-emerald-700',
      href: '/orders',
    },
    ...financialTiles,
    ...dateScopedTiles,
    {
      label: t('aov'),
      value: fmt(financialSummary?.averageOrderValue ?? 0),
      icon: TrendingUp,
      iconBg: 'bg-brand-light',
      iconColor: 'text-brand',
      href: '/orders',
    },
    ...(periodMode === 'day' ? [{
      label: t('avgPrepTime'),
      value: insights?.avgPrepTimeMinutes != null ? t('minutesValue', { minutes: insights.avgPrepTimeMinutes }) : '—',
      icon: Timer,
      iconBg: 'bg-brand-light',
      iconColor: 'text-brand',
      href: '/orders',
    }] : []),
  ];

  if (isCloudApiActive() && subscriptionLoaded && !canViewReports) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Active plan: <span className="font-semibold capitalize text-foreground">{currentPlan}</span>
            </p>
          </div>
          <Link href="/pos">
            <Button>Open POS</Button>
          </Link>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
              <Lock size={20} className="text-amber-600" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Advanced Reports &amp; Insights are on Pro and Enterprise</h2>
              <p className="text-sm text-muted-foreground">
                Your current <span className="capitalize font-medium">{currentPlan}</span> plan includes core POS billing, orders, menu, customers, staff, and settings. Upgrade to unlock live sales dashboards, tax reports, and AI insights.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            {[
              { href: '/pos', label: 'POS Billing' },
              { href: '/orders', label: 'Orders' },
              { href: '/products', label: 'Menu & Items' },
              { href: '/settings', label: 'Settings' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
              >
                <span>{item.label}</span>
                <ArrowRight size={15} className="text-muted-foreground" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-2 sm:p-6">
      <div className="mb-6 flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex h-9 rounded-lg border border-border bg-card p-1" role="group" aria-label={t('periodView')}>
            {(['day', 'month'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPeriodMode(mode)}
                className={`min-w-16 rounded-md px-3 text-sm font-semibold transition-colors ${periodMode === mode ? 'bg-brand text-white shadow-xs' : 'text-muted-foreground hover:bg-muted'}`}
                aria-pressed={periodMode === mode}
              >
                {t(mode)}
              </button>
            ))}
          </div>
          {periodMode === 'day' ? (
            <DatePicker
              value={selectedDate}
              max={todayLocal}
              onChange={(val) => val && setSelectedDate(val)}
              aria-label={t('selectDate')}
            />
          ) : (
            <MonthPicker
              value={selectedMonth}
              max={todayLocal.slice(0, 7)}
              onChange={(val) => val && setSelectedMonth(val)}
              aria-label={t('selectMonth')}
            />
          )}
          <Button
            type="button"
            variant="outline"
            onClick={cashClose.openCloseModal}
            className="h-9"
          >
            <Lock size={14} />
            {t('closeShift')}
          </Button>
        </div>
      </div>


      <CashCloseModal model={cashClose} />

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-8 h-8 border-3 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      ) : reportError ? (
        <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center text-amber-950">
          <p className="font-semibold">Live dashboard reports are unavailable.</p>
          <p className="mt-1 text-sm">No sample figures are shown. Check the connection and try loading the reports again.</p>
          <Button type="button" variant="outline" className="mt-4" onClick={() => { setLoading(true); setReloadReports((value) => value + 1); }}>
            Retry reports
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4 mb-6">
            {tiles.map((tile) => (
              <Link
                key={tile.label}
                href={tile.href}
                className="bg-card rounded-2xl border border-border p-3.5 sm:p-5 min-w-0 shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md hover:border-brand/40 group"
              >
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-widest">{tile.label}</span>
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${tile.iconBg} shadow-xs`}>
                    <tile.icon size={18} className={tile.iconColor} />
                  </div>
                </div>
                <p className="text-xl sm:text-3xl font-black text-foreground leading-none tabular-nums truncate">
                  {tile.value}
                </p>
              </Link>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recent Orders */}
            <div className="bg-card rounded-2xl border-2 border-border overflow-hidden shadow-sm">
              <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/40">
                <h2 className="flex items-center gap-2 font-bold text-foreground">
                  <ClipboardList size={16} className="text-brand" />
                  {isToday ? t('recentOrders') : periodMode === 'month' ? t('monthOrders') : t('orders')}
                </h2>
                <Link href="/orders" className="flex items-center gap-1 text-xs text-brand hover:text-brand-hover font-semibold">
                  {t('viewAll')} <ArrowRight size={12} className="rtl-flip" />
                </Link>
              </div>
              {recentOrders.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground text-center">{t('noOrdersYet')}</p>
              ) : (
                <div className="divide-y divide-border">
                  {recentOrders.map((order) => (
                    <Link
                      key={order.id}
                      href="/orders"
                      className="flex items-center justify-between px-4 py-2.5 hover:bg-muted transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground">#<Ltr>{order.order_number}</Ltr></span>
                          <span className={`text-xs font-medium ${orderStatusColor[order.status] || 'text-muted-foreground'}`}>
                            {(() => { const k = (ORDER_STATUS_LABEL_KEYS as Record<string, OrdersKey | undefined>)[order.status]; return k ? tOrders(k) : order.status; })()}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {order.customer_name || order.table_name || t('walkIn')}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-foreground shrink-0">
                        {fmt(Number(order.total))}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Top Products Today */}
            <div className="bg-card rounded-2xl border-2 border-border overflow-hidden shadow-sm">
              <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/40">
                <h2 className="flex items-center gap-2 font-bold text-foreground">
                  <TrendingUp size={16} className="text-brand" />
                  {periodMode === 'month' ? t('topProductsMonth') : isToday ? t('topProductsToday') : t('topProducts')}
                </h2>
                <Link href="/products" className="flex items-center gap-1 text-xs text-brand hover:text-brand-hover font-semibold">
                  {t('viewAll')} <ArrowRight size={12} className="rtl-flip" />
                </Link>
              </div>
              {topProducts.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground text-center">{t('noSalesYet')}</p>
              ) : (
                <div className="divide-y divide-border">
                  {topProducts.map((product) => (
                    <div key={product.product_id} className="flex items-center justify-between px-4 py-2.5">
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-foreground">{product.product_name}</span>
                        <p className="text-xs text-muted-foreground">{t('productSoldOrders', { quantity: product.total_quantity, orders: product.order_count })}</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground shrink-0">
                        {fmt(Number(product.total_revenue))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
            {/* Top Staff */}
            <div className="bg-card rounded-xl border border-border dark:border-border overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border dark:border-border">
                <h2 className="flex items-center gap-2 font-semibold text-foreground">
                  <Trophy size={16} className="text-muted-foreground" />
                  {t('topStaff')}
                </h2>
                <Link href="/staff" className="flex items-center gap-1 text-xs text-brand hover:text-brand-hover font-medium">
                  {t('viewAll')} <ArrowRight size={12} className="rtl-flip" />
                </Link>
              </div>
              {(insights?.topStaff.length ?? 0) === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground text-center">{t('noSalesYet')}</p>
              ) : (
                <div className="divide-y divide-border">
                  {insights!.topStaff.map((staff) => (
                    <div key={staff.user_id} className="flex items-center justify-between px-4 py-2.5">
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-foreground">{staff.name}</span>
                        <p className="text-xs text-muted-foreground">{t('staffOrderCount', { orders: staff.orderCount })}</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground shrink-0">
                        {fmt(Number(staff.revenue))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Top Categories */}
            <div className="bg-card rounded-xl border border-border dark:border-border overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border dark:border-border">
                <h2 className="flex items-center gap-2 font-semibold text-foreground">
                  <Tags size={16} className="text-muted-foreground" />
                  {t('topCategories')}
                </h2>
              </div>
              {(insights?.topCategories.length ?? 0) === 0 ? (
                <p className="px-4 py-6 text-sm text-muted-foreground text-center">{t('noSalesYet')}</p>
              ) : (
                <div className="divide-y divide-border">
                  {insights!.topCategories.map((category) => (
                    <div key={category.category_id ?? category.name} className="flex items-center justify-between px-4 py-2.5">
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-foreground">{category.name}</span>
                        <p className="text-xs text-muted-foreground">{t('categoryQuantitySold', { quantity: category.quantity })}</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground shrink-0">
                        {fmt(Number(category.revenue))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {periodMode === 'month' && (
            <section className="bg-card rounded-lg border border-border mt-4 overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
                <div>
                  <h2 className="flex items-center gap-2 font-semibold text-foreground">
                    <RotateCcw size={16} className="text-red-500" />
                    {t('refundActivity')}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('refundActivityHint')}</p>
                </div>
                <span className="text-sm font-semibold text-red-600">{fmt(financialSummary?.refunded ?? 0)}</span>
              </div>
              {(financialSummary?.refunds.length ?? 0) === 0 ? (
                <p className="px-4 py-8 text-sm text-muted-foreground text-center">{t('noRefunds')}</p>
              ) : (
                <div className="divide-y divide-border">
                  {financialSummary!.refunds.map((refund) => (
                    <div key={refund.id} className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-sm font-semibold text-foreground">
                            {t('refundReference', { bill: refund.bill_number, order: refund.order_number })}
                          </span>
                          <span className="text-xs text-muted-foreground">{refund.method}</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t('refundApproved', { name: refund.approved_by_name })}
                          {' · '}
                          {t('refundedAt', { date: formatDateTime(refund.created_at) })}
                          {' · '}
                          {t('collectedAt', { date: formatDateTime(refund.paid_at) })}
                        </p>
                        {refund.reason && <p className="mt-1 text-xs text-muted-foreground truncate">{refund.reason}</p>}
                      </div>
                      <span className="text-base font-bold text-red-600 sm:text-end">{fmt(-Number(refund.amount))}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Payment Methods */}
          <div className="bg-card rounded-xl border border-border dark:border-border p-4 mt-4">
            <div className="flex items-center gap-2 mb-4">
              <Wallet size={16} className="text-muted-foreground" />
              <h2 className="font-semibold text-foreground">{t('paymentMethods')}</h2>
            </div>
            {paymentMethods.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">{t('noPaymentsYet')}</p>
            ) : (
              <div className="space-y-3">
                {paymentMethods.map((pm) => {
                  const meta = PAYMENT_METHODS.find((m) => m.key === pm.method);
                  const Icon = meta?.icon ?? Wallet;
                  const label = meta ? tPos(BUILT_IN_PAYMENT_KEYS[meta.key]) : pm.method === 'wallet' ? tPos('methodWallet') : String(pm.method || tCommon('unknown'));
                  const percent = paymentMethodsTotal > 0
                    ? Math.max(0, Math.min(100, Math.round((Number(pm.total) / paymentMethodsTotal) * 100)))
                    : 0;
                  return (
                    <div key={pm.method ?? 'unknown'}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <Icon size={14} className="text-muted-foreground" />
                          <span className="text-sm font-medium text-foreground">{label}</span>
                        </div>
                        <span className="text-sm font-semibold text-foreground">{fmt(Number(pm.total))}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-brand rounded-full" style={{ width: `${percent}%` }} />
                        </div>
                        <span className="text-xs text-muted-foreground shrink-0">
                          {t('paymentMethodCount', { count: pm.count, percent })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Business Patterns */}
          <div className="bg-card rounded-xl border border-border dark:border-border p-4 mt-4">
            <div className="flex items-center gap-2 mb-1">
              <BarChart3 size={16} className="text-muted-foreground" />
              <h2 className="font-semibold text-foreground">{t('businessPatterns')}</h2>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              {t('businessPatternsHint', { days: insights?.windowDays ?? 30 })}
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t('busiestHour')}</p>
                <p className="text-lg font-bold text-foreground">
                  {insights?.busiestHour ? formatHourLabel(insights.busiestHour.hour, locale) : t('notEnoughData')}
                </p>
                {insights?.busiestHour && (
                  <p className="text-xs text-muted-foreground">{t('ordersCount', { count: insights.busiestHour.orderCount })}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t('idlestHour')}</p>
                <p className="text-lg font-bold text-foreground">
                  {insights?.idlestHour ? formatHourLabel(insights.idlestHour.hour, locale) : t('notEnoughData')}
                </p>
                {insights?.idlestHour && (
                  <p className="text-xs text-muted-foreground">{t('ordersCount', { count: insights.idlestHour.orderCount })}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t('busiestDay')}</p>
                <p className="text-lg font-bold text-foreground">
                  {insights?.busiestDayOfWeek ? formatWeekdayLabel(insights.busiestDayOfWeek.dayIndex, locale) : t('notEnoughData')}
                </p>
                {insights?.busiestDayOfWeek && (
                  <p className="text-xs text-muted-foreground">{t('ordersCount', { count: insights.busiestDayOfWeek.orderCount })}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">{t('idlestDay')}</p>
                <p className="text-lg font-bold text-foreground">
                  {insights?.idlestDayOfWeek ? formatWeekdayLabel(insights.idlestDayOfWeek.dayIndex, locale) : t('notEnoughData')}
                </p>
                {insights?.idlestDayOfWeek && (
                  <p className="text-xs text-muted-foreground">{t('ordersCount', { count: insights.idlestDayOfWeek.orderCount })}</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
