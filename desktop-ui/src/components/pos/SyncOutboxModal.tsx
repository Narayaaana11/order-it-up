'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { RefreshCw, Trash2, X } from 'lucide-react';

export function SyncOutboxModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [events, setEvents] = useState<any[]>([]);

  const loadSyncOutbox = async () => {
    try {
      const { data } = await api.get('/system/sync-outbox');
      setEvents(data.events || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadSyncOutbox();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <RefreshCw size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Cloud Sync Outbox</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-2">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">Cloud sync outbox is clean (0 pending/failed events).</p>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between p-3 rounded-xl border text-xs gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{ev.event_type} · {ev.status} (attempts: {ev.attempts})</p>
                  {ev.last_error && <p className="text-red-500 truncate">{ev.last_error}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button type="button" size="sm" variant="outline" onClick={async () => { await api.post(`/system/sync-outbox/${ev.id}/retry`); await loadSyncOutbox(); }}>
                    Retry
                  </Button>
                  <button type="button" onClick={async () => { await api.delete(`/system/sync-outbox/${ev.id}`); await loadSyncOutbox(); }} className="p-1.5 text-red-500 hover:text-red-700">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
