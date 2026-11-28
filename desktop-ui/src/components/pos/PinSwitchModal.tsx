'use client';

import { useState } from 'react';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { KeyRound, X } from 'lucide-react';

export function PinSwitchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, pinLogin } = useAuthStore();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) return toast.error('Enter a 4-6 digit PIN');
    setLoading(true);
    try {
      await pinLogin(pin);
      toast.success('Switched operator');
      setPin('');
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Invalid PIN');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-sm shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <KeyRound size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Switch Operator (PIN)</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-sm text-muted-foreground">
            Current: <span className="font-semibold text-foreground">{user?.name} ({user?.role})</span>
          </p>
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="Enter 4-6 digit staff PIN"
            className="w-full px-4 py-3 text-center text-xl tracking-widest border rounded-xl bg-background"
            autoFocus
          />
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Switching...' : 'Switch Operator'}
          </Button>
        </form>
      </div>
    </div>
  );
}
