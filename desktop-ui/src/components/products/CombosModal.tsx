'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import toast from 'react-hot-toast';
import { Layers, Trash2, X } from 'lucide-react';
import type { Product } from '@/lib/types';

export function CombosModal({ open, onClose, products }: { open: boolean; onClose: () => void; products: Product[] }) {
  const [combos, setCombos] = useState<any[]>([]);
  const [parentId, setParentId] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [itemId, setItemId] = useState('');

  const loadCombos = async () => {
    try {
      const { data } = await api.get('/combos');
      setCombos(data.combos || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadCombos();
  }, [open]);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parentId || !name.trim() || !itemId) return toast.error('Select combo product, name, and included item');
    try {
      await api.post('/combos', { product_id: parentId, name: name.trim(), price: Number(price) || 0, items: [{ product_id: itemId, quantity: 1 }] });
      toast.success('Combo created');
      setName('');
      await loadCombos();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to create combo');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Layers size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Combos & Meal Deals</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl border">
            <AppSelect
              value={parentId}
              onValueChange={setParentId}
              className="w-full"
              options={[
                { value: '', label: 'Parent combo product...' },
                ...products.map((p) => ({ value: String(p.id), label: p.name })),
              ]}
            />
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Combo Name" className="px-3 py-2 border rounded-lg text-sm bg-background" />
            <AppSelect
              value={itemId}
              onValueChange={setItemId}
              className="w-full"
              options={[
                { value: '', label: 'Included item...' },
                ...products.map((p) => ({ value: String(p.id), label: p.name })),
              ]}
            />
            <div className="flex gap-2">
              <input type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Combo Price" className="flex-1 px-3 py-2 border rounded-lg text-sm bg-background" />
              <Button type="submit" size="sm">Create</Button>
            </div>
          </form>
          <div className="space-y-2">
            {combos.map((c) => (
              <div key={c.id} className="flex items-center justify-between p-3 rounded-xl border text-sm">
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-muted-foreground">Items: {(c.items || []).map((i: any) => `${i.quantity}× ${i.product_name}`).join(', ')}</p>
                </div>
                <button type="button" onClick={async () => { await api.delete(`/combos/${c.id}`); await loadCombos(); }} className="text-red-500 hover:text-red-700 p-1">
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
