'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import type { Product, Category, AddonGroup } from '@/lib/types';
import { tagLabel } from '@/components/pos/DietaryBadge';
import ImageUploader from '@/components/products/ImageUploader';
import { roundCurrencyValue } from '@/lib/currency-input';
import { useTranslations, type AppConfig } from 'use-intl';

type PosKey = keyof AppConfig['Messages']['pos'];

const PRESET_TAGS: { key: string; labelKey: PosKey }[] = [
  { key: 'veg', labelKey: 'tagVeg' },
  { key: 'non_veg', labelKey: 'tagNonVeg' },
  { key: 'vegan', labelKey: 'tagVegan' },
  { key: 'egg', labelKey: 'tagEgg' },
  { key: 'spicy', labelKey: 'tagSpicy' },
  { key: 'contains_nuts', labelKey: 'tagContainsNuts' },
  { key: 'gluten_free', labelKey: 'tagGlutenFree' },
  { key: 'dairy_free', labelKey: 'tagDairyFree' },
  { key: 'new_arrival', labelKey: 'tagNewArrival' },
  { key: 'bestseller', labelKey: 'tagBestseller' },
  { key: 'organic', labelKey: 'tagOrganic' },
  { key: 'fragrance_free', labelKey: 'tagFragranceFree' },
  { key: 'limited', labelKey: 'tagLimited' },
];

export interface TaxCategoryOption {
  id: string;
  label: string;
  rate_percent?: number | null;
  rate_label?: string | null;
}

export function taxCategoryOptionLabel(tc: { label: string; rate_percent?: number | null }): string {
  return tc.rate_percent != null ? `${tc.label} (${tc.rate_percent}%)` : tc.label;
}

interface ProductFormModalProps {
  open: boolean;
  editingProduct: Product | null;
  categories: Category[];
  addonGroups: AddonGroup[];
  taxCategories: TaxCategoryOption[];
  defaultTaxCategoryId: string;
  loyaltyEnabled: boolean;
  globalCashbackPercent: number;
  currency: string;
  unitAdapter: { step: string; maxDecimals: number };
  isRestaurant: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ProductFormModal({
  open,
  editingProduct,
  categories,
  addonGroups,
  taxCategories,
  defaultTaxCategoryId,
  loyaltyEnabled,
  globalCashbackPercent,
  currency,
  unitAdapter,
  isRestaurant,
  onClose,
  onSaved,
}: ProductFormModalProps) {
  const t = useTranslations('products');
  const tCommon = useTranslations('common');
  const tPos = useTranslations('pos');

  const [form, setForm] = useState({
    name: '', category_id: '', price: '', cost_price: '', cb_percent: '', sku: '', barcode: '',
    sale_unit: 'each' as Product['sale_unit'], allow_fractional_quantity: false, weight_precision: '3',
    tax_category_id: '', tax_behavior: 'country_default', description: '',
    track_inventory: false, stock_quantity: '0', low_stock_threshold: '5', is_active: true,
    tags: [] as string[],
    customTag: '',
    addon_group_ids: [] as string[],
    image_url: null as string | null,
  });
  const [imageTouched, setImageTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setForm({
        name: editingProduct.name,
        category_id: editingProduct.category_id != null ? String(editingProduct.category_id) : '',
        price: String(editingProduct.price),
        cost_price: String(editingProduct.cost_price || ''),
        cb_percent: editingProduct.cb_percent === null || editingProduct.cb_percent === undefined ? '' : String(editingProduct.cb_percent),
        sku: editingProduct.sku || '',
        barcode: editingProduct.barcode || '',
        sale_unit: editingProduct.sale_unit || 'each',
        allow_fractional_quantity: !!editingProduct.allow_fractional_quantity,
        weight_precision: String(editingProduct.weight_precision ?? 3),
        tax_category_id: editingProduct.tax_category_id || '',
        tax_behavior: editingProduct.tax_behavior || 'country_default',
        description: editingProduct.description || '',
        track_inventory: editingProduct.track_inventory,
        stock_quantity: String(editingProduct.stock_quantity || '0'),
        low_stock_threshold: String(editingProduct.low_stock_threshold ?? '5'),
        is_active: editingProduct.is_active,
        tags: editingProduct.tags || [],
        customTag: '',
        addon_group_ids: editingProduct.addon_groups?.map((g) => g.id) || [],
        image_url: editingProduct.has_image ? 'EXISTING' : null,
      });
    } else {
      setForm({
        name: '', category_id: '', price: '', cost_price: '', cb_percent: '', sku: '', barcode: '',
        sale_unit: 'each', allow_fractional_quantity: false, weight_precision: '3',
        tax_category_id: defaultTaxCategoryId, tax_behavior: 'country_default', description: '',
        track_inventory: false, stock_quantity: '0', low_stock_threshold: '5', is_active: true,
        tags: [], customTag: '', addon_group_ids: [], image_url: null,
      });
    }
    setImageTouched(false);
  }, [open, editingProduct, defaultTaxCategoryId]);

  if (!open) return null;

  const tagLabelText = (tag: string): string => {
    const label = tagLabel(tag);
    return label.startsWith('pos.') ? tPos(label.slice(4) as PosKey) : label;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loyaltyEnabled && form.cb_percent !== '') {
      const parsed = Number(form.cb_percent);
      if (isNaN(parsed) || parsed < 0 || parsed > 100) {
        toast.error(t('invalidCashbackRate'));
        return;
      }
    }
    try {
      const cbPercentVal: number | null = form.cb_percent === '' ? null : Number(form.cb_percent);
      const payload: Record<string, unknown> = {
        name: form.name,
        category_id: form.category_id || null,
        price: roundCurrencyValue(Number(form.price), unitAdapter.maxDecimals),
        cost_price: form.cost_price ? roundCurrencyValue(Number(form.cost_price), unitAdapter.maxDecimals) : null,
        cb_percent: cbPercentVal,
        sku: form.sku || null,
        barcode: form.barcode || null,
        sale_unit: form.sale_unit,
        allow_fractional_quantity: form.allow_fractional_quantity,
        weight_precision: Number(form.weight_precision),
        tax_category_id: form.tax_category_id || null,
        tax_behavior: form.tax_category_id ? form.tax_behavior : 'country_default',
        description: form.description || null,
        track_inventory: form.track_inventory,
        stock_quantity: Number(form.stock_quantity),
        low_stock_threshold: Number(form.low_stock_threshold),
        is_active: form.is_active,
        tags: form.tags.length > 0 ? form.tags : null,
        addon_group_ids: form.addon_group_ids,
      };
      if (imageTouched) {
        payload.image_url = form.image_url;
      }
      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, payload);
        toast.success(t('updated'));
      } else {
        await api.post('/products', payload);
        toast.success(t('created'));
      }
      onClose();
      onSaved();
    } catch {
      toast.error(t('failedToSave'));
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex justify-between items-center p-6 border-b border-border shrink-0">
          <h2 className="text-lg font-bold">{editingProduct ? t('editProductTitle') : t('addProductTitle')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-muted-foreground"><X size={20} /></button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('fieldName')}<span className="text-red-500 ms-1">*</span></label>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" required />
            </div>
            <div>
              <label htmlFor="product-description" className="block text-sm font-medium text-foreground mb-1">{t('categoryDescription')}</label>
              <textarea id="product-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" rows={2} />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('fieldImage')}</label>
              <ImageUploader
                value={form.image_url}
                onChange={(val) => {
                  setForm({ ...form, image_url: val });
                  setImageTouched(true);
                }}
                productId={editingProduct?.id ? String(editingProduct.id) : undefined}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('fieldCategory')}<span className="text-red-500 ms-1">*</span></label>
                <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" required>
                  <option value="">{t('selectPlaceholder')}</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('fieldSku')}</label>
                <input type="text" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('fieldBarcode')}</label>
              <input type="text" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                placeholder={t('fieldBarcodePlaceholder')}
                className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none font-mono" />
              <p className="text-xs text-gray-400 mt-1">{t('fieldBarcodeHint')}</p>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('fieldSaleUnit')}</label>
                <select
                  value={form.sale_unit}
                  onChange={(e) => {
                    const saleUnit = e.target.value as Product['sale_unit'];
                    setForm({
                      ...form,
                      sale_unit: saleUnit,
                      allow_fractional_quantity: saleUnit === 'each' ? false : true,
                    });
                  }}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none"
                >
                  <option value="each">{t('saleUnitEach')}</option>
                  <option value="kg">{t('saleUnitKg')}</option>
                  <option value="g">{t('saleUnitG')}</option>
                  <option value="lb">{t('saleUnitLb')}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('fieldWeightPrecision')}</label>
                <input
                  type="number"
                  min="0"
                  max="4"
                  value={form.weight_precision}
                  onChange={(e) => setForm({ ...form, weight_precision: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none"
                />
              </div>
              <label className="flex items-center gap-2 pt-7">
                <input
                  type="checkbox"
                  checked={form.allow_fractional_quantity}
                  onChange={(e) => setForm({ ...form, allow_fractional_quantity: e.target.checked })}
                  className="rounded border-gray-300 dark:border-border text-brand focus:ring-brand"
                />
                <span className="text-sm text-foreground">{t('fieldAllowFractionalQuantity')}</span>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('priceLabel', { currency })}<span className="text-red-500 ms-1">*</span></label>
                <input type="number" step={unitAdapter.step} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })}
                  onWheel={(e) => e.currentTarget.blur()}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('fieldCostPrice')}</label>
                <input type="number" step={unitAdapter.step} value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                  onWheel={(e) => e.currentTarget.blur()}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
              </div>
            </div>
            {loyaltyEnabled && (
              <div className="bg-muted p-4 rounded-xl space-y-2">
                <label className="block text-sm font-medium text-foreground">{t('cashbackLabel')}</label>
                <div className="flex items-center gap-2">
                  <input type="number" step="0.1" min="0" max="100" value={form.cb_percent}
                    onChange={(e) => setForm({ ...form, cb_percent: e.target.value })}
                    placeholder={String(globalCashbackPercent)}
                    className="w-24 px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" />
                  <span className="text-muted-foreground font-medium">%</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {form.cb_percent === ''
                    ? t('cashbackUsingGlobal', { rate: globalCashbackPercent })
                    : t('cashbackOverrideHint')}
                </p>
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('taxRateGroupLabel')}</label>
              <select value={form.tax_category_id} onChange={(e) => setForm({ ...form, tax_category_id: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none">
                <option value="">{t('taxNoTax')}</option>
                {taxCategories.map((tc) => <option key={tc.id} value={tc.id}>{taxCategoryOptionLabel(tc)}</option>)}
              </select>
              {taxCategories.length === 0 && (
                <p className="text-xs text-gray-400 mt-1">{t('taxNoGroupsHint')}</p>
              )}
              {taxCategories.length > 0 && (
                <p className="text-xs text-gray-400 mt-1">{t('taxDefaultHint')}</p>
              )}
            </div>
            {form.tax_category_id ? (
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">{t('taxBehaviorLabel')}</label>
                <select value={form.tax_behavior} onChange={(e) => setForm({ ...form, tax_behavior: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none">
                  <option value="country_default">{t('taxCountryDefault')}</option>
                  <option value="inclusive">{t('taxInclusive')}</option>
                  <option value="exclusive">{t('taxExclusive')}</option>
                  <option value="exempt">{t('taxExempt')}</option>
                </select>
                <p className="text-xs text-gray-400 mt-1">{t('taxRateHint')}</p>
              </div>
            ) : (
              <p className="text-xs text-gray-400 -mt-2">
                {t('taxNoCategory')}
              </p>
            )}
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">{t('fieldTags')}</label>
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {form.tags.map((tag) => (
                    <span key={tag} className="inline-flex items-center gap-1 px-2 py-1 bg-brand/10 text-brand rounded-lg text-xs font-medium">
                      {tagLabelText(tag)}
                      <button type="button" onClick={() => setForm((prev) => ({ ...prev, tags: prev.tags.filter((tg) => tg !== tag) }))} className="hover:text-red-500">
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-1.5 mb-2">
                {PRESET_TAGS.filter((pt) => !form.tags.includes(pt.key)).map((pt) => (
                  <button
                    key={pt.key}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, tags: [...prev.tags, pt.key] }))}
                    className="px-2 py-1 text-xs border border-border rounded-lg text-muted-foreground hover:border-brand hover:text-brand transition-colors"
                  >
                    + {tPos(pt.labelKey)}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={form.customTag}
                  onChange={(e) => setForm((prev) => ({ ...prev, customTag: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      const val = form.customTag.trim().toLowerCase().replace(/\s+/g, '_');
                      if (val && !form.tags.includes(val)) {
                        setForm((prev) => ({ ...prev, tags: [...prev.tags, val], customTag: '' }));
                      }
                    }
                  }}
                  placeholder={t('tagPlaceholder')}
                  className="flex-1 px-3 py-1.5 text-sm border border-border rounded-lg focus:ring-2 focus:ring-brand outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const val = form.customTag.trim().toLowerCase().replace(/\s+/g, '_');
                    if (val && !form.tags.includes(val)) {
                      setForm((prev) => ({ ...prev, tags: [...prev.tags, val], customTag: '' }));
                    }
                  }}
                  className="px-3 py-1.5 text-sm bg-muted rounded-lg hover:bg-muted text-muted-foreground"
                >
                  {tCommon('add')}
                </button>
              </div>
            </div>
            {isRestaurant && addonGroups.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">{t('fieldAddonGroups')}</label>
                <div className="space-y-2 max-h-40 overflow-y-auto border border-border rounded-lg p-3">
                  {addonGroups.map((group) => {
                    const isChecked = form.addon_group_ids.includes(group.id);
                    return (
                      <div key={group.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id={`addon-group-${group.id}`}
                          checked={isChecked}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setForm((prev) => ({
                              ...prev,
                              addon_group_ids: checked
                                ? [...prev.addon_group_ids, group.id]
                                : prev.addon_group_ids.filter((id) => id !== group.id),
                            }));
                          }}
                          className="rounded border-gray-300 dark:border-border text-brand focus:ring-brand"
                        />
                        <label htmlFor={`addon-group-${group.id}`} className="flex items-center gap-2 cursor-pointer select-none">
                          <span className="text-sm text-foreground">{group.name}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded ${group.is_required ? 'bg-red-100 text-red-700' : 'bg-muted text-muted-foreground'}`}>
                            {group.is_required ? t('required') : t('optional')}
                          </span>
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.track_inventory} onChange={(e) => setForm({ ...form, track_inventory: e.target.checked })}
                  className="rounded border-gray-300 dark:border-border text-brand focus:ring-brand" />
                <span className="text-sm text-foreground">{t('fieldTrackInventory')}</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="rounded border-gray-300 dark:border-border text-brand focus:ring-brand" />
                <span className="text-sm text-foreground">{t('fieldActive')}</span>
              </label>
            </div>
            {!!form.track_inventory && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{t('fieldStock')}<span className="text-red-500 ms-1">*</span></label>
                  <input type="number" min="0" value={form.stock_quantity} onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" required />
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">{t('fieldLowStockThreshold')}</label>
                  <input type="number" min="0" value={form.low_stock_threshold} onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-border rounded-lg focus:ring-2 focus:ring-brand outline-none" required />
                </div>
              </div>
            )}
            <Button type="submit" className="w-full">
              {editingProduct ? t('updateProduct') : t('createProduct')}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
