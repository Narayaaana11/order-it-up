'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';

interface DiningTable {
  id: string;
  number: string;
  capacity: number;
  status: string;
}

interface BookReservationModalProps {
  open: boolean;
  defaultDate: string;
  tables: DiningTable[];
  onClose: () => void;
  onSaved: () => void;
}

export function BookReservationModal({
  open,
  defaultDate,
  tables,
  onClose,
  onSaved,
}: BookReservationModalProps) {
  const [form, setForm] = useState({
    table_id: '',
    customer_name: '',
    customer_phone: '',
    guest_count: 2,
    reservation_date: defaultDate,
    reservation_time: '19:00',
    notes: '',
  });

  useEffect(() => {
    if (open) {
      setForm({
        table_id: '',
        customer_name: '',
        customer_phone: '',
        guest_count: 2,
        reservation_date: defaultDate,
        reservation_time: '19:00',
        notes: '',
      });
    }
  }, [open, defaultDate]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.customer_name.trim() || !form.customer_phone.trim()) {
      toast.error('Customer name and phone number are required');
      return;
    }

    try {
      await api.post('/api/reservations', {
        ...form,
        guest_count: Number(form.guest_count),
      });
      toast.success('Reservation confirmed!');
      onClose();
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to create reservation');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <h3 className="font-bold text-base">Book Table Reservation</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Guest Name</label>
            <input
              type="text"
              required
              value={form.customer_name}
              onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
              placeholder="e.g. Rahul Sharma"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Phone Number</label>
              <input
                type="tel"
                required
                value={form.customer_phone}
                onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                placeholder="9876543210"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono text-sm focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Number of Guests</label>
              <input
                type="number"
                min="1"
                max="50"
                required
                value={form.guest_count}
                onChange={(e) => setForm({ ...form, guest_count: Number(e.target.value) })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono text-sm focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Date</label>
              <input
                type="date"
                required
                value={form.reservation_date}
                onChange={(e) => setForm({ ...form, reservation_date: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Time Slot</label>
              <input
                type="time"
                required
                value={form.reservation_time}
                onChange={(e) => setForm({ ...form, reservation_time: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Allocate Table (Optional)</label>
            <select
              value={form.table_id}
              onChange={(e) => setForm({ ...form, table_id: e.target.value })}
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            >
              <option value="">Assign Table upon Arrival</option>
              {tables.map((tbl) => (
                <option key={tbl.id} value={tbl.id}>
                  Table {tbl.number} ({tbl.capacity} Seats) — {tbl.status}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Special Instructions / Notes</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="e.g. Birthday celebration, High chair needed"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">
              Confirm Booking
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
