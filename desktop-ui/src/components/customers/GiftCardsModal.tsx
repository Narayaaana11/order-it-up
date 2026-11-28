'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { CreditCard, X } from 'lucide-react';

export function GiftCardsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [cards, setCards] = useState<any[]>([]);
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('500');

  const loadCards = async () => {
    try {
      const { data } = await api.get('/gift-cards');
      setCards(data.gift_cards || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadCards();
  }, [open]);

  if (!open) return null;

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = Math.round((Number(amount) || 0) * 100);
    if (cents <= 0) return toast.error('Enter positive balance');
    try {
      await api.post('/gift-cards', { code: code.trim() || undefined, initial_balance_cents: cents });
      toast.success('Gift card issued');
      setCode('');
      await loadCards();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to issue gift card');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <CreditCard size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Gift Cards</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <form onSubmit={handleIssue} className="flex flex-wrap gap-2 p-3 rounded-xl border">
            <input type="text" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (optional, auto-generated)" className="flex-1 min-w-[180px] px-3 py-2 border rounded-lg text-sm bg-background" />
            <input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" className="w-28 px-3 py-2 border rounded-lg text-sm bg-background" />
            <Button type="submit" size="sm">Issue Card</Button>
          </form>
          <div className="space-y-2">
            {cards.map((c) => (
              <div key={c.id} className="flex items-center justify-between p-3 rounded-xl border text-sm">
                <div>
                  <p className="font-mono font-bold">{c.code}</p>
                  <p className="text-xs text-muted-foreground uppercase">{c.status}</p>
                </div>
                <span className="font-bold">{(Number(c.current_balance_cents) / 100).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
