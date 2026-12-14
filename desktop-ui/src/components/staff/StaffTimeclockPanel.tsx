'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { Clock, Coffee, LogIn, LogOut } from 'lucide-react';

export function StaffTimeclockPanel() {
  const [entries, setEntries] = useState<Array<{ id: string; staff_name: string; clock_in_at: string; status: string }>>([]);
  const [loading, setLoading] = useState(false);

  const loadEntries = async () => {
    try {
      const { data } = await api.get('/staff/time-entries');
      setEntries(data.time_entries || []);
    } catch {}
  };

  useEffect(() => {
    let active = true;
    api.get('/staff/time-entries')
      .then(({ data }) => {
        if (active) setEntries(data.time_entries || []);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const act = async (endpoint: string, msg: string) => {
    setLoading(true);
    try {
      await api.post(`/staff/${endpoint}`);
      toast.success(msg);
      await loadEntries();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Timeclock action failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl p-4 mb-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clock size={18} className="text-brand" />
          <h2 className="font-semibold text-sm">Staff Timeclock</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => act('clock-in', 'Clocked in')}>
            <LogIn size={14} className="me-1" /> Clock In
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => act('break-start', 'Break started')}>
            <Coffee size={14} className="me-1" /> Start Break
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => act('break-end', 'Break ended')}>
            <Coffee size={14} className="me-1" /> End Break
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => act('clock-out', 'Clocked out')}>
            <LogOut size={14} className="me-1" /> Clock Out
          </Button>
        </div>
      </div>

      {entries.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t">
          {entries.slice(0, 6).map((e) => (
            <div key={e.id} className="text-xs p-2.5 rounded-lg bg-muted/40 flex items-center justify-between">
              <div>
                <p className="font-semibold">{e.staff_name}</p>
                <p className="text-muted-foreground">{new Date(e.clock_in_at).toLocaleString()}</p>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-background border font-medium uppercase text-[10px]">
                {e.status.replace('_', ' ')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
