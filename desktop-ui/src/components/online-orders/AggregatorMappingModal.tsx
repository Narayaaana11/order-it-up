'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { Link2, Trash2, X } from 'lucide-react';

export function AggregatorMappingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [mappings, setMappings] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [platform, setPlatform] = useState<'swiggy' | 'zomato' | 'ownly' | 'toing' | 'magicpin' | 'ondc' | 'eatsure' | 'ubereats'>('swiggy');
  const [extId, setExtId] = useState('');
  const [extName, setExtName] = useState('');
  const [productId, setProductId] = useState('');

  const loadAll = async () => {
    try {
      const [mapRes, prodRes] = await Promise.all([api.get('/aggregators/mappings'), api.get('/products')]);
      setMappings(mapRes.data.mappings || []);
      setProducts(prodRes.data.products || prodRes.data.data || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadAll();
  }, [open]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extId.trim() || !productId) return toast.error('External item ID and local product are required');
    try {
      await api.post('/aggregators/mappings', {
        platform,
        external_item_id: extId.trim(),
        external_item_name: extName.trim() || undefined,
        product_id: productId,
      });
      toast.success('Aggregator item mapping saved');
      setExtId('');
      setExtName('');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to save mapping');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/aggregators/mappings/${id}`);
      await loadAll();
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Link2 size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Aggregator Item Mappings</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl border">
            <select value={platform} onChange={(e) => setPlatform(e.target.value as any)} className="px-3 py-2 border rounded-lg text-sm bg-background">
              <option value="swiggy">Swiggy</option>
              <option value="zomato">Zomato</option>
              <option value="ownly">Ownly</option>
              <option value="toing">Toing</option>
              <option value="magicpin">Magicpin</option>
              <option value="ondc">ONDC</option>
              <option value="eatsure">EatSure</option>
              <option value="ubereats">Uber Eats</option>
            </select>
            <input type="text" value={extId} onChange={(e) => setExtId(e.target.value)} placeholder="External Item ID" className="px-3 py-2 border rounded-lg text-sm bg-background" />
            <input type="text" value={extName} onChange={(e) => setExtName(e.target.value)} placeholder="External Item Name (optional)" className="px-3 py-2 border rounded-lg text-sm bg-background" />
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className="px-3 py-2 border rounded-lg text-sm bg-background">
              <option value="">Map to local product...</option>
              {products.map((p: any) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
            </select>
            <Button type="submit" size="sm" className="sm:col-span-2">Save Mapping</Button>
          </form>
          <div className="space-y-2">
            {mappings.map((m) => (
              <div key={m.id} className="flex items-center justify-between p-3 rounded-xl border text-sm">
                <div>
                  <p className="font-semibold uppercase text-xs text-brand">{m.platform} · {m.external_item_id}</p>
                  <p className="text-sm">{m.external_item_name || 'Item'} → <span className="font-semibold">{m.product_name || m.product_id}</span></p>
                </div>
                <button type="button" onClick={() => handleDelete(m.id)} className="text-red-500 hover:text-red-700 p-1">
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
