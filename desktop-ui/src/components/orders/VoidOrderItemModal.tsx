'use client';

import { Button } from '@/components/ui/button';
import { useTranslations } from 'use-intl';

export interface VoidItemModalState {
  orderId: number;
  itemId: number;
  productName: string;
  overridePin: string;
}

interface Props {
  voidItemModal: VoidItemModalState;
  voidingItem: boolean;
  onChangePin: (pin: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function VoidOrderItemModal({ voidItemModal, voidingItem, onChangePin, onCancel, onConfirm }: Props) {
  const tOrders = useTranslations('orders');
  const tCommon = useTranslations('common');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-card rounded-xl shadow-xl p-6 w-full max-w-sm mx-4">
        <h2 className="text-lg font-bold text-foreground mb-1">{tOrders('voidItem')}</h2>
        <p className="text-sm text-muted-foreground mb-4">{tOrders('voidItemConfirm', { name: voidItemModal.productName })}</p>

        <div>
          <label htmlFor="voidOverridePin" className="block text-sm font-medium text-foreground mb-1">
            {tOrders('overridePinLabel')}
          </label>
          <input
            id="voidOverridePin"
            type="password"
            autoFocus
            value={voidItemModal.overridePin}
            onChange={(e) => onChangePin(e.target.value)}
            placeholder={tOrders('managerPin')}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
          />
        </div>

        <div className="flex justify-end gap-2 mt-6">
          <Button variant="outline" size="sm" onClick={onCancel}>{tCommon('cancel')}</Button>
          <Button
            size="sm"
            onClick={onConfirm}
            disabled={voidingItem || !voidItemModal.overridePin}
            className="bg-red-600 hover:bg-red-700 text-white"
          >
            {voidingItem ? tOrders('voidingItem') : tOrders('confirmVoidItem')}
          </Button>
        </div>
      </div>
    </div>
  );
}
