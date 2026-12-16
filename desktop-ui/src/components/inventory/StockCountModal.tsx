'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import toast from 'react-hot-toast';
import { Scale, X } from 'lucide-react';

export function StockCountModal({ open, onClose, ingredients, onRecorded }: { open: boolean; onClose: () => void; ingredients: { id: string; name: string; unit: string; current_stock: number }[]; onRecorded?: () => void }) {
  const [ingredientId, setIngredientId] = useState('');
  const [countedQty, setCountedQty] = useState('');
  const [notes, setNotes] = useState('');
  const [counts, setCounts] = useState<any[]>([]);

  const loadCounts = async () => {
    try {
      const { data } = await api.get('/inventory/stock-counts');
      setCounts(data.stock_counts || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadCounts();
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingredientId) return toast.error('Select an ingredient');
    const qty = Number(countedQty);
    if (!Number.isFinite(qty) || qty < 0) return toast.error('Enter valid counted quantity');
    try {
      await api.post('/inventory/stock-counts', { ingredient_id: ingredientId, counted_qty: qty, notes: notes.trim() || undefined });
      toast.success('Physical stock count recorded');
      setCountedQty('');
      setNotes('');
      await loadCounts();
      onRecorded?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to record stock count');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Scale size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Physical Stock Count & Variance</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <form onSubmit={handleSubmit} className="space-y-3 p-3 rounded-xl border">
            <AppSelect
              value={ingredientId}
              onValueChange={setIngredientId}
              className="w-full"
              options={[
                { value: '', label: 'Select ingredient...' },
                ...ingredients.map((i) => ({
                  value: i.id,
                  label: `${i.name} (System: ${i.current_stock} ${i.unit})`,
                })),
              ]}
            />
            <div className="flex gap-2">
              <input type="number" min="0" step="0.01" value={countedQty} onChange={(e) => setCountedQty(e.target.value)} placeholder="Counted qty" className="w-36 px-3 py-2 border rounded-lg text-sm bg-background" />
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" className="flex-1 px-3 py-2 border rounded-lg text-sm bg-background" />
              <Button type="submit" size="sm">Record</Button>
            </div>
          </form>
          <div className="space-y-2">
            {counts.slice(0, 20).map((c) => (
              <div key={c.id} className="flex items-center justify-between p-2.5 rounded-lg border text-xs">
                <div>
                  <p className="font-semibold">{c.ingredient_name || c.ingredient_id}</p>
                  <p className="text-muted-foreground">System: {c.system_qty} · Counted: {c.counted_qty}</p>
                </div>
                <span className={`font-bold ${Number(c.variance_qty) < 0 ? 'text-red-500' : 'text-emerald-600'}`}>
                  {Number(c.variance_qty) > 0 ? `+${c.variance_qty}` : c.variance_qty} {c.ingredient_unit || ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
