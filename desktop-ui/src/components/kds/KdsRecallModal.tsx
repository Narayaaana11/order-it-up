'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { History, RotateCcw, X } from 'lucide-react';

export function KdsRecallModal({ open, onClose, onRecalled }: { open: boolean; onClose: () => void; onRecalled?: () => void }) {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const loadCompleted = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/kds/completed', { params: { limit: 20 } });
      setOrders(data.orders || []);
    } catch {
      toast.error('Failed to load completed tickets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void loadCompleted();
  }, [open]);

  if (!open) return null;

  const handleRecallItem = async (itemId: number) => {
    try {
      await api.post(`/kds/items/${itemId}/recall`);
      toast.success('Item recalled to Ready');
      await loadCompleted();
      onRecalled?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not recall item');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <History size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Recall Completed Tickets</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-3">
          {loading ? (
            <p className="text-sm text-muted-foreground text-center py-8">Loading completed tickets...</p>
          ) : orders.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No recently completed tickets found.</p>
          ) : (
            orders.map((order) => (
              <div key={order.id} className="p-3 rounded-xl border space-y-2">
                <div className="flex items-center justify-between text-sm font-semibold">
                  <span>{order.order_number} {order.table_name ? `· Table ${order.table_name}` : ''}</span>
                  <span className="text-xs text-muted-foreground uppercase">{order.status}</span>
                </div>
                <div className="space-y-1">
                  {(order.items || []).map((item: any) => (
                    <div key={item.id} className="flex items-center justify-between text-xs bg-muted/40 px-2.5 py-1.5 rounded-lg">
                      <span>{item.quantity}× {item.product_name}</span>
                      {item.status === 'served' ? (
                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleRecallItem(item.id)}>
                          <RotateCcw size={12} className="me-1" /> Recall
                        </Button>
                      ) : (
                        <span className="text-muted-foreground uppercase">{item.status}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
