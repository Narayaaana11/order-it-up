'use client';

import { Banknote, Percent } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslations } from 'use-intl';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { getDiscountInputStep } from '@/lib/currency-input';
import { isDiscountTypeAllowed, type DiscountMode, type DiscountType } from '@/lib/discount-settings';
import type { Order } from '@/lib/types';

export interface DiscountModalState {
  order: Order;
  type: DiscountType;
  value: number;
  reason: string;
}

interface Props {
  discountModal: DiscountModalState;
  discountMode: DiscountMode;
  discountRequiresApproval: boolean;
  discountPin: string;
  currency: string;
  maxDecimals: number;
  formatInput: (v: number) => string;
  normalizedDiscountValue: number;
  onUpdate: (patch: Partial<DiscountModalState>) => void;
  onChangePin: (pin: string) => void;
  onCancel: () => void;
  onApply: () => void;
}

export function OrderDiscountModal({
  discountModal,
  discountMode,
  discountRequiresApproval,
  discountPin,
  currency,
  maxDecimals,
  formatInput,
  normalizedDiscountValue,
  onUpdate,
  onChangePin,
  onCancel,
  onApply,
}: Props) {
  const tOrders = useTranslations('orders');
  const tCommon = useTranslations('common');
  const fmt = useFormatCurrency();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-card rounded-xl shadow-xl p-6 w-full max-w-sm mx-4">
        <h2 className="text-lg font-bold text-foreground mb-4">{tOrders('applyDiscountTitle', { number: discountModal.order.order_number })}</h2>

        <div className="space-y-4">
          <div className="flex rounded-lg overflow-hidden border border-border">
            {isDiscountTypeAllowed(discountMode, 'percentage') && (
              <button
                onClick={() => onUpdate({ type: 'percentage', value: 0 })}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium transition-colors ${
                  discountModal.type === 'percentage' ? 'bg-purple-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted'
                }`}
              >
                <Percent size={14} />
                {tCommon('percentage')}
              </button>
            )}
            {isDiscountTypeAllowed(discountMode, 'amount') && (
              <button
                onClick={() => onUpdate({ type: 'amount', value: 0 })}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-sm font-medium transition-colors ${
                  discountModal.type === 'amount' ? 'bg-purple-600 text-white' : 'bg-muted text-muted-foreground hover:bg-muted'
                }`}
              >
                <Banknote size={14} />
                {tCommon('amount')}
              </button>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              {discountModal.type === 'percentage' ? tOrders('discountPercentageLabel') : tOrders('discountAmountLabel')}
            </label>
            <div className="relative">
              <span className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">
                {discountModal.type === 'percentage' ? '%' : currency}
              </span>
              <input
                type="number"
                min={0}
                max={discountModal.type === 'percentage' ? 100 : Number(discountModal.order.total)}
                step={getDiscountInputStep(maxDecimals, discountModal.type)}
                value={discountModal.value || ''}
                onChange={(e) => onUpdate({ value: Number(e.target.value) })}
                placeholder={discountModal.type === 'percentage' ? '0' : formatInput(0)}
                className="w-full ps-8 pe-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{tCommon('reasonOptional')}</label>
            <input
              type="text"
              value={discountModal.reason}
              onChange={(e) => onUpdate({ reason: e.target.value })}
              placeholder={tOrders('discountReason')}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
            />
          </div>

          <div className="bg-muted rounded-lg p-3 space-y-1.5">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{tCommon('subtotal')}</span>
              <span className="text-foreground">{fmt(Number(discountModal.order.subtotal))}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">{tCommon('tax')}</span>
              <span className="text-foreground">{fmt(Number(discountModal.order.tax_amount || 0))}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-purple-600">
                {tCommon('discount')}
                {discountModal.type === 'percentage' && discountModal.value > 0 && (
                  <span className="text-gray-400 ms-1">{tOrders('percentOnSubtotal', { value: discountModal.value })}</span>
                )}
              </span>
              <span className="text-purple-600">
                -{fmt(
                  discountModal.type === 'percentage'
                    ? Number(discountModal.order.subtotal) * discountModal.value / 100
                    : normalizedDiscountValue
                )}
              </span>
            </div>
            <div className="border-t border-border pt-1.5 flex justify-between text-sm font-bold">
              <span className="text-foreground">{tOrders('newTotal')}</span>
              <span className="text-foreground">
                {fmt(
                  discountModal.type === 'percentage'
                    ? Number(discountModal.order.subtotal) * (1 - discountModal.value / 100) + Number(discountModal.order.tax_amount || 0)
                    : Number(discountModal.order.subtotal) - normalizedDiscountValue + Number(discountModal.order.tax_amount || 0)
                )}
              </span>
            </div>
          </div>
        </div>

        {discountRequiresApproval && discountModal.value > 0 && (
          <div className="mt-4">
            <label className="block text-sm font-medium text-foreground mb-1">{tOrders('managerPinLabel')}</label>
            <input
              type="password"
              value={discountPin}
              onChange={(e) => onChangePin(e.target.value)}
              placeholder={tOrders('managerPin')}
              maxLength={6}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 mt-6">
          <Button variant="outline" size="sm" onClick={onCancel}>{tCommon('cancel')}</Button>
          <Button
            size="sm"
            onClick={onApply}
            disabled={discountModal.value <= 0}
            className="bg-purple-600 hover:bg-purple-700 text-white"
          >
            <Percent size={14} className="me-1.5" />
            {tOrders('applyDiscount')}
          </Button>
        </div>
      </div>
    </div>
  );
}
