'use client';

import { useEffect, useState } from 'react';
import { CreditCard, Plus, Save, Trash2, Merge, QrCode } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
import { useTranslations } from 'use-intl';
import { useFormatDate } from '@/hooks/useFormatDate';
import { usePosSettingsStore } from '@/store/pos-settings';
import type { CustomPaymentMethod } from '@/lib/payment-methods';

interface MergeRecord {
  id: number;
  source_name: string;
  target_name: string;
  affected_payments: number;
  merged_at: string;
}

export function PaymentMethodsSettings({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const tPos = useTranslations('pos');
  const { formatDate } = useFormatDate();

  const builtInMethods = [
    { key: 'cash', label: tPos('methodCash') },
    { key: 'card', label: tPos('methodCard') },
    { key: 'upi', label: 'UPI / QR' },
    { key: 'wallet', label: tPos('loyaltyWallet') },
  ] as const;
  const [methods, setMethods] = useState<CustomPaymentMethod[]>([]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [newName, setNewName] = useState('');
  const [mergeTargets, setMergeTargets] = useState<Record<number, string>>({});
  const [merges, setMerges] = useState<MergeRecord[]>([]);
  const [splitChecksEnabled, setSplitChecksEnabled] = useState(false);
  const [upiId, setUpiId] = useState('');
  const [upiMerchantId, setUpiMerchantId] = useState('');
  const [showUpiQr, setShowUpiQr] = useState(true);
  const [savingUpi, setSavingUpi] = useState(false);

  const load = async () => {
    const [methodsRes, historyRes, splitRes, allSettingsRes] = await Promise.all([
      api.get('/payment-methods?include_inactive=true'),
      api.get('/payment-methods/merge-history'),
      api.get('/settings/split_checks_enabled').catch(() => ({ data: { setting: { value: 'false' } } })),
      api.get('/settings').catch(() => ({ data: { settings: {} } })),
    ]);
    const rows = methodsRes.data.payment_methods || methodsRes.data.paymentMethods || [];
    setMethods(rows);
    setNames(Object.fromEntries(rows.map((row: CustomPaymentMethod) => [row.id, row.name])));
    setMerges(historyRes.data.merges || historyRes.data.history || []);
    setSplitChecksEnabled(splitRes.data?.setting?.value === 'true');
    const s = allSettingsRes.data?.settings || {};
    setUpiId(String(s.upi_id || s.upi_vpa || ''));
    setUpiMerchantId(String(s.upi_merchant_id || ''));
    setShowUpiQr(s.bill_show_payment_qr !== 'false');
  };

  const saveUpiSettings = async () => {
    try {
      setSavingUpi(true);
      const cleanVpa = upiId.trim();
      const cleanMerchantId = upiMerchantId.trim();
      await api.put('/settings', {
        upi_id: cleanVpa,
        upi_vpa: cleanVpa,
        upi_merchant_id: cleanMerchantId,
        bill_show_payment_qr: showUpiQr ? 'true' : 'false',
      });
      usePosSettingsStore.getState().setBillShowPaymentQr(showUpiQr);
      toast.success('UPI & payment settings saved');
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSavingUpi(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().catch(() => toast.error(t('loadFailed')));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!newName.trim()) return;
    try {
      await api.post('/payment-methods', { name: newName });
      setNewName('');
      await load();
    } catch {
      toast.error(t('saveFailed'));
    }
  };

  const update = async (method: CustomPaymentMethod, changes: Record<string, unknown>) => {
    try {
      await api.put(`/payment-methods/${method.id}`, changes);
      await load();
    } catch {
      toast.error(t('saveFailed'));
    }
  };

  const remove = async (method: CustomPaymentMethod) => {
    if (!window.confirm(t('deletePaymentMethodConfirm'))) return;
    try {
      await api.delete(`/payment-methods/${method.id}`);
      await load();
    } catch {
      toast.error(t('saveFailed'));
    }
  };

  const merge = async (method: CustomPaymentMethod) => {
    const target = mergeTargets[method.id];
    if (!target) return;
    if (!window.confirm(t('mergePaymentMethodConfirm'))) return;
    try {
      await api.post(`/payment-methods/${method.id}/merge`, target === 'card'
        ? { target_type: 'card' }
        : { target_type: 'custom', target_id: Number(target) });
      await load();
      toast.success(t('paymentMethodMerged'));
    } catch {
      toast.error(t('saveFailed'));
    }
  };

  return (
    <div className="pb-6 max-w-3xl space-y-6">
      <div className="bg-card rounded-xl border border-border p-6">
        <div className="flex items-center gap-2 mb-2"><CreditCard size={20} className="text-muted-foreground" /><h2 className="font-semibold text-foreground">{t('paymentMethods')}</h2></div>
        <p className="text-sm text-muted-foreground mb-5">{t('paymentMethodsHint')}</p>
        <div className="rounded-lg border border-border divide-y">
          {builtInMethods.map((method) => <div key={method.key} className="px-3 py-2 flex justify-between text-sm"><span>{method.label}</span><span className="text-xs text-gray-400">{t('builtIn')}</span></div>)}
        </div>
        <div className="mt-5 space-y-3">
          {methods.map((method) => (
            <div key={method.id} className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex gap-2 items-center">
                <input disabled={!isAdmin} value={names[method.id] ?? method.name} onChange={(e) => setNames((old) => ({ ...old, [method.id]: e.target.value }))} className="flex-1 px-3 py-2 text-sm border rounded-lg" />
                <Button variant="outline" size="sm" disabled={!isAdmin || names[method.id] === method.name} onClick={() => update(method, { name: names[method.id] })}><Save size={14} /></Button>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" disabled={!isAdmin} checked={Boolean(method.is_active ?? (method as unknown as { enabled?: number | boolean }).enabled)} onChange={(e) => update(method, { is_active: e.target.checked })} /> {t('active')}</label>
                <Button variant="outline" size="sm" disabled={!isAdmin || Boolean(method.usage_count)} onClick={() => remove(method)}><Trash2 size={14} /></Button>
              </div>
              {Boolean(method.usage_count) && isAdmin && <div className="flex gap-2 items-center">
                <AppSelect
                  value={mergeTargets[method.id] || ''}
                  onValueChange={(val) => setMergeTargets((old) => ({ ...old, [method.id]: val }))}
                  size="sm"
                  className="flex-1 text-xs"
                  options={[
                    { value: '', label: `${t('mergeInto')}…` },
                    { value: 'card', label: tPos('methodCard') },
                    ...methods
                      .filter((target) => target.id !== method.id)
                      .map((target) => ({ value: String(target.id), label: target.name })),
                  ]}
                />
                <Button variant="outline" size="sm" disabled={!mergeTargets[method.id]} onClick={() => merge(method)}><Merge size={14} className="me-1" />{t('merge')}</Button>
              </div>}
            </div>
          ))}
          {isAdmin && <div className="flex gap-2"><input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} placeholder={t('paymentMethodName')} className="flex-1 px-3 py-2 text-sm border rounded-lg" /><Button onClick={add} disabled={!newName.trim()}><Plus size={14} className="me-1" />{tCommon('add')}</Button></div>}
        </div>
      </div>

      <div className="bg-card rounded-xl border border-border p-6 space-y-4">
        <div className="flex items-center gap-2">
          <QrCode size={20} className="text-brand" />
          <div>
            <h2 className="font-semibold text-foreground">UPI &amp; UPI Payments</h2>
            <p className="text-xs text-muted-foreground">Configure your store UPI ID (VPA) for dynamic bill QR codes and Merchant ID for instant payment verification.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">UPI ID / VPA</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="merchant@okaxis"
              className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">UPI Merchant ID</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={upiMerchantId}
              onChange={(e) => setUpiMerchantId(e.target.value)}
              placeholder="MCH-123456"
              className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background font-mono"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={showUpiQr}
              onChange={(e) => setShowUpiQr(e.target.checked)}
              className="size-4"
            />
            <span>Show UPI QR code on printed bills</span>
          </label>
          {isAdmin && (
            <Button onClick={saveUpiSettings} disabled={savingUpi} size="sm" className="gap-1.5">
              <Save size={14} />
              {savingUpi ? 'Saving...' : 'Save UPI Settings'}
            </Button>
          )}
        </div>
      </div>

      <div className="bg-card rounded-xl border border-border p-6 flex items-center justify-between gap-4">
        <div><h2 className="font-semibold text-foreground">{t('splitChecks')}</h2><p className="text-sm text-muted-foreground mt-1">{t('splitChecksHint')}</p></div>
        <input type="checkbox" className="size-5" disabled={!isAdmin} checked={splitChecksEnabled} onChange={async (e) => { const value = e.target.checked; setSplitChecksEnabled(value); try { await api.put('/settings/split_checks_enabled', { value: String(value) }); } catch { setSplitChecksEnabled(!value); toast.error(t('saveFailed')); } }} />
      </div>

      {merges.length > 0 && <div className="bg-card rounded-xl border border-border p-6"><h2 className="font-semibold text-foreground mb-3">{t('mergeHistory')}</h2><div className="space-y-2 text-sm text-muted-foreground">{merges.map((entry) => <p key={entry.id}>{entry.source_name} → {entry.target_name} · {entry.affected_payments} · {formatDate(entry.merged_at)}</p>)}</div></div>}
    </div>
  );
}
