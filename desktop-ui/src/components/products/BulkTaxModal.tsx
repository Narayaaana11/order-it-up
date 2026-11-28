'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import type { Product } from '@/lib/types';
import { useTranslations } from 'use-intl';
import { taxCategoryOptionLabel, type TaxCategoryOption } from './ProductFormModal';

interface BulkTaxModalProps {
  open: boolean;
  legacyProducts: Product[];
  taxCategories: TaxCategoryOption[];
  onClose: () => void;
  onSaved: () => void;
}

export function BulkTaxModal({
  open,
  legacyProducts,
  taxCategories,
  onClose,
  onSaved,
}: BulkTaxModalProps) {
  const t = useTranslations('products');
  const tCommon = useTranslations('common');
  const [bulkTaxCategoryId, setBulkTaxCategoryId] = useState('');
  const [bulkTaxApplying, setBulkTaxApplying] = useState(false);

  useEffect(() => {
    if (open) setBulkTaxCategoryId('');
  }, [open]);

  if (!open) return null;

  const handleBulkTaxAssign = async () => {
    if (!bulkTaxCategoryId || legacyProducts.length === 0) return;
    setBulkTaxApplying(true);
    try {
      const results = await Promise.allSettled(
        legacyProducts.map((p) => api.put(`/products/${p.id}`, { tax_category_id: bulkTaxCategoryId })),
      );
      const failedCount = results.filter((r) => r.status === 'rejected').length;
      if (failedCount > 0) {
        toast.error(t('categoryAssignPartial', { assigned: results.length - failedCount, total: results.length, failed: failedCount }));
      } else {
        toast.success(t('categoryAssignSuccess', { count: results.length }));
      }
      onClose();
      onSaved();
    } finally {
      setBulkTaxApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card rounded-2xl p-6 w-full max-w-md">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-bold">{t('assignTaxCategory')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-muted-foreground"><X size={20} /></button>
        </div>
        {legacyProducts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('taxAllAssigned')}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground mb-4">
              {t('taxBulkBody', { count: legacyProducts.length })}
            </p>
            <label className="block text-sm font-medium text-foreground mb-1">{t('taxRateGroupLabel')}</label>
            <select value={bulkTaxCategoryId} onChange={(e) => setBulkTaxCategoryId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none mb-5">
              <option value="">{t('selectPlaceholder')}</option>
              {taxCategories.map((tc) => <option key={tc.id} value={tc.id}>{taxCategoryOptionLabel(tc)}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose}>{tCommon('cancel')}</Button>
              <Button onClick={handleBulkTaxAssign} disabled={!bulkTaxCategoryId || bulkTaxApplying}>
                {bulkTaxApplying ? t('csvImporting') : t('taxApplyToProducts', { count: legacyProducts.length })}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
