'use client';

import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';

export interface IngredientFormState {
  name: string;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  cost_per_unit: number;
}

interface Props {
  editing: boolean;
  form: IngredientFormState;
  onChange: (form: IngredientFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function IngredientFormModal({ editing, form, onChange, onClose, onSubmit }: Props) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <h3 className="font-bold text-base">{editing ? 'Edit Ingredient' : 'New Raw Ingredient'}</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Ingredient Name</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => onChange({ ...form, name: e.target.value })}
              placeholder="e.g., Cheddar Cheese, Brioche Bun, Espresso Beans"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Measurement Unit</label>
              <AppSelect
                value={form.unit}
                onValueChange={(val) => onChange({ ...form, unit: val })}
                className="w-full rounded-xl"
                options={[
                  { value: 'kg', label: 'Kilograms (kg)' },
                  { value: 'g', label: 'Grams (g)' },
                  { value: 'l', label: 'Liters (l)' },
                  { value: 'ml', label: 'Milliliters (ml)' },
                  { value: 'pcs', label: 'Pieces (pcs)' },
                  { value: 'box', label: 'Box / Pack' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Cost Per Unit</label>
              <input
                type="number"
                step="any"
                value={form.cost_per_unit}
                onChange={(e) => onChange({ ...form, cost_per_unit: Number(e.target.value) })}
                placeholder="e.g., 250"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono focus:outline-none"
              />
            </div>
          </div>

          {!editing && (
            <div className="space-y-1">
              <label className="font-medium text-foreground">Opening Initial Stock</label>
              <input
                type="number"
                step="any"
                value={form.current_stock}
                onChange={(e) => onChange({ ...form, current_stock: Number(e.target.value) })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono focus:outline-none"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="font-medium text-foreground">Minimum Stock Alert Threshold</label>
            <input
              type="number"
              step="any"
              value={form.minimum_stock}
              onChange={(e) => onChange({ ...form, minimum_stock: Number(e.target.value) })}
              className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono focus:outline-none"
            />
            <p className="text-[10px] text-muted-foreground">Pings when inventory falls below this quantity.</p>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Create Ingredient'}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
