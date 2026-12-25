'use client';

import { useEffect, useState } from 'react';
import PrinterStatus from './PrinterStatus';
import CustomerSearch from './CustomerSearch';
import { CashDrawerShiftModal } from './CashDrawerShiftModal';
import { PinSwitchModal } from './PinSwitchModal';
import { OpenTabsModal } from './OpenTabsModal';
import { SyncOutboxModal } from './SyncOutboxModal';
import { useCartStore } from '@/store/cart';
import { useAuthStore } from '@/store/auth';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useSubscriptionStore } from '@/store/subscription';
import { Maximize2, Minimize2, Search, UtensilsCrossed, Package, Truck, Globe, Vault, KeyRound, Wine, RefreshCw } from 'lucide-react';
import type { Table } from '@/lib/types';
import { useTranslations } from 'use-intl';
import { cn } from '@/lib/utils';

interface Props {
  tables: Table[];
  onShowTablePicker: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  search: string;
  setSearch: (s: string) => void;
  onSearchEnter: (search: string) => void;
}

const orderTypeIcons = {
  dine_in: UtensilsCrossed,
  takeaway: Package,
  delivery: Truck,
  online: Globe,
};

export default function PosTopbar({ tables, onShowTablePicker, fullscreen, onToggleFullscreen, search, setSearch, onSearchEnter }: Props) {
  const [showDrawer, setShowDrawer] = useState(false);
  const [showPinSwitch, setShowPinSwitch] = useState(false);
  const [showOpenTabs, setShowOpenTabs] = useState(false);
  const [showSyncOutbox, setShowSyncOutbox] = useState(false);
  const cart = useCartStore();
  const { currentTenant } = useAuthStore();
  const tablesRequired = usePosSettingsStore((s) => s.tablesRequired);
  const canUseDelivery = useSubscriptionStore((s) => s.hasFeature('deliveryDispatch'));
  const canUseAggregators = useSubscriptionStore((s) => s.hasFeature('onlineAggregators'));
  const t = useTranslations('pos');
  const isRestaurant = (currentTenant?.business_type ?? 'restaurant') === 'restaurant';

  useEffect(() => {
    if (cart.orderType === 'online' && !canUseAggregators) {
      cart.setOrderType(isRestaurant ? 'dine_in' : 'takeaway');
      cart.setOnlinePlatform('');
    } else if (cart.orderType === 'delivery' && !canUseDelivery) {
      cart.setOrderType(isRestaurant ? 'dine_in' : 'takeaway');
    }
  }, [canUseAggregators, canUseDelivery, cart, isRestaurant]);

  return (
    <div className="flex flex-wrap items-center gap-2 md:gap-3 border-b bg-card shrink-0 px-2.5 sm:px-4 py-2 shadow-sm z-10 relative">
      
      {/* Order Types + 1-Tap Zomato/Swiggy */}
      <div className="flex gap-1 bg-muted/60 p-1 rounded-xl shrink-0 overflow-x-auto hide-scrollbar max-w-full">
        {(['dine_in', 'takeaway', 'delivery', 'online'] as const)
          .filter((type) => {
            if (!isRestaurant && type === 'dine_in') return false;
            if (type === 'delivery' && !canUseDelivery) return false;
            if (type === 'online' && !canUseAggregators) return false;
            return true;
          })
          .map((type) => {
            const Icon = orderTypeIcons[type];
            const label = type === 'dine_in' ? t('orderTypeDineIn') : type === 'takeaway' ? t('orderTypeTakeaway') : type === 'delivery' ? t('orderTypeDelivery') : t('orderTypeOnline');
            const isQuickAggregator = cart.orderType === 'online' && (cart.onlinePlatform === 'zomato' || cart.onlinePlatform === 'swiggy');
            const isActive = cart.orderType === type && !(type === 'online' && isQuickAggregator);
            return (
              <button
                key={type}
                onClick={() => {
                  cart.setOrderType(type);
                  if (type === 'online' && (cart.onlinePlatform === 'zomato' || cart.onlinePlatform === 'swiggy')) {
                    cart.setOnlinePlatform('');
                  }
                }}
                aria-label={label}
                className={cn(
                  "touch-target flex items-center gap-1.5 px-2.5 md:px-3 rounded-lg text-sm font-medium transition-all shrink-0",
                  isActive
                    ? "bg-background text-brand shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                )}
              >
                <Icon size={16} />
                <span className="hidden xl:inline">{label}</span>
              </button>
            );
          })}
        {canUseAggregators && (
          <>
            <button
              type="button"
              onClick={() => {
                cart.setOrderType('online');
                cart.setOnlinePlatform('zomato');
              }}
              aria-label="Zomato"
              className={cn(
                "touch-target flex items-center gap-1.5 px-2.5 md:px-3 rounded-lg text-sm font-semibold transition-all shrink-0",
                cart.orderType === 'online' && cart.onlinePlatform === 'zomato'
                  ? "bg-[#cb202d] text-white shadow-sm"
                  : "text-[#cb202d] hover:bg-[#cb202d]/10"
              )}
            >
              <span>Zomato</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cart.setOrderType('online');
                cart.setOnlinePlatform('swiggy');
              }}
              aria-label="Swiggy"
              className={cn(
                "touch-target flex items-center gap-1.5 px-2.5 md:px-3 rounded-lg text-sm font-semibold transition-all shrink-0",
                cart.orderType === 'online' && cart.onlinePlatform === 'swiggy'
                  ? "bg-[#fc8019] text-white shadow-sm"
                  : "text-[#fc8019] hover:bg-[#fc8019]/10"
              )}
            >
              <span>Swiggy</span>
            </button>
          </>
        )}
      </div>

      {/* Search */}
      <div className="relative flex-1 min-w-[140px] sm:max-w-sm">
        <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSearchEnter(search);
          }}
          placeholder={t('searchProducts')}
          className="w-full ps-9 pe-4 py-2 bg-muted/50 border-transparent focus:bg-background border rounded-xl focus:border-brand focus:ring-2 focus:ring-brand/20 outline-none transition-all text-sm h-11"
        />
      </div>

      <div className="w-full sm:w-56 lg:w-72 shrink-0">
        <CustomerSearch variant="topbar" />
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-1.5 ms-auto">
        <button type="button" onClick={() => setShowDrawer(true)} className="touch-target shrink-0 rounded-lg border border-border bg-card px-2.5 text-muted-foreground hover:bg-muted h-10 flex items-center gap-1 text-xs font-semibold" title="Cash Drawer & Shift" aria-label="Cash Drawer & Shift">
          <Vault size={15} />
        </button>
        <button type="button" onClick={() => setShowPinSwitch(true)} className="touch-target shrink-0 rounded-lg border border-border bg-card px-2.5 text-muted-foreground hover:bg-muted h-10 flex items-center gap-1 text-xs font-semibold" title="Switch Operator (PIN)" aria-label="Switch Operator (PIN)">
          <KeyRound size={15} />
        </button>
        <button type="button" onClick={() => setShowOpenTabs(true)} className="touch-target shrink-0 rounded-lg border border-border bg-card px-2.5 text-muted-foreground hover:bg-muted h-10 flex items-center gap-1 text-xs font-semibold" title="Open Bar Tabs" aria-label="Open Bar Tabs">
          <Wine size={15} />
        </button>
        <button type="button" onClick={() => setShowSyncOutbox(true)} className="touch-target shrink-0 rounded-lg border border-border bg-card px-2.5 text-muted-foreground hover:bg-muted h-10 flex items-center gap-1 text-xs font-semibold" title="Cloud Sync Outbox" aria-label="Cloud Sync Outbox">
          <RefreshCw size={15} />
        </button>
        <PrinterStatus />
        <button
          type="button"
          onClick={onToggleFullscreen}
          className="touch-target hidden sm:inline-flex shrink-0 rounded-lg border border-border bg-card px-3 text-muted-foreground transition-colors hover:bg-muted active:bg-muted h-10"
          title={fullscreen ? t('exitFullscreen') : t('enterFullscreen')}
          aria-label={fullscreen ? t('exitFullscreen') : t('enterFullscreen')}
        >
          {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
      <CashDrawerShiftModal open={showDrawer} onClose={() => setShowDrawer(false)} />
      <PinSwitchModal open={showPinSwitch} onClose={() => setShowPinSwitch(false)} />
      <OpenTabsModal open={showOpenTabs} onClose={() => setShowOpenTabs(false)} />
      <SyncOutboxModal open={showSyncOutbox} onClose={() => setShowSyncOutbox(false)} />
    </div>
  );
}
