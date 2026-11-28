'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { Building2, X } from 'lucide-react';

export function HouseAccountsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [limit, setLimit] = useState('5000');

  const loadAccounts = async () => {
    try {
      const { data } = await api.get('/house-accounts');
      setAccounts(data.house_accounts || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadAccounts();
  }, [open]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error('Account name is required');
    try {
      await api.post('/house-accounts', { name: name.trim(), phone: phone.trim() || undefined, credit_limit_cents: Math.round((Number(limit) || 0) * 100) });
      toast.success('House account created');
      setName('');
      setPhone('');
      await loadAccounts();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to create house account');
    }
  };

  const handleSettle = async (id: string) => {
    const raw = window.prompt('Enter payment amount:');
    const cents = Math.round((Number(raw) || 0) * 100);
    if (cents <= 0) return;
    try {
      await api.post(`/house-accounts/${id}/payment`, { amount_cents: cents });
      toast.success('Payment recorded');
      await loadAccounts();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to record payment');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Building2 size={18} className="text-brand" />
            <h2 className="font-bold text-lg">House Accounts</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <form onSubmit={handleCreate} className="flex flex-wrap gap-2 p-3 rounded-xl border">
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company / Account Name" className="flex-1 min-w-[160px] px-3 py-2 border rounded-lg text-sm bg-background" />
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="w-32 px-3 py-2 border rounded-lg text-sm bg-background" />
            <input type="number" min="0" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="Credit Limit" className="w-28 px-3 py-2 border rounded-lg text-sm bg-background" />
            <Button type="submit" size="sm">Create</Button>
          </form>
          <div className="space-y-2">
            {accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between p-3 rounded-xl border text-sm">
                <div>
                  <p className="font-semibold">{a.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Balance: {(Number(a.current_balance_cents) / 100).toFixed(2)} / Limit: {(Number(a.credit_limit_cents) / 100).toFixed(2)}
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => handleSettle(a.id)}>Record Payment</Button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
