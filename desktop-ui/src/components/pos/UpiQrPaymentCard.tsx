'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, QrCode, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface UpiQrPaymentCardProps {
  upiId: string;
  storeName: string;
  amount: number;
  note?: string;
  currencyLabel?: string;
  reference: string;
  onReferenceChange: (value: string) => void;
  onMarkPaid: () => void;
  processing?: boolean;
  disabled?: boolean;
  formatAmount: (amount: number) => string;
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  storeName: string;
  amount: number;
  note?: string;
  currency?: string;
}): string {
  const pa = params.upiId.trim();
  const pn = params.storeName.trim() || 'Merchant';
  const am = params.amount.toFixed(2);
  const cu = params.currency || 'INR';
  const search = new URLSearchParams({ pa, pn, am, cu });
  if (params.note?.trim()) {
    search.set('tn', params.note.trim());
  }
  return `upi://pay?${search.toString()}`;
}

export function UpiQrPaymentCard({
  upiId,
  storeName,
  amount,
  note,
  reference,
  onReferenceChange,
  onMarkPaid,
  processing = false,
  disabled = false,
  formatAmount,
}: UpiQrPaymentCardProps) {
  const [qrState, setQrState] = useState<{ uri: string; dataUrl: string | null; error: string | null }>({
    uri: '',
    dataUrl: null,
    error: null,
  });
  const trimmedUpiId = upiId.trim();
  const upiUri = trimmedUpiId && amount > 0
    ? buildUpiPaymentUri({ upiId: trimmedUpiId, storeName, amount, note, currency: 'INR' })
    : '';

  useEffect(() => {
    if (!upiUri) return;
    let cancelled = false;
    QRCode.toDataURL(upiUri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
      color: { dark: '#111827', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) {
          setQrState({ uri: upiUri, dataUrl: url, error: null });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrState({ uri: upiUri, dataUrl: null, error: 'Could not generate UPI QR code' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  const qrDataUrl = qrState.uri === upiUri ? qrState.dataUrl : null;
  const qrError = qrState.uri === upiUri ? qrState.error : null;

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-900 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
          <QrCode size={16} className="text-emerald-600" />
          <span>Scan to Pay via UPI</span>
        </div>
        <span className="text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
          {formatAmount(amount)}
        </span>
      </div>

      {trimmedUpiId ? (
        <div className="flex flex-col items-center gap-2 py-2">
          {qrDataUrl ? (
            <div className="rounded-xl bg-white p-2.5 shadow-sm border border-emerald-100">
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ${formatAmount(amount)}`}
                width={184}
                height={184}
                className="block rounded-md"
              />
            </div>
          ) : qrError ? (
            <div className="text-xs text-red-600 py-6">{qrError}</div>
          ) : (
            <div className="w-[204px] h-[204px] flex items-center justify-center rounded-xl bg-white border border-emerald-100">
              <div className="w-6 h-6 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          <div className="text-center">
            <div className="text-xs font-mono font-medium text-foreground">{trimmedUpiId}</div>
            <div className="text-[11px] text-muted-foreground">Works offline with any UPI app (GPay, PhonePe, Paytm, BHIM)</div>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
          <span>
            Store UPI ID is not configured yet. Set <strong>UPI ID</strong> in Settings → Payments to display a scannable QR code.
          </span>
        </div>
      )}

      <div className="space-y-2 pt-1">
        <input
          type="text"
          value={reference}
          onChange={(e) => onReferenceChange(e.target.value)}
          placeholder="UTR / Reference # (optional)"
          className="w-full min-h-10 px-3 py-2 text-xs border border-border rounded-lg bg-card font-mono outline-none focus:ring-2 focus:ring-emerald-500"
        />
        <Button
          type="button"
          onClick={onMarkPaid}
          disabled={processing || disabled}
          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
          size="lg"
        >
          <CheckCircle2 size={16} className="me-1.5" />
          {processing ? 'Processing...' : `Mark as Paid (${formatAmount(amount)})`}
        </Button>
        <p className="text-[11px] text-center text-muted-foreground">
          Use when merchant auto-verification is unavailable — logged as manual confirmation.
        </p>
      </div>
    </div>
  );
}
