'use client';

import { CheckCircle2, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';

export interface PoLineItem {
  ingredient_id: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
}

export interface PoFormState {
  vendor_id: string;
  invoice_number: string;
  invoice_date: string;
  paid_amount: number;
  payment_method: string;
  notes: string;
  items: PoLineItem[];
}

interface Props {
  form: PoFormState;
  vendors: { id: string; name: string }[];
  ingredients: { id: string; name: string; unit: string }[];
  onChange: (form: PoFormState) => void;
  onAddItem: () => void;
  onUpdateItem: (idx: number, patch: Partial<PoLineItem>) => void;
  onRemoveItem: (idx: number) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function NewPurchaseOrderModal({
  form,
  vendors,
  ingredients,
  onChange,
  onAddItem,
  onUpdateItem,
  onRemoveItem,
  onClose,
  onSubmit,
}: Props) {
  const formatCurrency = useFormatCurrency();
  const subtotal = form.items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0), 0);
  const tax = form.items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0) * ((Number(item.tax_rate) || 0) / 100), 0);
  const grandTotal = subtotal + tax;
  const balance = grandTotal - (Number(form.paid_amount) || 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-2xl p-6 shadow-xl space-y-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between pb-3 border-b border-border/40 shrink-0">
          <div>
            <h3 className="font-bold text-base">New Purchase Order & Goods Receipt (GRN)</h3>
            <p className="text-xs text-muted-foreground">Inward inventory stock will automatically update upon saving</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 text-xs overflow-y-auto pr-1 flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Vendor *</label>
              <select
                required
                value={form.vendor_id}
                onChange={(e) => onChange({ ...form, vendor_id: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
              >
                <option value="">Select Vendor...</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Supplier Invoice #</label>
              <input
                type="text"
                value={form.invoice_number}
                onChange={(e) => onChange({ ...form, invoice_number: e.target.value })}
                placeholder="e.g. INV-2026-904"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Invoice Date</label>
              <input
                type="date"
                required
                value={form.invoice_date}
                onChange={(e) => onChange({ ...form, invoice_date: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none font-mono"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between">
              <label className="font-bold text-foreground">Received Goods / Ingredients</label>
              <Button type="button" size="sm" variant="outline" onClick={onAddItem} className="h-7 text-xs gap-1">
                <Plus className="w-3.5 h-3.5" /> Add Line
              </Button>
            </div>

            {form.items.length === 0 ? (
              <p className="text-center py-4 text-muted-foreground border border-dashed border-border rounded-xl">
                No items added. Click &quot;Add Line&quot; to include received ingredients.
              </p>
            ) : (
              <div className="space-y-2">
                {form.items.map((item, idx) => {
                  const itemSubtotal = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
                  const itemTotal = itemSubtotal * (1 + (Number(item.tax_rate) || 0) / 100);
                  return (
                    <div key={idx} className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-muted/20 border border-border/40">
                      <select
                        value={item.ingredient_id}
                        onChange={(e) => onUpdateItem(idx, { ingredient_id: e.target.value })}
                        className="flex-1 min-w-[140px] bg-background border border-border rounded-lg px-2.5 py-1.5 focus:outline-none"
                      >
                        {ingredients.map((ing) => <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>)}
                      </select>
                      <div className="w-20">
                        <input type="number" step="any" value={item.quantity} onChange={(e) => onUpdateItem(idx, { quantity: Number(e.target.value) })} placeholder="Qty" className="w-full bg-background border border-border rounded-lg px-2 py-1.5 font-mono text-right focus:outline-none" />
                      </div>
                      <div className="w-24">
                        <input type="number" step="any" value={item.unit_price} onChange={(e) => onUpdateItem(idx, { unit_price: Number(e.target.value) })} placeholder="Price" className="w-full bg-background border border-border rounded-lg px-2 py-1.5 font-mono text-right focus:outline-none" />
                      </div>
                      <div className="w-20">
                        <input type="number" value={item.tax_rate} onChange={(e) => onUpdateItem(idx, { tax_rate: Number(e.target.value) })} placeholder="Tax %" className="w-full bg-background border border-border rounded-lg px-2 py-1.5 font-mono text-right focus:outline-none" />
                      </div>
                      <div className="w-20 text-right font-mono font-bold text-foreground">{formatCurrency(itemTotal)}</div>
                      <Button type="button" variant="ghost" size="sm" onClick={() => onRemoveItem(idx)} className="h-7 w-7 p-0 text-red-500 hover:text-red-600">
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-muted/30 border border-border/40 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="space-y-1">
                <label className="font-medium text-foreground">Paid Amount Now</label>
                <input type="number" step="any" value={form.paid_amount} onChange={(e) => onChange({ ...form, paid_amount: Number(e.target.value) })} placeholder="0" className="w-full bg-background border border-border rounded-xl px-3 py-1.5 font-mono focus:outline-none" />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-foreground">Payment Method</label>
                <select value={form.payment_method} onChange={(e) => onChange({ ...form, payment_method: e.target.value })} className="w-full bg-background border border-border rounded-xl px-3 py-1.5 focus:outline-none">
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer / NEFT</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5 text-right flex flex-col justify-end">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal:</span>
                <span className="font-mono">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Taxes:</span>
                <span className="font-mono">{formatCurrency(tax)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold border-t border-border/40 pt-1">
                <span>Grand Total:</span>
                <span className="font-mono text-foreground">{formatCurrency(grandTotal)}</span>
              </div>
              <div className="flex justify-between text-xs text-amber-500 font-medium">
                <span>Remaining Balance:</span>
                <span className="font-mono">{formatCurrency(Math.max(0, balance))}</span>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Notes / Memo</label>
            <input type="text" value={form.notes} onChange={(e) => onChange({ ...form, notes: e.target.value })} placeholder="e.g. Received batch #402, delivered via truck" className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none" />
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-border/40 shrink-0">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" className="gap-2 bg-brand hover:bg-brand-hover text-white shadow-xs">
              <CheckCircle2 className="w-4 h-4" /> Receive & Post GRN
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
