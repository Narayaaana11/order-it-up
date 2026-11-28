'use client';

import { useState } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2, X, FileSpreadsheet } from 'lucide-react';
import type { AddonGroup } from '@/lib/types';
import { roundCurrencyValue } from '@/lib/currency-input';
import { useTranslations } from 'use-intl';

interface AddonsTabProps {
  addonGroups: AddonGroup[];
  unitAdapter: { step: string; maxDecimals: number };
  isOwnerOrManager: boolean;
  confirm: (message: string, opts?: { destructive?: boolean; confirmLabel?: string }) => Promise<boolean>;
  onOpenCsv: () => void;
  onSaved: () => void;
}

export function AddonsTab({
  addonGroups,
  unitAdapter,
  isOwnerOrManager,
  confirm,
  onOpenCsv,
  onSaved,
}: AddonsTabProps) {
  const t = useTranslations('products');
  const tCommon = useTranslations('common');

  const [showAddonModal, setShowAddonModal] = useState(false);
  const [editingAddonGroup, setEditingAddonGroup] = useState<AddonGroup | null>(null);
  const [addonForm, setAddonForm] = useState({
    name: '',
    description: '',
    is_required: false,
    allow_multiple_quantities: false,
    min_selection: 0,
    max_selection: 10,
  });
  const [addonList, setAddonList] = useState<{ id?: number | string; name: string; price: number; is_active?: boolean }[]>([]);

  const resetAddonForm = () => {
    setAddonForm({ name: '', description: '', is_required: false, allow_multiple_quantities: false, min_selection: 0, max_selection: 10 });
    setEditingAddonGroup(null);
    setShowAddonModal(false);
    setAddonList([]);
  };

  const openEditAddonGroup = (group: AddonGroup) => {
    setEditingAddonGroup(group);
    setAddonForm({
      name: group.name,
      description: group.description || '',
      is_required: Boolean(group.is_required),
      allow_multiple_quantities: Boolean(group.allow_multiple_quantities),
      min_selection: group.min_selection,
      max_selection: group.max_selection,
    });
    setAddonList(group.addons?.map((a) => ({ id: a.id, name: a.name, price: a.price, is_active: Boolean(a.is_active) })) || []);
    setShowAddonModal(true);
  };

  const handleAddonGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: addonForm.name,
        description: addonForm.description || null,
        is_required: addonForm.is_required,
        allow_multiple_quantities: addonForm.allow_multiple_quantities,
        min_selection: addonForm.min_selection,
        max_selection: addonForm.max_selection,
        addons: addonList.map((addon) => ({
          ...addon,
          price: roundCurrencyValue(Number(addon.price), unitAdapter.maxDecimals),
        })),
      };
      if (editingAddonGroup) {
        await api.put(`/addon-groups/${editingAddonGroup.id}`, payload);
        toast.success(t('addonGroupUpdated'));
      } else {
        await api.post('/addon-groups', payload);
        toast.success(t('addonGroupCreated'));
      }
      resetAddonForm();
      onSaved();
    } catch {
      toast.error(t('failedToSaveAddonGroup'));
    }
  };

  const handleAddonGroupDelete = async (id: number | string) => {
    if (!await confirm(t('deleteAddonGroupConfirm'), { destructive: true, confirmLabel: tCommon('delete') })) return;
    try {
      await api.delete(`/addon-groups/${id}`);
      toast.success(t('addonGroupDeleted'));
      onSaved();
    } catch {
      toast.error(tCommon('failedToDelete'));
    }
  };

  const addAddonItem = () => setAddonList((prev) => [...prev, { name: '', price: 0 }]);
  const updateAddonItem = (idx: number, field: string, value: string | number) =>
    setAddonList((prev) => prev.map((a, i) => (i === idx ? { ...a, [field]: value } : a)));
  const removeAddonItem = (idx: number) =>
    setAddonList((prev) => prev.filter((_, i) => i !== idx));

  return (
    <>
      <div className="flex justify-end gap-2 mb-4">
        <Button variant="outline" onClick={onOpenCsv}>
          <FileSpreadsheet size={16} className="me-1" /> CSV
        </Button>
        <Button onClick={() => { resetAddonForm(); setShowAddonModal(true); }}>
          <Plus size={16} className="me-1" /> {t('addAddonGroup')}
        </Button>
      </div>
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <table className="w-full">
          <thead className="bg-muted">
            <tr>
              <th className="text-start p-4 text-xs font-medium text-muted-foreground uppercase">{t('categoryName')}</th>
              <th className="text-center p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnRequired')}</th>
              <th className="text-center p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnSelection')}</th>
              <th className="text-center p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnAddons')}</th>
              <th className="text-end p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {addonGroups.map((group) => (
              <tr key={group.id} className="hover:bg-muted">
                <td className="p-4 font-medium text-foreground">{group.name}</td>
                <td className="p-4 text-center">
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${group.is_required ? 'bg-red-100 text-red-700' : 'bg-muted text-muted-foreground'}`}>{group.is_required ? tCommon('yes') : tCommon('no')}</span>
                </td>
                <td className="p-4 text-center text-sm text-muted-foreground">{t('addonSelectionRange', { min: group.min_selection, max: group.max_selection })}</td>
                <td className="p-4 text-center text-sm text-muted-foreground">{group.addons?.length || 0}</td>
                <td className="p-4 text-end">
                  <div className="flex gap-2 justify-end">
                    {isOwnerOrManager && (
                      <>
                        <button onClick={() => openEditAddonGroup(group)} className="p-1.5 text-gray-400 hover:text-brand"><Pencil size={16} /></button>
                        <button onClick={() => handleAddonGroupDelete(group.id)} className="p-1.5 text-gray-400 hover:text-red-600"><Trash2 size={16} /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {addonGroups.length === 0 && <p className="text-center text-muted-foreground py-12">{t('addonEmpty')}</p>}
      </div>

      {showAddonModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex justify-between items-center p-6 border-b border-border shrink-0">
              <h2 className="text-lg font-bold">{editingAddonGroup ? t('editAddonGroupTitle') : t('addAddonGroupTitle')}</h2>
              <button onClick={resetAddonForm} className="text-gray-400 hover:text-muted-foreground"><X size={20} /></button>
            </div>
            <div className="p-6 overflow-y-auto flex-1">
              <form onSubmit={handleAddonGroupSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{t('fieldName')}<span className="text-red-500 ms-1">*</span></label>
                  <input type="text" value={addonForm.name} onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{t('categoryDescription')}</label>
                  <input type="text" value={addonForm.description} onChange={(e) => setAddonForm({ ...addonForm, description: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">{t('addonMin')}</label>
                    <input type="number" min="0" value={addonForm.min_selection} onChange={(e) => setAddonForm({ ...addonForm, min_selection: Number(e.target.value) })} className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">{t('addonMax')}</label>
                    <input type="number" min="0" value={addonForm.max_selection} onChange={(e) => setAddonForm({ ...addonForm, max_selection: Number(e.target.value) })} className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={addonForm.is_required} onChange={(e) => setAddonForm({ ...addonForm, is_required: e.target.checked })} className="rounded border-gray-300 dark:border-border text-brand focus:ring-brand" />
                  <span className="text-sm text-foreground">{t('addonRequired')}</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={addonForm.allow_multiple_quantities} onChange={(e) => setAddonForm({ ...addonForm, allow_multiple_quantities: e.target.checked })} className="rounded border-gray-300 dark:border-border text-brand focus:ring-brand" />
                  <span className="text-sm text-foreground">{t('addonAllowMultipleQuantities')}</span>
                </label>
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="block text-sm font-medium text-foreground">{t('addonAddons')}</label>
                    <button type="button" onClick={addAddonItem} className="text-xs text-brand hover:underline">{t('addAddonInline')}</button>
                  </div>
                  <div className="space-y-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_6rem_1.5rem] gap-2 px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      <span>{t('nameLabel')}</span>
                      <span>{t('columnPrice')}</span>
                      <span aria-hidden="true" />
                    </div>
                    {addonList.map((addon, idx) => (
                      <div key={idx} className="grid grid-cols-[minmax(0,1fr)_6rem_1.5rem] gap-2 items-center">
                        <input type="text" value={addon.name} onChange={(e) => updateAddonItem(idx, 'name', e.target.value)} placeholder={tCommon('namePlaceholder')} className="flex-1 px-3 py-2 text-sm border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
                        <input type="number" step={unitAdapter.step} value={addon.price} onChange={(e) => updateAddonItem(idx, 'price', Number(e.target.value))} onWheel={(e) => e.currentTarget.blur()} placeholder={tCommon('pricePlaceholder')} aria-label={t('columnPrice')} className="w-24 px-3 py-2 text-sm border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
                        <button type="button" onClick={() => removeAddonItem(idx)} className="text-gray-400 hover:text-red-500"><X size={16} /></button>
                      </div>
                    ))}
                  </div>
                </div>
                <Button type="submit" className="w-full">{editingAddonGroup ? tCommon('update') : tCommon('create')}</Button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
