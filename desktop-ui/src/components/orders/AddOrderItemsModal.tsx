'use client';

import { Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Ltr } from '@/components/layout/Ltr';
import { useTranslations } from 'use-intl';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import type { Order, Product } from '@/lib/types';

export interface SelectedAddItem {
  product_id: string;
  product_name: string;
  unit_price?: number;
  quantity: number;
  special_instructions: string;
}

interface Props {
  order: Order;
  products: Product[];
  productSearch: string;
  selectedItems: SelectedAddItem[];
  addingItems: boolean;
  onSearchChange: (s: string) => void;
  onAddProduct: (p: Product) => void;
  onUpdateNotes: (productId: string, notes: string) => void;
  onUpdateQty: (productId: string, qty: number) => void;
  onRemove: (productId: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}

export function AddOrderItemsModal({
  order,
  products,
  productSearch,
  selectedItems,
  addingItems,
  onSearchChange,
  onAddProduct,
  onUpdateNotes,
  onUpdateQty,
  onRemove,
  onCancel,
  onSubmit,
}: Props) {
  const tOrders = useTranslations('orders');
  const tCommon = useTranslations('common');
  const fmt = useFormatCurrency();

  const filtered = products.filter((p) => !productSearch || p.name.toLowerCase().includes(productSearch.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-card rounded-xl shadow-xl p-6 w-full max-w-lg mx-4 max-h-[80vh] flex flex-col">
        <h2 className="text-lg font-bold text-foreground mb-4">{tOrders('addItems')} #<Ltr>{order.order_number}</Ltr></h2>

        <div className="relative mb-3">
          <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder={tOrders('searchMenu')}
            value={productSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full ps-9 pe-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
          />
        </div>

        <div className="flex-1 overflow-y-auto border border-border rounded-lg mb-3 max-h-48">
          {filtered.map((product: Product) => (
            <button
              key={product.id}
              onClick={() => onAddProduct(product)}
              className="w-full flex items-center justify-between px-3 py-2 hover:bg-green-50 text-start border-b border-gray-50 last:border-0 transition-colors"
            >
              <div>
                <span className="text-sm font-medium text-foreground">{product.name}</span>
                {product.price && <span className="text-xs text-muted-foreground ms-2">{fmt(Number(product.price))}</span>}
              </div>
              <Plus size={14} className="text-green-500" />
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="px-3 py-4 text-sm text-gray-400 text-center">{tOrders('noItemsFound')}</div>
          )}
        </div>

        {selectedItems.length > 0 && (
          <div className="space-y-2 mb-3">
            <p className="text-xs font-medium text-muted-foreground uppercase">{tOrders('selectedItems')}</p>
            {selectedItems.map((item) => (
              <div key={item.product_id} className="flex items-center gap-2 bg-muted rounded-lg p-2">
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-foreground truncate block">{item.product_name}</span>
                  <input
                    type="text"
                    placeholder={tOrders('notesOptional')}
                    value={item.special_instructions}
                    maxLength={100}
                    onChange={(e) => onUpdateNotes(item.product_id, e.target.value.slice(0, 100))}
                    className="w-full text-xs text-muted-foreground bg-transparent border-0 p-0 focus:outline-none placeholder:text-gray-300"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => onUpdateQty(item.product_id, item.quantity - 1)} className="w-6 h-6 rounded bg-gray-200 text-muted-foreground text-xs hover:bg-gray-300">-</button>
                  <span className="w-6 text-center text-sm font-medium">{item.quantity}</span>
                  <button onClick={() => onUpdateQty(item.product_id, item.quantity + 1)} className="w-6 h-6 rounded bg-gray-200 text-muted-foreground text-xs hover:bg-gray-300">+</button>
                </div>
                <button onClick={() => onRemove(item.product_id)} className="p-1 rounded hover:bg-red-50 text-red-400 hover:text-red-600">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button variant="outline" size="sm" onClick={onCancel}>{tCommon('cancel')}</Button>
          <Button
            size="sm"
            onClick={onSubmit}
            disabled={selectedItems.length === 0 || addingItems}
            className="bg-green-600 hover:bg-green-700 text-white"
          >
            <Plus size={14} className="me-1.5" />
            {addingItems ? tOrders('adding') : tOrders('addItemsCount', { count: selectedItems.length })}
          </Button>
        </div>
      </div>
    </div>
  );
}
