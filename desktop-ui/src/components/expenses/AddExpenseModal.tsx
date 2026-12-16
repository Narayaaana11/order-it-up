'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';

interface ExpenseCategory {
  id: string;
  name: string;
}

interface Vendor {
  id: string;
  name: string;
}

interface AddExpenseModalProps {
  open: boolean;
  categories: ExpenseCategory[];
  vendors: Vendor[];
  onClose: () => void;
  onSaved: () => void;
}

export function AddExpenseModal({
  open,
  categories,
  vendors,
  onClose,
  onSaved,
}: AddExpenseModalProps) {
  const [expenseForm, setExpenseForm] = useState({
    category_id: '',
    amount: '',
    payment_method: 'cash',
    description: '',
    vendor_id: '',
    expense_date: new Date().toISOString().split('T')[0],
  });

  useEffect(() => {
    if (open) {
      setExpenseForm({
        category_id: categories[0]?.id || '',
        amount: '',
        payment_method: 'cash',
        description: '',
        vendor_id: '',
        expense_date: new Date().toISOString().split('T')[0],
      });
    }
  }, [open, categories]);

  if (!open) return null;

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expenseForm.amount || Number(expenseForm.amount) <= 0) {
      toast.error('Enter a valid expense amount');
      return;
    }
    if (!expenseForm.description.trim()) {
      toast.error('Expense description is required');
      return;
    }

    try {
      await api.post('/api/expenses', {
        ...expenseForm,
        amount: Number(expenseForm.amount),
        vendor_id: expenseForm.vendor_id || null,
      });
      toast.success('Expense recorded');
      onClose();
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to record expense');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <h3 className="font-bold text-base">Record New Expense</h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveExpense} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Description / Purpose</label>
            <input
              type="text"
              required
              value={expenseForm.description}
              onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
              placeholder="e.g. Milk & Dairy daily delivery, Kitchen plumbing repair"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Amount</label>
              <input
                type="number"
                step="any"
                required
                value={expenseForm.amount}
                onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                placeholder="0.00"
                className="w-full bg-background border border-border rounded-xl px-3 py-2 font-mono text-sm focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Payment Method</label>
              <AppSelect
                value={expenseForm.payment_method}
                onValueChange={(val) => setExpenseForm({ ...expenseForm, payment_method: val })}
                className="w-full rounded-xl"
                options={[
                  { value: 'cash', label: 'Cash (Petty Drawer)' },
                  { value: 'upi', label: 'UPI / QR' },
                  { value: 'card', label: 'Debit / Credit Card' },
                  { value: 'bank_transfer', label: 'Bank Transfer / NEFT' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">Expense Category</label>
              <AppSelect
                value={expenseForm.category_id}
                onValueChange={(val) => setExpenseForm({ ...expenseForm, category_id: val })}
                className="w-full rounded-xl"
                options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
              />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-foreground">Paid To Vendor (Optional)</label>
              <AppSelect
                value={expenseForm.vendor_id}
                onValueChange={(val) => setExpenseForm({ ...expenseForm, vendor_id: val })}
                className="w-full rounded-xl"
                options={[
                  { value: '', label: 'None / Local Store' },
                  ...vendors.map((ven) => ({ value: ven.id, label: ven.name })),
                ]}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">Expense Date</label>
            <DatePicker
              value={expenseForm.expense_date}
              onChange={(val) => setExpenseForm({ ...expenseForm, expense_date: val })}
              className="w-full rounded-xl"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">
              Record Expense
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
