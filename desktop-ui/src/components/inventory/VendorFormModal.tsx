'use client';

import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface VendorFormState {
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
}

interface Props {
  form: VendorFormState;
  onChange: (form: VendorFormState) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function VendorFormModal({ form, onChange, onClose, onSubmit }: Props) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <h3 className="font-bold text-base">Add New Supplier / Vendor</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Vendor Name *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => onChange({ ...form, name: e.target.value })}
              placeholder="e.g. Metro Cash & Carry, Farm Fresh Dairy"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Contact Person</label>
              <input
                type="text"
                value={form.contact_person}
                onChange={(e) => onChange({ ...form, contact_person: e.target.value })}
                placeholder="e.g. Ramesh Kumar"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium text-foreground">Phone Number</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => onChange({ ...form, phone: e.target.value })}
                placeholder="e.g. +91 9876543210"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => onChange({ ...form, email: e.target.value })}
                placeholder="vendor@example.com"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium text-foreground">GSTIN / Tax ID</label>
              <input
                type="text"
                value={form.gstin}
                onChange={(e) => onChange({ ...form, gstin: e.target.value })}
                placeholder="29AAAAA0000A1Z5"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono uppercase focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Address / Notes</label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => onChange({ ...form, address: e.target.value })}
              placeholder="Street, City, Warehouse details..."
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit">Save Vendor</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
