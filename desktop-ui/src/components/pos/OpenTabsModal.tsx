'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { Wine, X } from 'lucide-react';

export function OpenTabsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [openTabs, setOpenTabs] = useState<any[]>([]);

  const loadOpenTabs = async () => {
    try {
      const { data } = await api.get('/orders', { params: { open_tabs: '1' } });
      setOpenTabs(data.orders || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadOpenTabs();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Wine size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Open Bar Tabs</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-2">
          {openTabs.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No open bar tabs right now.</p>
          ) : (
            openTabs.map((o) => (
              <div key={o.id} className="flex items-center justify-between p-3 rounded-xl border">
                <div>
                  <p className="font-semibold text-sm">{o.tab_name} {o.tab_card_last4 ? `(•••• ${o.tab_card_last4})` : ''}</p>
                  <p className="text-xs text-muted-foreground">{o.order_number} · {o.status}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await api.patch(`/orders/${o.id}/rush`, { is_rush: !o.is_rush });
                      toast.success(o.is_rush ? 'Rush removed' : 'Marked as Rush');
                      await loadOpenTabs();
                    }}
                  >
                    {o.is_rush ? 'Un-Rush' : 'Rush'}
                  </Button>
                  <span className="font-bold text-sm">{Number(o.total || 0).toFixed(2)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
