'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';

interface AddExpenseCategoryModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function AddExpenseCategoryModal({
  open,
  onClose,
  onSaved,
}: AddExpenseCategoryModalProps) {
  const [categoryForm, setCategoryForm] = useState({ name: '', description: '' });

  useEffect(() => {
    if (open) setCategoryForm({ name: '', description: '' });
  }, [open]);

  if (!open) return null;

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) return;
    try {
      await api.post('/api/expenses/categories', categoryForm);
      toast.success('Category added');
      onClose();
      onSaved();
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to add category');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-border/40">
          <h3 className="font-bold text-base">New Expense Category</h3>
          <button onClick={onClose}>
            <X className="w-5 h-5 text-muted-foreground" />
          </button>
        </div>
        <form onSubmit={handleSaveCategory} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="font-medium text-foreground">Category Name</label>
            <input
              type="text"
              required
              value={categoryForm.name}
              onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
              placeholder="e.g., Dairy, LPG Gas, Cleaning"
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="font-medium text-foreground">Description (Optional)</label>
            <input
              type="text"
              value={categoryForm.description}
              onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
              className="w-full bg-background border border-border rounded-xl px-3 py-2 focus:outline-none"
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Create Category</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
