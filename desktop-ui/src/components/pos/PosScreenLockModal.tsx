'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';

interface PosScreenLockModalProps {
  open: boolean;
  pinLogin: (pin: string) => Promise<void>;
  onUnlocked: () => void;
}

export function PosScreenLockModal({ open, pinLogin, onUnlocked }: PosScreenLockModalProps) {
  const [unlockPin, setUnlockPin] = useState('');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-background/95 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await pinLogin(unlockPin);
            setUnlockPin('');
            onUnlocked();
            toast.success('POS unlocked');
          } catch (err: any) {
            toast.error(err?.response?.data?.error || 'Invalid PIN');
          }
        }}
        className="bg-card border border-border rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-2xl text-center"
      >
        <h2 className="text-lg font-bold">POS Locked (Inactivity)</h2>
        <p className="text-xs text-muted-foreground">Enter your 4-6 digit staff PIN to resume</p>
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={unlockPin}
          onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, ''))}
          placeholder="PIN"
          className="w-full px-4 py-3 text-center text-xl tracking-widest border rounded-xl bg-background"
          autoFocus
        />
        <button type="submit" className="w-full py-2.5 rounded-xl bg-brand text-white font-semibold text-sm">
          Unlock POS
        </button>
      </form>
    </div>
  );
}
