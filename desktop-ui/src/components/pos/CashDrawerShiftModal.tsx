'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X, Vault, ArrowDownCircle, ArrowUpCircle } from 'lucide-react';

export function CashDrawerShiftModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [session, setSession] = useState<any>(null);
  const [movements, setMovements] = useState<any[]>([]);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [moveType, setMoveType] = useState<'paid_in' | 'paid_out' | 'safe_drop'>('paid_out');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveReason, setMoveReason] = useState('');

  const loadSession = async () => {
    try {
      const { data } = await api.get('/cash-closures/sessions/current');
      setSession(data.session || null);
      setMovements(data.movements || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadSession();
  }, [open]);

  if (!open) return null;

  const handleOpenDrawer = async () => {
    try {
      await api.post('/printers/open-drawer', { reason: 'Manual POS drawer open' });
      toast.success('Cash drawer opened');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not open cash drawer');
    }
  };

  const handleOpenShift = async () => {
    try {
      const cents = Math.round((Number(openingFloat) || 0) * 100);
      await api.post('/cash-closures/sessions/open', { opening_float_cents: cents });
      toast.success('Shift drawer session opened');
      await loadSession();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not open shift');
    }
  };

  const handleMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = Math.round((Number(moveAmount) || 0) * 100);
    if (cents <= 0 || !moveReason.trim()) return toast.error('Enter valid amount and reason');
    try {
      await api.post('/cash-closures/movements', { type: moveType, amount_cents: cents, reason: moveReason.trim() });
      toast.success('Cash movement recorded');
      setMoveAmount('');
      setMoveReason('');
      await loadSession();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to record movement');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Vault size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Cash Drawer & Shift</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/50 border">
            <div>
              <p className="text-sm font-semibold">Hardware Cash Drawer</p>
              <p className="text-xs text-muted-foreground">Send ESC/POS pulse (Shortcut: F8)</p>
            </div>
            <Button type="button" onClick={handleOpenDrawer} variant="outline" size="sm">Open Drawer</Button>
          </div>
          {!session ? (
            <div className="p-4 rounded-xl border space-y-3">
              <p className="text-sm font-semibold">No Open Shift Drawer Session</p>
              <div className="flex gap-2">
                <input type="number" min="0" step="0.01" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} placeholder="Opening float" className="flex-1 px-3 py-2 border rounded-lg text-sm bg-background" />
                <Button type="button" onClick={handleOpenShift}>Open Shift</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-3 rounded-xl border bg-emerald-500/5 border-emerald-500/20 text-sm flex justify-between">
                <span>Active Shift Session</span>
                <span className="font-semibold">Float: {(Number(session.opening_float_cents || 0) / 100).toFixed(2)}</span>
              </div>
              <form onSubmit={handleMovement} className="space-y-2 p-3 rounded-xl border">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Paid-In / Paid-Out / Safe Drop</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['paid_out', 'paid_in', 'safe_drop'] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setMoveType(t)} className={`py-1.5 rounded-lg text-xs font-semibold border ${moveType === t ? 'bg-brand text-white border-brand' : 'bg-background'}`}>
                      {t === 'paid_out' ? 'Paid Out' : t === 'paid_in' ? 'Paid In' : 'Safe Drop'}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input type="number" min="0.01" step="0.01" value={moveAmount} onChange={(e) => setMoveAmount(e.target.value)} placeholder="Amount" className="w-28 px-3 py-2 border rounded-lg text-sm bg-background" />
                  <input type="text" value={moveReason} onChange={(e) => setMoveReason(e.target.value)} placeholder="Reason (e.g. Ice, Safe drop)" className="flex-1 px-3 py-2 border rounded-lg text-sm bg-background" />
                  <Button type="submit" size="sm">Record</Button>
                </div>
              </form>
              {movements.length > 0 && (
                <div className="space-y-1.5">
                  {movements.slice(0, 6).map((m) => (
                    <div key={m.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-muted/40">
                      <span className="flex items-center gap-1.5">
                        {m.type === 'paid_in' ? <ArrowDownCircle size={13} className="text-emerald-600" /> : <ArrowUpCircle size={13} className="text-amber-600" />}
                        <span className="font-medium">{m.reason}</span>
                      </span>
                      <span className="font-mono">{(Number(m.amount_cents) / 100).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
