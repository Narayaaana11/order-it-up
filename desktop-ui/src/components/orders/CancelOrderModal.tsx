'use client';

import { Button } from '@/components/ui/button';
import { Ltr } from '@/components/layout/Ltr';
import { useTranslations } from 'use-intl';
import type { Order } from '@/lib/types';

export interface CancelModalState {
  order: Order;
  reason: string;
  freeTable: boolean;
  overridePin: string;
}

interface Props {
  cancelModal: CancelModalState;
  cancellingOrderId: string | number | null;
  onUpdate: (patch: Partial<CancelModalState>) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function CancelOrderModal({ cancelModal, cancellingOrderId, onUpdate, onCancel, onConfirm }: Props) {
  const tOrders = useTranslations('orders');
  const tCommon = useTranslations('common');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-card rounded-xl shadow-xl p-6 w-full max-w-sm mx-4">
        <h2 className="text-lg font-bold text-foreground mb-4">{tOrders('cancel')} #<Ltr>{cancelModal.order.order_number}</Ltr></h2>

        <div className="space-y-4">
          <div>
            <label htmlFor="cancelReason" className="block text-sm font-medium text-foreground mb-1">
              {tCommon('reasonOptional')}
            </label>
            <input
              id="cancelReason"
              type="text"
              value={cancelModal.reason}
              onChange={(e) => onUpdate({ reason: e.target.value })}
              placeholder={tOrders('cancelReason')}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
            />
          </div>

          {cancelModal.order.type === 'dine_in' && cancelModal.order.table && (
            <div className="flex items-center gap-2">
              <input
                id="freeTable"
                type="checkbox"
                checked={cancelModal.freeTable}
                onChange={(e) => onUpdate({ freeTable: e.target.checked })}
                className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
              />
              <label htmlFor="freeTable" className="text-sm text-foreground">
                {tOrders('freeTable', { name: cancelModal.order.table.name })}
              </label>
            </div>
          )}

          {(cancelModal.order.status !== 'pending' || cancelModal.order.items?.some((i) => ['preparing', 'ready', 'served', 'completed'].includes(i.status))) && (
            <div>
              <label htmlFor="overridePin" className="block text-sm font-medium text-foreground mb-1">
                {tOrders('overridePinLabel')}
              </label>
              <input
                id="overridePin"
                type="password"
                value={cancelModal.overridePin}
                onChange={(e) => onUpdate({ overridePin: e.target.value })}
                placeholder={tOrders('managerPin')}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 mt-6">
          <Button variant="outline" size="sm" onClick={onCancel}>{tCommon('cancel')}</Button>
          <Button
            size="sm"
            onClick={onConfirm}
            disabled={cancellingOrderId === cancelModal.order.id}
            className="bg-red-600 hover:bg-red-700 text-white"
          >
            {cancellingOrderId === cancelModal.order.id ? tOrders('cancelling') : tOrders('confirmCancel')}
          </Button>
        </div>
      </div>
    </div>
  );
}
