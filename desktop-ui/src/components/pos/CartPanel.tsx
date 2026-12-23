'use client';

import {
  ShoppingCart, UtensilsCrossed, Package, Truck, Globe,
  Plus, Minus, Trash2, Pause, MapPin, SquarePen,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { useCartStore } from '@/store/cart';
import { useHeldOrdersStore } from '@/store/held-orders';
import { useAuthStore } from '@/store/auth';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useTranslations } from 'use-intl';
import toast from 'react-hot-toast';
import type { Table, Order, OrderItem, CartItem } from '@/lib/types';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';

interface Props {
  tables: Table[];
  currency: string;
  submitting: boolean;
  onPlaceOrder: () => void;
  onShowTablePicker: () => void;
  enableHold?: boolean;
  onEditItem?: (item: CartItem) => void;
  variant?: 'sidebar' | 'drawer';
  existingOrder?: Order | null;
}

const orderTypeIcons = {
  dine_in: UtensilsCrossed,
  takeaway: Package,
  delivery: Truck,
  online: Globe,
};

export default function CartPanel({ tables, submitting, onPlaceOrder, onEditItem, variant = 'sidebar', existingOrder, enableHold = true }: Props) {
  const cart = useCartStore();
  const heldOrders = useHeldOrdersStore();
  const { currentTenant } = useAuthStore();
  const billingType = usePosSettingsStore((s) => s.billingType);
  const t = useTranslations('pos');
  const tCommon = useTranslations('common');
  const isRestaurant = (currentTenant?.business_type ?? 'restaurant') === 'restaurant';
  const fmt = useFormatCurrency();
  const canHold = enableHold && isRestaurant && cart.orderType === 'dine_in' && cart.tableId && cart.items.length > 0 && billingType === 'postpaid';

  const handleHold = async () => {
    if (!cart.tableId) {
      toast.error(t('selectTableFirst'));
      return;
    }
    if (cart.items.length === 0) {
      toast.error(t('cartEmpty'));
      return;
    }
    const tableName = tables.find((t) => t.id === cart.tableId)?.name || cart.tableId;
    try {
      await heldOrders.holdOrder(cart.tableId, cart.items, cart.customerId, cart.guestCount, cart.orderNotes);
      cart.clearCart();
      toast.success(t('orderHeldFor', { table: tableName }));
    } catch {
      toast.error(t('holdOrderFailed'));
    }
  };

  const isDrawer = variant === 'drawer';

  return (
    <div className={
      isDrawer
        ? 'flex flex-col w-full'
        : 'w-full h-full min-h-0 overflow-hidden bg-card rounded-xl border border-border dark:border-border flex flex-col shadow-sm'
    }>
      {/* Top Action & Summary Header (Place Order pinned on top) */}
      <div className="p-3 border-b border-border dark:border-border space-y-2.5 bg-muted/20 shrink-0">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {t('items')}: <span className="font-semibold text-foreground tabular-nums">{cart.itemCount()}</span>
          </span>
          <span className="font-bold text-base text-brand tabular-nums">
            {fmt(
              cart.orderType === 'online' && cart.tabletTotal.trim() !== '' && Number.isFinite(Number(cart.tabletTotal))
                ? Number(cart.tabletTotal)
                : cart.subtotal() + (cart.orderType === 'online' ? (cart.packagingCharge || 0) : 0)
            )}
          </span>
        </div>

        <div className="flex gap-2">
          {canHold && (
            <Button variant="outline" onClick={handleHold} size="sm" className="flex-1">
              <Pause size={14} className="me-1" /> {t('holdButton')}
            </Button>
          )}
          <Button
            onClick={onPlaceOrder}
            disabled={submitting || cart.items.length === 0}
            className="flex-1 bg-brand hover:bg-brand-hover text-white"
            size="default"
          >
            {submitting ? t('placing') : t('placeOrderButton')}
          </Button>
        </div>

        {cart.orderType === 'dine_in' && (
          <div className="flex items-center justify-between rounded-lg border border-border bg-card px-2.5 py-1.5 shadow-xs">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users size={14} /><span>{t('pax')}</span></div>
            <div className="flex items-center gap-1.5">
              <button type="button" aria-label={t('decreasePax')} onClick={() => cart.setGuestCount(Math.max(1, cart.guestCount - 1))} className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground transition-colors touch-manipulation"><Minus size={14} /></button>
              <input aria-label={t('pax')} inputMode="numeric" type="number" min="1" max="99" value={cart.guestCount} onChange={(e) => cart.setGuestCount(Math.min(99, Math.max(1, Number(e.target.value) || 1)))} className="w-8 text-center text-sm font-semibold border-0 outline-none bg-transparent tabular-nums" />
              <button type="button" aria-label={t('increasePax')} onClick={() => cart.setGuestCount(Math.min(99, cart.guestCount + 1))} className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground transition-colors touch-manipulation"><Plus size={14} /></button>
            </div>
          </div>
        )}

        {/* Delivery address — shown inline when delivery is selected */}
        {cart.orderType === 'delivery' && (
          <div className="flex items-center gap-2">
            <MapPin size={14} className="text-gray-400 shrink-0" />
            <input
              type="text"
              value={cart.deliveryAddress}
              onChange={(e) => cart.setDeliveryAddress(e.target.value)}
              placeholder={t('deliveryAddress')}
              className="flex-1 h-9 px-2.5 py-1.5 text-xs border border-border bg-card rounded-lg focus:ring-2 focus:ring-brand focus:border-brand outline-none"
            />
          </div>
        )}

        {/* Online platform + external order id + packaging/tablet total — shown inline when online is selected */}
        {cart.orderType === 'online' && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Globe size={14} className="text-gray-400 shrink-0" />
              <AppSelect
                aria-label={t('onlinePlatformPlaceholder')}
                value={cart.onlinePlatform}
                onValueChange={(val) => cart.setOnlinePlatform(val)}
                className="flex-1 h-9 text-xs"
                options={[
                  { value: '', label: t('onlinePlatformPlaceholder') },
                  { value: 'swiggy', label: 'Swiggy' },
                  { value: 'zomato', label: 'Zomato' },
                  { value: 'ownly', label: 'Ownly' },
                  { value: 'toing', label: 'Toing' },
                  { value: 'magicpin', label: 'Magicpin' },
                  { value: 'ondc', label: 'ONDC' },
                  { value: 'eatsure', label: 'EatSure' },
                  { value: 'ubereats', label: 'Uber Eats' },
                ]}
              />
            </div>
            <input
              type="text"
              value={cart.externalOrderId}
              onChange={(e) => cart.setExternalOrderId(e.target.value)}
              placeholder={t('externalOrderIdPlaceholder')}
              className="flex-1 h-9 px-2.5 py-1.5 text-xs border border-border bg-card rounded-lg focus:ring-2 focus:ring-brand focus:border-brand outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                min="0"
                step="any"
                value={cart.packagingCharge ? String(cart.packagingCharge) : ''}
                onChange={(e) => cart.setPackagingCharge(Math.max(0, Number(e.target.value) || 0))}
                placeholder={t('packagingChargePlaceholder')}
                aria-label={t('packagingChargePlaceholder')}
                className="h-8 px-2 text-xs border border-border bg-card rounded-lg focus:ring-2 focus:ring-brand focus:border-brand outline-none tabular-nums"
              />
              <input
                type="number"
                min="0"
                step="any"
                value={cart.tabletTotal}
                onChange={(e) => cart.setTabletTotal(e.target.value)}
                placeholder={t('tabletTotalPlaceholder')}
                aria-label={t('tabletTotalPlaceholder')}
                className="h-8 px-2 text-xs border border-border bg-card rounded-lg focus:ring-2 focus:ring-brand focus:border-brand outline-none tabular-nums"
              />
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none px-0.5">
              <input
                type="checkbox"
                checked={cart.stayInOnlineMode}
                onChange={(e) => cart.setStayInOnlineMode(e.target.checked)}
                className="rounded border-border text-brand focus:ring-brand"
              />
              <span>{t('stayInOnlinePunchMode')}</span>
            </label>
          </div>
        )}
      </div>

      {/* Cart Items */}
      <div className={isDrawer ? 'overflow-y-auto p-3 max-h-[40vh]' : 'flex-1 min-h-0 overflow-y-auto p-3'}>
        {/* Previously ordered items (add-items mode) */}
        {existingOrder && existingOrder.items && existingOrder.items.filter((i: OrderItem) => i.status !== 'cancelled').length > 0 && (
          <div className="mb-2.5 pb-2.5 border-b border-dashed border-border">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{t('alreadyOrdered')}</p>
            <div className="space-y-1">
              {existingOrder.items.filter((i: OrderItem) => i.status !== 'cancelled').map((item: OrderItem) => (
                <div key={item.id} className="flex justify-between items-center">
                  <span className="text-xs text-muted-foreground">{item.quantity}× {item.product_name}</span>
                  <span className="text-xs text-gray-400">{fmt(Number(item.total))}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {cart.items.length === 0 ? (
          <div className={`flex flex-col items-center justify-center text-gray-400 ${existingOrder ? 'py-4' : isDrawer ? 'py-8' : 'h-full'}`}>
            <ShoppingCart size={existingOrder ? 24 : 36} />
            <p className="mt-2 text-sm">{existingOrder ? t('addNewItemsAbove') : t('cartEmpty')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {cart.items.map((item) => (
              <div key={item.id} className="border-b border-border/60 pb-2 last:border-b-0 last:pb-0">
                <div className="flex items-start gap-2">
                  <p className="min-w-0 flex-1 break-words text-sm font-medium leading-snug text-foreground">
                    {item.product.name}
                  </p>
                  <button
                    onClick={() => cart.removeItem(item.id)}
                    className="h-6 w-6 inline-flex items-center justify-center shrink-0 rounded-full text-gray-300 transition-colors hover:bg-red-50 hover:text-red-500 active:bg-red-50"
                    aria-label={t('remove')}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="min-w-0">
                  {item.addons.length > 0 && (
                    <div className="mt-0.5">
                      {item.addons.map((a) => (
                        <p key={a.id} className="break-words text-xs text-gray-400">
                          + {a.name}{(a.quantity || 1) > 1 ? ` ×${a.quantity}` : ''} {Number(a.price) > 0 && `(${fmt(Number(a.price) * (a.quantity || 1))})`}
                        </p>
                      ))}
                    </div>
                  )}
                  {item.special_instructions && (
                    <p className="text-xs text-gray-400 italic mt-0.5 break-words">{item.special_instructions}</p>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted-foreground tabular-nums">
                    {fmt(Number(item.product.price))}
                  </p>
                  <div className="flex items-center gap-1">
                    {onEditItem && (
                      <button
                        onClick={() => onEditItem(item)}
                        className="h-7 px-2 inline-flex items-center shrink-0 gap-1 rounded-full bg-amber-100 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-200 active:bg-amber-200"
                      >
                        <SquarePen size={11} />
                        {tCommon('edit')}
                      </button>
                    )}
                    <button
                      onClick={() => cart.updateQuantity(item.id, item.quantity - 1)}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-muted transition-colors hover:bg-muted/70 active:bg-muted/70"
                      aria-label={t('remove')}
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-5 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                    <button
                      onClick={() => cart.updateQuantity(item.id, item.quantity + 1)}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-muted transition-colors hover:bg-muted/70 active:bg-muted/70"
                      aria-label={t('addItems')}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Compact Order Notes Footer */}
      {cart.items.length > 0 && (
        <div className="p-2.5 border-t border-border dark:border-border shrink-0">
          <textarea
            value={cart.orderNotes}
            onChange={(e) => cart.setOrderNotes(e.target.value.slice(0, 200))}
            placeholder={t('orderNotesPlaceholder')}
            rows={1}
            maxLength={200}
            className="w-full min-h-9 px-2.5 py-1.5 text-xs border border-border bg-card rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>
      )}
    </div>
  );
}
