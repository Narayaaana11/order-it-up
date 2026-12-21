'use client';

import { useState, useEffect } from 'react';
import api, { isCloudApiActive } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2, Package, Folder, Puzzle, FileSpreadsheet, AlertTriangle, Search } from 'lucide-react';
import type { Product, Category, AddonGroup } from '@/lib/types';
import TagBadge from '@/components/pos/DietaryBadge';
import { parseDbTimestamp } from '@/lib/utils';
import { getCurrencySymbol, getCountryByCode, getCurrencyUnitAdapter } from '@/lib/countries';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import { useConfirm } from '@/hooks/use-confirm';
import { getProductImageSrc, nameToColor } from '@/lib/image-utils';
import { useTranslations } from 'use-intl';
import { ROLE_ACCESS, hasRole } from '@shared/role-permissions';
import { PriceSchedulesModal } from '@/components/products/PriceSchedulesModal';
import { CombosModal } from '@/components/products/CombosModal';
import { ProductFormModal, taxCategoryOptionLabel, type TaxCategoryOption } from '@/components/products/ProductFormModal';
import { CategoriesTab } from '@/components/products/CategoriesTab';
import { CategoryDeleteModal, type CategoryDeleteModalState } from '@/components/products/CategoryDeleteModal';
import { AddonsTab } from '@/components/products/AddonsTab';
import { BulkTaxModal } from '@/components/products/BulkTaxModal';
import { ProductsCsvModal } from '@/components/products/ProductsCsvModal';

type TabType = 'products' | 'categories' | 'addons';

export default function ProductsPage() {
  const t = useTranslations('products');
  const tCommon = useTranslations('common');
  const tPos = useTranslations('pos');

  const { currentTenant } = useAuthStore();
  const [activeTab, setActiveTab] = useState<TabType>('products');
  const [showPriceSchedules, setShowPriceSchedules] = useState(false);
  const [showCombos, setShowCombos] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [addonGroups, setAddonGroups] = useState<AddonGroup[]>([]);
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(false);
  const [globalCashbackPercent, setGlobalCashbackPercent] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const { confirm, ConfirmDialog } = useConfirm();

  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvType, setCsvType] = useState<'categories' | 'products' | 'addons'>('categories');
  const [catDeleteModal, setCatDeleteModal] = useState<CategoryDeleteModalState>({ open: false, id: null, name: '', productCount: 0 });

  const [taxCategories, setTaxCategories] = useState<TaxCategoryOption[]>([]);
  const [defaultTaxCategoryId, setDefaultTaxCategoryId] = useState('');
  const [showBulkTaxModal, setShowBulkTaxModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const currency = getCurrencySymbol(currentTenant?.currency || 'INR', getCountryByCode(currentTenant?.country ?? 'IN')?.locale);
  const unitAdapter = getCurrencyUnitAdapter(currentTenant?.currency || 'INR', currentTenant?.country);
  const fmt = useFormatCurrency();
  const isRestaurant = (currentTenant?.business_type ?? 'restaurant') === 'restaurant';
  const isOwnerOrManager = hasRole(currentTenant?.role, ROLE_ACCESS.ownerManager);

  const fetchData = async () => {
    try {
      const requests: Promise<{ data: Record<string, unknown> }>[] = [
        api.get('/products'),
        api.get('/categories'),
      ];
      if (isRestaurant) requests.push(api.get('/addon-groups'));
      const [prodRes, catRes, agRes] = await Promise.all(requests);
      setProducts((prodRes.data.products as Product[]) || []);
      setCategories((catRes.data.categories as Category[]) || []);
      if (agRes) setAddonGroups((agRes.data.addon_groups as AddonGroup[]) || []);
    } catch {
      toast.error(t('failedToLoad'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const requests: Promise<{ data: Record<string, unknown> }>[] = [
      api.get('/products', { signal: controller.signal }),
      api.get('/categories', { signal: controller.signal }),
    ];
    if (isRestaurant) requests.push(api.get('/addon-groups', { signal: controller.signal }));
    Promise.all(requests)
      .then(([prodRes, catRes, agRes]) => {
        setProducts((prodRes.data.products as Product[]) || []);
        setCategories((catRes.data.categories as Category[]) || []);
        if (agRes) setAddonGroups((agRes.data.addon_groups as AddonGroup[]) || []);
      })
      .catch((err: unknown) => {
        if (!(err instanceof Error && (err.name === 'CanceledError' || err.name === 'AbortError'))) toast.error(t('failedToLoad'));
      })
      .finally(() => { setLoading(false); });
    api.get('/tax/categories', { signal: controller.signal })
      .then((res) => {
        const data = res.data as { categories?: TaxCategoryOption[]; default_category_id?: string | null };
        setTaxCategories(data.categories || []);
        setDefaultTaxCategoryId(data.default_category_id || '');
      })
      .catch((err: unknown) => {
        if (!(err instanceof Error && (err.name === 'CanceledError' || err.name === 'AbortError'))) setTaxCategories([]);
      });
    api.get('/settings/loyalty', { signal: controller.signal })
      .then((res) => {
        setLoyaltyEnabled(!!res.data.loyalty_enabled);
        setGlobalCashbackPercent(Number(res.data.global_cashback_percent) || 0);
      })
      .catch(() => {});
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCsvModal = (type: 'categories' | 'products' | 'addons') => {
    setCsvType(type);
    setShowCsvModal(true);
  };

  const legacyProducts = products.filter((p) => !p.tax_category_id && p.is_active);

  const openCreate = () => {
    setEditingProduct(null);
    setShowProductForm(true);
  };

  const openEdit = (product: Product) => {
    setEditingProduct(product);
    setShowProductForm(true);
  };

  const handleDelete = async (id: string) => {
    if (!await confirm(t('deleteConfirm'), { destructive: true, confirmLabel: tCommon('delete') })) return;
    try {
      await api.delete(`/products/${id}`);
      toast.success(t('deleted'));
      fetchData();
    } catch {
      toast.error(tCommon('failedToDelete'));
    }
  };

  const handleCategoryDelete = async (id: string, name: string) => {
    const productCount = products.filter(p => p.category_id === id).length;
    if (productCount > 0) {
      setCatDeleteModal({ open: true, id, name, productCount });
      return;
    }

    try {
      await api.delete(`/categories/${id}`);
      toast.success(t('categoryDeleted'));
      fetchData();
    } catch (err: unknown) {
      const e = err as { response?: { status?: number; data?: { error?: string; productCount?: number } } };
      if (e?.response?.status === 400 && e?.response?.data?.productCount) {
        setCatDeleteModal({ open: true, id, name, productCount: e.response.data.productCount });
      } else {
        toast.error(tCommon('failedToDelete'));
      }
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
      </div>
      <PriceSchedulesModal open={showPriceSchedules} onClose={() => setShowPriceSchedules(false)} />
      <CombosModal open={showCombos} onClose={() => setShowCombos(false)} products={products} />

      <div className="flex gap-1 mb-6 border-b overflow-x-auto hide-scrollbar">
        <button onClick={() => setActiveTab('products')} className={`shrink-0 min-h-11 flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab === 'products' ? 'border-brand text-brand' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
          <Package size={16} /> {t('tabProducts')}
        </button>
        <button onClick={() => setActiveTab('categories')} className={`shrink-0 min-h-11 flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab === 'categories' ? 'border-brand text-brand' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
          <Folder size={16} /> {t('tabCategories')}
        </button>
        {isRestaurant && (
          <button onClick={() => setActiveTab('addons')} className={`shrink-0 min-h-11 flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${activeTab === 'addons' ? 'border-brand text-brand' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            <Puzzle size={16} /> {t('tabAddonGroups')}
          </button>
        )}
      </div>

      {activeTab === 'products' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0 w-full sm:w-auto">
              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={tCommon('search') || 'Search products...'}
                  className="w-full ps-9 pe-3 py-2 text-sm border border-border rounded-lg bg-background outline-none focus:ring-2 focus:ring-brand"
                />
              </div>
              <AppSelect
                value={categoryFilter}
                onValueChange={setCategoryFilter}
                aria-label={t('columnCategory')}
                options={[
                  { value: '', label: 'All Categories' },
                  ...categories.map((cat) => ({ value: String(cat.id), label: cat.name })),
                ]}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {isOwnerOrManager && taxCategories.length > 0 && (
                <Button variant="outline" onClick={() => setShowBulkTaxModal(true)}>
                  {t('assignTaxCategory')}
                </Button>
              )}
              <Button variant="outline" onClick={() => setShowPriceSchedules(true)}>
                Happy Hour Pricing
              </Button>
              <Button variant="outline" onClick={() => setShowCombos(true)}>
                Combos
              </Button>
              <Button variant="outline" onClick={() => openCsvModal('products')}>
                <FileSpreadsheet size={16} className="me-1" /> CSV
              </Button>
              <Button onClick={openCreate}>
                <Plus size={16} className="me-1" /> {t('addProduct')}
              </Button>
            </div>
          </div>

          <div className="bg-card rounded-xl border border-border overflow-x-auto">
            <table className="w-full">
              <thead className="bg-muted">
                <tr>
                  <th className="text-start p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnProduct')}</th>
                  <th className="text-start p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnCategory')}</th>
                  <th className="text-center p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnAddons')}</th>
                  <th className="text-end p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnPrice')}</th>
                  <th className="text-start p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnTax')}</th>
                  {loyaltyEnabled && <th className="text-start p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnCashback')}</th>}
                  <th className="text-center p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnStock')}</th>
                  <th className="text-center p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnStatus')}</th>
                  <th className="text-end p-4 text-xs font-medium text-muted-foreground uppercase">{t('columnActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products
                  .filter((product) => {
                    const q = searchQuery.trim().toLowerCase();
                    if (q && !product.name.toLowerCase().includes(q) && !(product.sku || '').toLowerCase().includes(q)) {
                      return false;
                    }
                    if (categoryFilter && String(product.category_id || product.category?.id || '') !== categoryFilter) {
                      return false;
                    }
                    return true;
                  })
                  .map((product) => {
                  const parentCat = categories.find((c) => String(c.id) === String(product.category_id || product.category?.id));
                  const isCategoryInactive = Boolean(parentCat && !parentCat.is_active);
                  const matchedTaxCategory = taxCategories.find((tc) => tc.id === product.tax_category_id);
                  const taxLabel = product.tax_category_id
                    ? (matchedTaxCategory ? taxCategoryOptionLabel(matchedTaxCategory) : product.tax_category_id)
                    : '—';
                  return (
                    <tr key={product.id} className="hover:bg-muted/50 transition-colors">
                      <td className="p-4 max-w-[220px]">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 relative flex items-center justify-center">
                            <div
                              className="absolute inset-0 flex items-center justify-center"
                              style={{ backgroundColor: nameToColor(product.name) }}
                            >
                              <span className="text-sm font-bold text-white/80">
                                {product.name.substring(0, 2).toUpperCase()}
                              </span>
                            </div>
                            {(() => {
                              const imageSrc = getProductImageSrc(product, api.defaults.baseURL, parseDbTimestamp, isCloudApiActive());
                              return imageSrc ? (
                                <img
                                  src={imageSrc}
                                  alt=""
                                  className="absolute inset-0 w-full h-full object-cover"
                                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                />
                              ) : null;
                            })()}
                          </div>
                          <div>
                            <p className="font-medium text-foreground">{product.name}</p>
                            {product.sku && <p className="text-xs text-gray-400 mt-0.5">{t('skuLabel', { sku: product.sku })}</p>}
                            {product.barcode && <p className="text-xs text-gray-400 mt-0.5 font-mono">{t('barcodeLabel', { barcode: product.barcode })}</p>}
                            {product.tags && product.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {product.tags.map((tag: string) => <TagBadge key={tag} tag={tag} />)}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-4 text-sm text-muted-foreground">
                        <div className="flex flex-col gap-0.5">
                          <span>{product.category?.name || '—'}</span>
                          {isCategoryInactive && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 w-fit" title="Parent category is inactive; product is hidden on POS">
                              <AlertTriangle size={11} className="shrink-0" /> {t('categoryInactiveBadge')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-center">
                        {product.addon_groups && product.addon_groups.length > 0 ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {t('addonGroupCount', { count: product.addon_groups.length })}
                          </span>
                        ) : (
                          <span className="text-gray-400 text-sm">—</span>
                        )}
                      </td>
                      <td className="p-4 text-end">
                        <p className="font-bold text-foreground">{fmt(Number(product.price))}</p>
                        {product.cost_price != null && product.cost_price > 0 && <p className="text-xs text-gray-400">{t('costLabel', { value: fmt(Number(product.cost_price)) })}</p>}
                      </td>
                      <td className="p-4 text-sm text-muted-foreground">
                        <div className="flex flex-col gap-0.5">
                          <span>{taxLabel}</span>
                          {!product.tax_category_id && taxCategories.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 w-fit" title={t('notTaxedTooltip')}>
                              <AlertTriangle size={11} className="shrink-0" /> {t('notTaxedBadge')}
                            </span>
                          )}
                        </div>
                      </td>
                      {loyaltyEnabled && (
                        <td className="p-4 text-sm text-muted-foreground">
                          {product.cb_percent === null || product.cb_percent === undefined ? (
                            <span>{globalCashbackPercent}% <span className="text-gray-400 text-xs">({t('cashbackGlobalBadge')})</span></span>
                          ) : product.cb_percent === 0 ? (
                            <span className="text-gray-400">0%</span>
                          ) : (
                            <span>{product.cb_percent}%</span>
                          )}
                        </td>
                      )}
                      <td className="p-4 text-center">
                        {product.track_inventory ? (() => {
                          const qty = product.stock_quantity;
                          const low = product.low_stock_threshold || 0;
                          if (qty <= 0) return (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                              {tPos('outOfStock')}
                            </span>
                          );
                          if (qty <= low) return (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              {qty} {t('columnStock')}
                            </span>
                          );
                          return (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              {qty}
                            </span>
                          );
                        })() : (
                          <span className="text-gray-400 text-sm">—</span>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          product.is_active ? 'bg-green-100 text-green-800' : 'bg-muted text-muted-foreground'
                        }`}>
                          {product.is_active ? tCommon('active') : tCommon('inactive')}
                        </span>
                        {product.is_active && isCategoryInactive && (
                          <span className="text-[10px] text-amber-600 font-medium block mt-1">{t('hiddenOnPos')}</span>
                        )}
                      </td>
                      <td className="p-4 text-end">
                        <div className="flex gap-2 justify-end">
                          {isOwnerOrManager && (
                            <>
                              <button onClick={() => openEdit(product)} className="p-1.5 text-gray-400 hover:text-brand">
                                <Pencil size={16} />
                              </button>
                              <button onClick={() => handleDelete(product.id)} className="p-1.5 text-gray-400 hover:text-red-600">
                                <Trash2 size={16} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {products.length === 0 && (
              <p className="text-center text-muted-foreground py-12">{t('empty')}</p>
            )}
          </div>
        </>
      )}

      {activeTab === 'categories' && (
        <CategoriesTab
          categories={categories}
          isOwnerOrManager={isOwnerOrManager}
          onOpenCsv={() => openCsvModal('categories')}
          onDeleteCategory={handleCategoryDelete}
          onSaved={fetchData}
        />
      )}

      {activeTab === 'addons' && isRestaurant && (
        <AddonsTab
          addonGroups={addonGroups}
          unitAdapter={unitAdapter}
          isOwnerOrManager={isOwnerOrManager}
          confirm={confirm}
          onOpenCsv={() => openCsvModal('addons')}
          onSaved={fetchData}
        />
      )}

      <ProductFormModal
        open={showProductForm}
        editingProduct={editingProduct}
        categories={categories}
        addonGroups={addonGroups}
        taxCategories={taxCategories}
        defaultTaxCategoryId={defaultTaxCategoryId}
        loyaltyEnabled={loyaltyEnabled}
        globalCashbackPercent={globalCashbackPercent}
        currency={currency}
        unitAdapter={unitAdapter}
        isRestaurant={isRestaurant}
        onClose={() => setShowProductForm(false)}
        onSaved={fetchData}
      />

      <BulkTaxModal
        open={showBulkTaxModal}
        legacyProducts={legacyProducts}
        taxCategories={taxCategories}
        onClose={() => setShowBulkTaxModal(false)}
        onSaved={fetchData}
      />

      <ProductsCsvModal
        open={showCsvModal}
        csvType={csvType}
        onClose={() => setShowCsvModal(false)}
        onImported={fetchData}
      />

      <CategoryDeleteModal
        modal={catDeleteModal}
        categories={categories}
        onClose={() => setCatDeleteModal({ open: false, id: null, name: '', productCount: 0 })}
        onDeleted={fetchData}
      />

      {ConfirmDialog}
    </div>
  );
}
