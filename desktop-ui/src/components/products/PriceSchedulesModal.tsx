'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { TimePicker } from '@/components/ui/time-picker';
import toast from 'react-hot-toast';
import { Clock, Trash2, X } from 'lucide-react';

export function PriceSchedulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [schedules, setSchedules] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [start, setStart] = useState('16:00');
  const [end, setEnd] = useState('19:00');
  const [discount, setDiscount] = useState('20');
  const [channel, setChannel] = useState('all');

  const loadSchedules = async () => {
    try {
      const { data } = await api.get('/pricing/schedules');
      setSchedules(data.schedules || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadSchedules();
  }, [open]);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.post('/pricing/schedules', { name: name.trim(), start_time: start, end_time: end, discount_percent: Number(discount) || 0, channel });
      toast.success('Price schedule created');
      setName('');
      await loadSchedules();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to create schedule');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Clock size={18} className="text-brand" />
            <h2 className="font-bold text-lg">Happy Hour & Daypart Pricing</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-5 max-h-[70vh] overflow-y-auto space-y-4">
          <form onSubmit={handleAdd} className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 rounded-xl border">
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (e.g. Happy Hour)" className="col-span-2 px-3 py-2 border rounded-lg text-sm bg-background" />
            <TimePicker value={start} onChange={setStart} aria-label="Start time" className="w-full" />
            <TimePicker value={end} onChange={setEnd} aria-label="End time" className="w-full" />
            <input type="number" min="1" max="100" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="% Off" className="px-3 py-2 border rounded-lg text-sm bg-background" />
            <AppSelect
              value={channel}
              onValueChange={setChannel}
              className="col-span-2 w-full"
              options={[
                { value: 'all', label: 'All Channels' },
                { value: 'dine_in', label: 'Dine-In' },
                { value: 'takeaway', label: 'Takeaway' },
                { value: 'delivery', label: 'Delivery' },
              ]}
            />
            <Button type="submit" size="sm" className="col-span-3">Add Schedule</Button>
          </form>
          <div className="space-y-2">
            {schedules.map((s) => (
              <div key={s.id} className="flex items-center justify-between p-3 rounded-xl border text-sm">
                <div>
                  <p className="font-semibold">{s.name} ({s.discount_percent}% off)</p>
                  <p className="text-xs text-muted-foreground">{s.start_time} – {s.end_time} · {s.channel}</p>
                </div>
                <button type="button" onClick={async () => { await api.delete(`/pricing/schedules/${s.id}`); await loadSchedules(); }} className="text-red-500 hover:text-red-700 p-1">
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
