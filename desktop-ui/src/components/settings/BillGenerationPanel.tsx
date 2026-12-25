'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ChefHat, FileText, Printer, QrCode, Receipt, Zap } from 'lucide-react';
import api from '@/lib/api';
import {
  usePosSettingsStore,
  type PaperSize,
  type PlaceOrderPrintMode,
  type PreorderFlowMode,
} from '@/store/pos-settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function BillGenerationPanel() {
  const {
    billingType,
    preorderFlowMode,
    placeOrderPrintMode,
    kotPrintingEnabled,
    autoPrintKot,
    autoPrintBill,
    kotPrintCopies,
    billPrintCopies,
    billTemplate,
    printerPaperSize,
    billShowPaymentQr,
    showUpiQrOnScreen,
    setBillingType,
    setPreorderFlowMode,
    setPlaceOrderPrintMode,
    setKotPrintingEnabled,
    setAutoPrintKot,
    setAutoPrintBill,
    setKotPrintCopies,
    setBillPrintCopies,
    setBillTemplate,
    setPrinterPaperSize,
    setBillShowPaymentQr,
    setShowUpiQrOnScreen,
  } = usePosSettingsStore();

  const [mode, setMode] = useState<'postpaid' | 'prepaid'>(billingType);
  const [preorderMode, setPreorderMode] = useState<PreorderFlowMode>(preorderFlowMode);
  const [placeOrderMode, setPlaceOrderMode] = useState<PlaceOrderPrintMode>(placeOrderPrintMode);
  const [ktEnabled, setKtEnabled] = useState<boolean>(kotPrintingEnabled);
  const [autoKt, setAutoKt] = useState<boolean>(autoPrintKot);
  const [autoBill, setAutoBill] = useState<boolean>(autoPrintBill);
  const [ktCopies, setKtCopies] = useState<number>(kotPrintCopies || 1);
  const [billCopies, setBillCopies] = useState<number>(billPrintCopies || 1);
  const [template, setTemplate] = useState<string>(billTemplate || 'classic');
  const [paperSize, setPaperSize] = useState<PaperSize>(printerPaperSize || 'thermal80');
  const [showQr, setShowQr] = useState<boolean>(billShowPaymentQr);
  const [showQrOnScreen, setShowQrOnScreen] = useState<boolean>(showUpiQrOnScreen);
  const [previewTab, setPreviewTab] = useState<'bill' | 'kot'>('bill');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get('/settings')
      .then((res) => {
        if (!active) return;
        const s = res.data?.settings || {};
        if (s.billing_type === 'prepaid' || s.billing_type === 'postpaid') {
          setMode(s.billing_type);
          setBillingType(s.billing_type);
        }
        if (s.preorder_flow_mode === 'direct' || s.preorder_flow_mode === 'qr_slip_auto') {
          setPreorderMode(s.preorder_flow_mode);
          setPreorderFlowMode(s.preorder_flow_mode);
        }
        if (
          s.place_order_print_mode === 'kot_only'
          || s.place_order_print_mode === 'bill_only'
          || s.place_order_print_mode === 'both'
          || s.place_order_print_mode === 'none'
        ) {
          setPlaceOrderMode(s.place_order_print_mode);
          setPlaceOrderPrintMode(s.place_order_print_mode);
        }
        if (s.kot_print_copies !== undefined) {
          const parsed = Math.min(3, Math.max(1, Number(s.kot_print_copies) || 1));
          setKtCopies(parsed);
          setKotPrintCopies(parsed);
        }
        if (s.bill_print_copies !== undefined) {
          const parsed = Math.min(3, Math.max(1, Number(s.bill_print_copies) || 1));
          setBillCopies(parsed);
          setBillPrintCopies(parsed);
        }
        if (s.kot_printing_enabled !== undefined) {
          const val = s.kot_printing_enabled !== 'false';
          setKtEnabled(val);
          setKotPrintingEnabled(val);
        }
        if (s.auto_print_kot !== undefined) {
          const val = s.auto_print_kot === 'true';
          setAutoKt(val);
          setAutoPrintKot(val);
        }
        if (s.auto_print_bill !== undefined) {
          const val = s.auto_print_bill !== 'false';
          setAutoBill(val);
          setAutoPrintBill(val);
        }
        if (s.bill_template) {
          setTemplate(s.bill_template);
          setBillTemplate(s.bill_template);
        }
        if (s.paper_size === '58mm' || s.paper_size === 'thermal58') {
          setPaperSize('thermal58');
          setPrinterPaperSize('thermal58');
        } else if (s.paper_size === '80mm' || s.paper_size === 'thermal80') {
          setPaperSize('thermal80');
          setPrinterPaperSize('thermal80');
        }
        if (s.bill_show_payment_qr !== undefined) {
          const qrVal = s.bill_show_payment_qr !== 'false';
          setShowQr(qrVal);
          setBillShowPaymentQr(qrVal);
        }
        if (s.bill_show_upi_qr_on_screen !== undefined) {
          const onScreenVal = s.bill_show_upi_qr_on_screen !== 'false';
          setShowQrOnScreen(onScreenVal);
          setShowUpiQrOnScreen(onScreenVal);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    setBillingType,
    setPreorderFlowMode,
    setPlaceOrderPrintMode,
    setKotPrintingEnabled,
    setAutoPrintKot,
    setAutoPrintBill,
    setKotPrintCopies,
    setBillPrintCopies,
    setBillTemplate,
    setPrinterPaperSize,
    setBillShowPaymentQr,
    setShowUpiQrOnScreen,
  ]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updates: Array<[string, string]> = [
        ['billing_type', mode],
        ['preorder_flow_mode', preorderMode],
        ['place_order_print_mode', placeOrderMode],
        ['kot_printing_enabled', String(ktEnabled)],
        ['auto_print_kot', String(ktEnabled ? autoKt : false)],
        ['auto_print_bill', String(autoBill)],
        ['kot_print_copies', String(ktCopies)],
        ['bill_print_copies', String(billCopies)],
        ['bill_template', template],
        ['paper_size', paperSize === 'thermal58' ? '58mm' : '80mm'],
        ['bill_show_payment_qr', String(showQr)],
        ['bill_show_upi_qr_on_screen', String(showQrOnScreen)],
      ];
      await Promise.all(updates.map(([key, value]) => api.put(`/settings/${key}`, { value })));

      setBillingType(mode);
      setPreorderFlowMode(preorderMode);
      setPlaceOrderPrintMode(placeOrderMode);
      setKotPrintingEnabled(ktEnabled);
      setAutoPrintKot(ktEnabled ? autoKt : false);
      setAutoPrintBill(autoBill);
      setKotPrintCopies(ktCopies);
      setBillPrintCopies(billCopies);
      setBillTemplate(template);
      setPrinterPaperSize(paperSize);
      setBillShowPaymentQr(showQr);
      setShowUpiQrOnScreen(showQrOnScreen);

      toast.success('Bill generation settings saved');
    } catch {
      toast.error('Failed to save bill generation settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pb-6 max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Receipt className="w-4 h-4 text-brand" />
            Order &amp; Bill Generation Flow
          </CardTitle>
          <CardDescription>
            Choose how orders move between POS, Kitchen Ticket (KT), Payment QR, and final Bill printing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMode('postpaid')}
              className={`text-start p-4 rounded-xl border transition-all ${
                mode === 'postpaid'
                  ? 'border-brand bg-brand-light/60 ring-1 ring-brand/30'
                  : 'border-border bg-card hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-sm text-foreground">Post-Order (Pay Later)</span>
                {mode === 'postpaid' && <Check className="w-4 h-4 text-brand" />}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Waiter/cashier takes order, KT goes directly to kitchen, and bill with Payment QR is printed on settlement.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('prepaid')}
              className={`text-start p-4 rounded-xl border transition-all ${
                mode === 'prepaid'
                  ? 'border-brand bg-brand-light/60 ring-1 ring-brand/30'
                  : 'border-border bg-card hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-sm text-foreground">Pre-Order (Pay First)</span>
                {mode === 'prepaid' && <Check className="w-4 h-4 text-brand" />}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Collect payment at order time, then print bill and send KT to kitchen.
              </p>
            </button>
          </div>

          {mode === 'postpaid' && (
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Printer className="w-3.5 h-3.5 text-brand" />
                On Place Order (Post-Order)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    id: 'kot_only' as PlaceOrderPrintMode,
                    label: 'Only KT',
                    desc: 'Send Kitchen Ticket to kitchen; print bill later on payment.',
                  },
                  {
                    id: 'bill_only' as PlaceOrderPrintMode,
                    label: 'Only Bill',
                    desc: 'Generate & print customer bill immediately; skip KT.',
                  },
                  {
                    id: 'both' as PlaceOrderPrintMode,
                    label: 'Both KT & Bill',
                    desc: 'Print both Kitchen Ticket and customer bill on Place Order.',
                  },
                  {
                    id: 'none' as PlaceOrderPrintMode,
                    label: 'None (Manual)',
                    desc: 'Place order silently; print KT or Bill manually when needed.',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPlaceOrderMode(opt.id)}
                    className={`text-start p-3 rounded-lg border transition-all ${
                      placeOrderMode === opt.id
                        ? 'border-brand bg-card ring-1 ring-brand/30'
                        : 'border-border bg-card/60 hover:bg-card'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-sm">{opt.label}</span>
                      {placeOrderMode === opt.id && <Check className="w-4 h-4 text-brand" />}
                    </div>
                    <p className="text-xs text-muted-foreground">{opt.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'prepaid' && (
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Zap className="w-3.5 h-3.5 text-brand" />
                Pre-Order Checkout Behavior
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPreorderMode('direct')}
                  className={`text-start p-3 rounded-lg border transition-all ${
                    preorderMode === 'direct'
                      ? 'border-brand bg-card ring-1 ring-brand/30'
                      : 'border-border bg-card/60 hover:bg-card'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-sm">Direct Bill + KT</span>
                    {preorderMode === 'direct' && <Check className="w-4 h-4 text-brand" />}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Take Cash/Card/UPI payment directly and generate Bill &amp; KT immediately.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPreorderMode('qr_slip_auto')}
                  className={`text-start p-3 rounded-lg border transition-all ${
                    preorderMode === 'qr_slip_auto'
                      ? 'border-brand bg-card ring-1 ring-brand/30'
                      : 'border-border bg-card/60 hover:bg-card'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-sm">Pay-First QR Slip (Auto Check)</span>
                    {preorderMode === 'qr_slip_auto' && <Check className="w-4 h-4 text-brand" />}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Issue Payment QR slip with amount, auto-poll gateway status, and auto-print Bill + KT when paid.
                  </p>
                </button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ChefHat className="w-4 h-4 text-brand" />
            Kitchen Ticket (KT)
          </CardTitle>
          <CardDescription>
            Enable or disable kitchen ticket generation across Post-Order and Pre-Order flows.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border cursor-pointer hover:bg-muted/30">
            <div>
              <div className="text-sm font-medium text-foreground">Enable Kitchen Ticket (KT)</div>
              <div className="text-xs text-muted-foreground">
                Turn off if your restaurant does not use printed kitchen tickets.
              </div>
            </div>
            <input
              type="checkbox"
              checked={ktEnabled}
              onChange={(e) => setKtEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input text-brand focus:ring-brand"
            />
          </label>

          {ktEnabled && (
            <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border cursor-pointer hover:bg-muted/30">
              <div>
                <div className="text-sm font-medium text-foreground">Auto-Print KT on Order</div>
                <div className="text-xs text-muted-foreground">
                  Automatically send KT to the configured kitchen printer when an order is placed or paid.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoKt}
                onChange={(e) => setAutoKt(e.target.checked)}
                className="h-4 w-4 rounded border-input text-brand focus:ring-brand"
              />
            </label>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Printer className="w-4 h-4 text-brand" />
            Bill Format, Size &amp; Payment QR
          </CardTitle>
          <CardDescription>
            Configure printed bill layout, thermal paper width, and embedded payment QR code.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Bill Type / Template
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'classic', label: 'Classic' },
                  { id: 'compact', label: 'Compact' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTemplate(opt.id)}
                    className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      template === opt.id
                        ? 'border-brand bg-brand-light/60 text-brand'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Paper Size
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'thermal80' as PaperSize, label: '80mm Thermal' },
                  { id: 'thermal58' as PaperSize, label: '58mm Thermal' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaperSize(opt.id)}
                    className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      paperSize === opt.id
                        ? 'border-brand bg-brand-light/60 text-brand'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                KT Print Copies
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setKtCopies(count)}
                    className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      ktCopies === count
                        ? 'border-brand bg-brand-light/60 text-brand'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    {count}x
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Bill Print Copies
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setBillCopies(count)}
                    className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      billCopies === count
                        ? 'border-brand bg-brand-light/60 text-brand'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    {count}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border cursor-pointer hover:bg-muted/30">
            <div className="flex items-start gap-2.5">
              <QrCode className="w-4 h-4 text-brand mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-medium text-foreground">Include Payment QR on Bill</div>
                <div className="text-xs text-muted-foreground">
                  Print dynamic UPI / Payment QR code with total amount on Post-Order and Pre-Order bills.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={showQr}
              onChange={(e) => setShowQr(e.target.checked)}
              className="h-4 w-4 rounded border-input text-brand focus:ring-brand"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border cursor-pointer hover:bg-muted/30">
            <div className="flex items-start gap-2.5">
              <QrCode className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-medium text-foreground">Show Dynamic UPI QR on Screen</div>
                <div className="text-xs text-muted-foreground">
                  Automatically generate and display a scannable amount-encoded UPI QR code on screen during POS checkout.
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={showQrOnScreen}
              onChange={(e) => setShowQrOnScreen(e.target.checked)}
              className="h-4 w-4 rounded border-input text-brand focus:ring-brand"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border cursor-pointer hover:bg-muted/30">
            <div>
              <div className="text-sm font-medium text-foreground">Auto-Print Bill on Payment</div>
              <div className="text-xs text-muted-foreground">
                Automatically print the customer bill as soon as payment is confirmed.
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoBill}
              onChange={(e) => setAutoBill(e.target.checked)}
              className="h-4 w-4 rounded border-input text-brand focus:ring-brand"
            />
          </label>

          <div className="pt-2 flex justify-end">
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="bg-brand hover:bg-brand-hover text-white"
            >
              {saving ? 'Saving...' : 'Save Bill Generation Settings'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="w-4 h-4 text-brand" />
                Live Receipt &amp; KT Preview
              </CardTitle>
              <CardDescription>
                Previewing {paperSize === 'thermal80' ? '80mm Thermal' : '58mm Compact'} ({template}) layout
                {ktEnabled ? ' and Kitchen Ticket' : ' (KT Disabled)'}.
              </CardDescription>
            </div>
            <div className="flex gap-1 bg-muted p-1 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setPreviewTab('bill')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  previewTab === 'bill' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                }`}
              >
                {paperSize === 'thermal80' ? '80mm Bill' : '58mm Bill'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('kot')}
                className={`px-3 py-1 rounded-md font-medium transition-colors ${
                  previewTab === 'kot' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                }`}
              >
                KT / Delivery Slip
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex justify-center bg-muted/30 py-6 rounded-b-xl">
          {previewTab === 'bill' ? (
            <div
              className={`bg-white text-slate-900 border border-slate-200 rounded-md shadow-sm font-mono p-4 space-y-2.5 ${
                paperSize === 'thermal80' ? 'w-[320px] text-xs' : 'w-[240px] text-[11px]'
              }`}
            >
              <div className="text-center border-b border-dashed border-slate-300 pb-2">
                <div className="font-bold text-sm tracking-tight">SPICE GARDEN BISTRO</div>
                {template === 'classic' && (
                  <div className="text-[10px] text-slate-500">12 MG Road, Bengaluru &bull; GSTIN: 29AABCS1429B1Z</div>
                )}
              </div>
              <div className="flex justify-between text-[10px] text-slate-600 border-b border-dashed border-slate-300 pb-2">
                <span>Bill: #INV-1042</span>
                <span>{mode === 'prepaid' ? 'PRE-ORDER' : 'POST-ORDER'}</span>
              </div>
              <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
                <div className="flex justify-between">
                  <span>2x Paneer Tikka</span>
                  <span className="tabular-nums">560.00</span>
                </div>
                <div className="flex justify-between">
                  <span>1x Butter Chicken</span>
                  <span className="tabular-nums">360.00</span>
                </div>
                <div className="flex justify-between">
                  <span>2x Garlic Naan</span>
                  <span className="tabular-nums">170.00</span>
                </div>
              </div>
              <div className="space-y-0.5 text-[11px]">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="tabular-nums">1,090.00</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>GST (5%)</span>
                  <span className="tabular-nums">54.50</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                  <span>TOTAL</span>
                  <span className="tabular-nums">₹1,144.50</span>
                </div>
              </div>
              {showQr && (
                <div className="pt-2 border-t border-dashed border-slate-300 text-center space-y-1">
                  <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">SCAN TO PAY VIA UPI</div>
                  <div className="mx-auto w-20 h-20 border border-slate-800 p-1 flex items-center justify-center bg-white">
                    <QrCode className="w-14 h-14 text-slate-900" />
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {mode === 'prepaid' && preorderMode === 'qr_slip_auto'
                      ? 'Auto-verifies via Gateway'
                      : 'spicegarden@okaxis'}
                  </div>
                </div>
              )}
              <div className="text-center text-[10px] text-slate-600 pt-1">
                Thank you for dining with us!
              </div>
              <div className="pt-2 mt-1 border-t border-dashed border-slate-300 text-center text-sm font-bold tracking-widest uppercase text-slate-900">
                ORDER IT UP
              </div>
            </div>
          ) : (
            <div className="w-[280px] bg-white text-slate-900 border border-slate-200 rounded-md shadow-sm font-mono p-4 text-xs space-y-2.5">
              {!ktEnabled ? (
                <div className="py-8 text-center text-slate-500 space-y-1">
                  <ChefHat className="w-6 h-6 mx-auto text-slate-400" />
                  <div className="font-semibold text-slate-700">Kitchen Ticket (KT) Disabled</div>
                  <div className="text-[11px]">No KT slip will be printed for orders.</div>
                </div>
              ) : (
                <>
                  <div className="text-center border-b-2 border-dashed border-slate-300 pb-2">
                    <div className="text-[10px] uppercase tracking-widest text-slate-500 font-semibold">MAIN KITCHEN &bull; {paperSize === 'thermal80' ? '80MM' : '58MM'}</div>
                    <div className="font-extrabold text-xl tracking-tight">KOT #208</div>
                    <div className="mt-1 inline-block px-2.5 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-[10px] font-bold text-orange-800">
                      DINE IN
                    </div>
                  </div>
                  <div className="space-y-1.5 border-b-2 border-dashed border-slate-300 pb-2">
                    <div>
                      <div className="font-bold">2x Paneer Tikka</div>
                      <div className="text-[10px] text-slate-600 ps-3">&#8627; Extra Spicy, Mint Chutney</div>
                    </div>
                    <div>
                      <div className="font-bold">1x Butter Chicken</div>
                    </div>
                    <div>
                      <div className="font-bold">2x Garlic Naan</div>
                      <div className="text-[10px] text-slate-600 ps-3">&#8627; Well Done</div>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 text-center space-y-1">
                    <p>*** END OF KOT #208 ***</p>
                    <p className="text-sm font-bold tracking-widest uppercase text-slate-900">ORDER IT UP</p>
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
