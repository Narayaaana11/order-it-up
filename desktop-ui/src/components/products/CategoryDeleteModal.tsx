'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import type { Category } from '@/lib/types';
import { useTranslations } from 'use-intl';

export interface CategoryDeleteModalState {
  open: boolean;
  id: string | null;
  name: string;
  productCount: number;
}

interface CategoryDeleteModalProps {
  modal: CategoryDeleteModalState;
  categories: Category[];
  onClose: () => void;
  onDeleted: () => void;
}

export function CategoryDeleteModal({
  modal,
  categories,
  onClose,
  onDeleted,
}: CategoryDeleteModalProps) {
  const t = useTranslations('products');
  const tCommon = useTranslations('common');
  const [catReassignTo, setCatReassignTo] = useState('');

  useEffect(() => {
    if (modal.open) setCatReassignTo('');
  }, [modal.open]);

  if (!modal.open) return null;

  const handleReassignDelete = async () => {
    if (!modal.id || !catReassignTo) return;
    try {
      await api.delete(`/categories/${modal.id}?action=reassign&reassign_to=${catReassignTo}`);
      toast.success(t('reassignAndDelete'));
      onClose();
      onDeleted();
    } catch {
      toast.error(tCommon('failedToDelete'));
    }
  };

  const handleForceDelete = async () => {
    if (!modal.id) return;
    try {
      await api.delete(`/categories/${modal.id}?action=delete_all`);
      toast.success(t('categoryAndProductsDeleted'));
      onClose();
      onDeleted();
    } catch {
      toast.error(tCommon('failedToDelete'));
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-card rounded-2xl p-6 w-full max-w-md">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-bold text-foreground">{t('deleteCategoryTitle')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-muted-foreground"><X size={20} /></button>
        </div>
        <p className="text-sm text-foreground mb-5">
          {t('deleteCategoryBody', { name: modal.name, count: modal.productCount })}
        </p>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('moveProductsTo')}</label>
            <select
              value={catReassignTo}
              onChange={(e) => setCatReassignTo(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none"
            >
              <option value="">{t('selectCategoryPlaceholder')}</option>
              {categories
                .filter((c) => c.name.toLowerCase() === 'uncategorized' && c.id !== modal.id)
                .map((c) => <option key={c.id} value={String(c.id)}>{t('defaultCategoryTag', { name: c.name })}</option>)}
              {categories
                .filter((c) => c.name.toLowerCase() !== 'uncategorized' && c.id !== modal.id)
                .map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          </div>
          <Button onClick={handleReassignDelete} disabled={!catReassignTo} className="w-full">
            {t('moveAndDelete')}
          </Button>
          <div className="relative flex items-center">
            <div className="flex-grow border-t border-border" />
            <span className="mx-3 text-xs text-gray-400">{tCommon('or')}</span>
            <div className="flex-grow border-t border-border" />
          </div>
          <button
            onClick={handleForceDelete}
            className="w-full px-4 py-2 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
          >
            {t('deleteCategoryAndProducts')}
          </button>
        </div>
      </div>
    </div>
  );
}
