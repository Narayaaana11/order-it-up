'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';

interface AddExpenseVendorModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function AddExpenseVendorModal({
  open,
  onClose,
  onSaved,
}: AddExpenseVendorModalProps) {
  const [vendorForm, setVendorForm] = useState({
    name: '',
    contact_person: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
  });

  useEffect(() => {
    if (open) {
      setVendorForm({
        name: '',
        contact_person: '',
        phone: '',
        email: '',
        gstin: '',
        address: '',
      });
    }
  }, [open]);

  if (!open) return null;

  const handleSaveVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendorForm.name.trim()) return;
    try {
      await api.post('/api/vendors', vendorForm);
      toast.success('Vendor added');
      onClose();
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to add vendor');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-border/40">
          <h3 className="font-bold text-base">Register New Vendor</h3>
          <button onClick={onClose}>
            <X className="w-5 h-5 text-muted-foreground" />
          </button>
        </div>
        <form onSubmit={handleSaveVendor} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Vendor / Business Name</label>
            <input
              type="text"
              required
              value={vendorForm.name}
              onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
              placeholder="e.g., Metro Cash & Carry, Amul Dairy Supply"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Contact Person</label>
              <input
                type="text"
                value={vendorForm.contact_person}
                onChange={(e) => setVendorForm({ ...vendorForm, contact_person: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium text-foreground">Phone Number</label>
              <input
                type="text"
                value={vendorForm.phone}
                onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Email</label>
              <input
                type="email"
                value={vendorForm.email}
                onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium text-foreground">GSTIN (Optional)</label>
              <input
                type="text"
                value={vendorForm.gstin}
                onChange={(e) => setVendorForm({ ...vendorForm, gstin: e.target.value })}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none font-mono uppercase"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="font-medium text-foreground">Address / Notes</label>
            <input
              type="text"
              value={vendorForm.address}
              onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })}
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save Vendor</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
