'use client';

import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface AdjustStockFormState {
  adjustment_type: 'increase' | 'decrease' | 'set';
  quantity: number;
  reason: string;
}

interface Props {
  ingredient: { id: string; name: string; unit: string; current_stock: number };
  form: AdjustStockFormState;
  onChange: (form: AdjustStockFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function StockAdjustmentModal({ ingredient, form, onChange, onClose, onSubmit }: Props) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <div>
            <h3 className="font-bold text-base">Adjust Stock Level</h3>
            <p className="text-xs text-muted-foreground">{ingredient.name}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Adjustment Mode</label>
            <div className="grid grid-cols-3 gap-1 bg-muted p-1 rounded-xl">
              <button
                type="button"
                onClick={() => onChange({ ...form, adjustment_type: 'increase' })}
                className={`py-1.5 rounded-lg font-medium transition-all ${
                  form.adjustment_type === 'increase' ? 'bg-background text-emerald-500 shadow-sm' : 'text-muted-foreground'
                }`}
              >
                + Add Stock
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...form, adjustment_type: 'decrease' })}
                className={`py-1.5 rounded-lg font-medium transition-all ${
                  form.adjustment_type === 'decrease' ? 'bg-background text-red-500 shadow-sm' : 'text-muted-foreground'
                }`}
              >
                - Reduce
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...form, adjustment_type: 'set' })}
                className={`py-1.5 rounded-lg font-medium transition-all ${
                  form.adjustment_type === 'set' ? 'bg-background text-blue-500 shadow-sm' : 'text-muted-foreground'
                }`}
              >
                = Set Exact
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Quantity ({ingredient.unit})</label>
            <input
              type="number"
              step="any"
              required
              value={form.quantity}
              onChange={(e) => onChange({ ...form, quantity: Number(e.target.value) })}
              className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono text-sm focus:outline-none"
            />
            <p className="text-[10px] text-muted-foreground">
              Current Stock: {ingredient.current_stock} {ingredient.unit}
            </p>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Reason for Adjustment</label>
            <input
              type="text"
              value={form.reason}
              onChange={(e) => onChange({ ...form, reason: e.target.value })}
              placeholder="e.g. Vendor delivery, Spoilage, Physical audit"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit">Confirm Adjustment</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
