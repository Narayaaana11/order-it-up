/** Thermal-width bill printing using browser print dialog for merchants without hardware printers. */

import type { Bill, Tenant } from '@/lib/types';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import QRCode from 'qrcode';
import type { PrintWarning } from './warnings';
import {
  getCountryByCode,
  getCurrencyFractionDigits,
  getCurrencySymbol,
  formatCurrencyForTenant,
  formatNumberForTenant,
  formatDateForTenant,
} from '@/lib/countries';
import { columnsForReceiptPaperSize } from '@print/width';
import { parseDbTimestamp } from '@/lib/utils';
import { loadLocaleMessages } from '@/lib/i18n/loader';
import {
  buildFrontendBillDocument,
  ensurePrintLanguagesLoaded,
  printLabelResolver,
  resolveBillPrintLanguages,
} from './print-document';
import { LANGUAGES, type Language } from '@/lib/i18n/languages';
import {
  getBlock,
  type BusinessHeaderBlock,
  type CustomerBlock,
  type DirectionalText,
  type DocumentMetaBlock,
  type ItemTableBlock,
  type MessageBlock,
  type PaymentsBlock,
  type TaxBreakdownBlock,
  type TotalsBlock,
} from '@print/document';
import type { ResolvedPrintLanguages, TextDirection } from '@print/types';

export type PaperSize = 'thermal58' | 'thermal80';

/** The slice of a tenant a browser receipt needs to render locale-correctly. */
export type ReceiptTenant = Pick<
  Tenant,
  'business_name' | 'currency' | 'country' | 'timezone' | 'currency_display' | 'number_digits' | 'calendar'
>;

/** Encodes HTML entity characters so database-sourced values can't inject markup/scripts into the bill print window. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Render one kernel-annotated value with bidi-isolated LTR span when RTL. */
function directionalValue(value: DirectionalText | null, base: TextDirection): string {
  if (!value) return '';
  if (value.direction === 'ltr' && base === 'rtl') {
    return `<span class="ltr" dir="ltr">${escapeHtml(value.text)}</span>`;
  }
  return escapeHtml(value.text);
}

export interface WebPrintOptions {
  paperSize?: PaperSize;
  includeTaxId?: boolean;
  taxRegistrationNumber?: string;
  address?: string;
  phone?: string;
  footerNote?: string;
  businessName?: string;
  showBusinessName?: boolean;
  showTaxBreakdown?: boolean;
  showCustomerName?: boolean;
  showCustomerPhone?: boolean;
  showTableNumber?: boolean;
  /** Ignored for browser receipts: HTML uses locale currency formatting and code fallback. */
  useUnicode?: boolean;
  /** Show a large "REPRINT" banner so a reprinted bill can't be mistaken for the original. */
  isReprint?: boolean;
  /** Hide trailing .00 on printed amounts while keeping non-zero decimals. */
  trimDecimals?: boolean;
  /** UI language used when resolving an inherited receipt language policy. */
  language?: Language;
  /** Resolved receipt languages supplied by the caller's print policy. */
  languages?: ResolvedPrintLanguages;
  /** Custom UPI VPA / ID for payment QR code */
  upiVpa?: string;
  /** Base64 Data URL for pre-generated UPI QR code */
  upiQrDataUrl?: string;
  /** Inline SVG markup for UPI QR code (renders synchronously in print/PDF without image decode race) */
  upiQrSvg?: string;
  /** Whether to show the dynamic UPI payment QR code (defaults to true for INR) */
  showUpiQr?: boolean;
  /** Cashier / server name printed on the receipt */
  cashierName?: string;
}

/** Resolve tax-id label printed on receipt (special case for Iranian Economic Code). */
function resolveTaxIdLabel(country: string | undefined, lang: Language): string {
  if (country?.toUpperCase() === 'IR') return printLabelResolver('receipt.economicCode', lang);
  return getCountryByCode(country ?? 'IN')?.taxIdLabel || 'Tax ID';
}

/** Ensure the requested receipt language messages are loaded in memory. */
export async function ensureReceiptMessagesLoaded(lang: Language): Promise<Language[]> {
  try {
    await loadLocaleMessages(lang);
    return [];
  } catch {
    return [lang];
  }
}

/** Generate HTML for A4/A5 printing and open print dialog. */
export async function printWebBill(
  bill: Bill,
  tenant: ReceiptTenant,
  opts: WebPrintOptions = {}
): Promise<PrintWarning[]> {
  const languages = resolvePrintLanguages(opts);

  // 1. Open popup window synchronously to maintain transient user activation
  const printWindow = typeof window !== 'undefined' ? window.open('', '_blank', 'width=800,height=600') : null;
  if (!printWindow) {
    toast.error('Please allow popups to print bills');
    throw new Error('Popup window was blocked by browser');
  }

  // Ensure print languages are loaded before synchronous document build.
  const failedLanguages = await ensurePrintLanguagesLoaded(languages);
  const warnings: PrintWarning[] = failedLanguages.map((language) => ({
    field: 'receipt language',
    text: language,
    message: `Receipt language "${language}" could not be loaded, so English labels were used. Check the locale bundle and retry.`,
    kind: 'locale' as const,
  }));

  // Fetch local offline UPI QR Code for Indian currency tenants
  let upiQrDataUrl = opts.upiQrDataUrl;
  let upiQrSvg = opts.upiQrSvg;
  let upiVpa = opts.upiVpa;
  let upiUriForQr = '';
  const isIndianTenant = (tenant.currency || 'INR').toUpperCase() === 'INR' || (tenant.country || 'IN').toUpperCase() === 'IN';
  if (opts.showUpiQr !== false && !upiQrDataUrl && !upiQrSvg && bill.id && isIndianTenant) {
    try {
      const res = await api.get(`/bills/${bill.id}/upi-qr`);
      if (res.data?.upi_uri) {
        upiUriForQr = String(res.data.upi_uri);
        upiVpa = res.data.vpa || undefined;
      }
      if (res.data?.qr_data_url) {
        upiQrDataUrl = res.data.qr_data_url;
        upiVpa = res.data.vpa;
      }
    } catch {
      // Non-blocking fallback to local QR generation if VPA was supplied
    }
  }
  if (opts.showUpiQr !== false && !upiQrSvg && (upiUriForQr || upiVpa) && isIndianTenant) {
    try {
      const grandTotalAmount = Number(bill.total || 0).toFixed(2);
      const cleanBizName = (opts.businessName || tenant.business_name || 'Restaurant').replace(/[^a-zA-Z0-9 ]/g, '').trim() || 'Restaurant';
      const billNum = bill.bill_number || `INV-${bill.id}`;
      const uri = upiUriForQr || `upi://pay?pa=${encodeURIComponent(upiVpa!)}&pn=${encodeURIComponent(cleanBizName)}&am=${grandTotalAmount}&cu=INR&tn=${encodeURIComponent(`Bill ${billNum}`)}&tr=${encodeURIComponent(billNum)}`;
      upiQrSvg = await QRCode.toString(uri, {
        type: 'svg',
        margin: 0,
        width: 96,
        color: { dark: '#1b1c1c', light: '#ffffff' },
      });
      if (!upiQrDataUrl) {
        upiQrDataUrl = await QRCode.toDataURL(uri, { width: 250, margin: 0 });
      }
    } catch {
      // Non-blocking: omit QR if local generation fails
    }
  }

  const html = generateBillHtml(bill, tenant, { ...opts, languages, upiQrDataUrl, upiQrSvg, upiVpa });

  // 3. Write HTML and trigger print
  if (printWindow.closed) {
    throw new Error('Print window was closed before receipt could be printed');
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const settle = (err?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    };

    const triggerPrint = async () => {
      try {
        if (printWindow.closed) {
          settle(new Error('Print window was closed before receipt could be printed'));
          return;
        }
        const imgs = Array.from(printWindow.document.images || []);
        if (imgs.length > 0) {
          await Promise.all(imgs.map((img) => (typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve())));
        }
        printWindow.print();
        settle();
      } catch (err) {
        console.error('Failed to trigger print on window:', err);
        toast.error('Failed to open print dialog');
        settle(err instanceof Error ? err : new Error(String(err)));
      }
    };

    try {
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();

      if (printWindow.document.readyState === 'complete') {
        triggerPrint();
      } else {
        printWindow.onload = () => {
          triggerPrint();
        };

        // Poll window state to prevent hanging promise if user closes popup while loading
        let elapsed = 0;
        pollTimer = setInterval(() => {
          elapsed += 50;
          if (printWindow.closed) {
            settle(new Error('Print window was closed before receipt could be printed'));
          } else if (printWindow.document.readyState === 'complete' || elapsed >= 3000) {
            triggerPrint();
          }
        }, 50);
      }
    } catch (err) {
      console.error('Failed to write receipt to print window:', err);
      toast.error('Failed to open print dialog');
      settle(err instanceof Error ? err : new Error(String(err)));
    }
  }).then(() => warnings);
}

// Document → HTML rendering
/** Generate HTML string for bill (for preview or PDF generation). */
export function generateBillHtml(
  bill: Bill,
  tenant: ReceiptTenant,
  opts: WebPrintOptions = {}
): string {
  const {
    paperSize = 'thermal58',
    includeTaxId = false,
    taxRegistrationNumber,
    address,
    phone,
    footerNote,
    businessName,
    showBusinessName = true,
    showTaxBreakdown = true,
    showCustomerName = true,
    showCustomerPhone = true,
    showTableNumber = true,
    isReprint = false,
    trimDecimals = false,
    upiVpa,
    upiQrDataUrl,
    upiQrSvg,
    showUpiQr = true,
    cashierName,
  } = opts;

  const languages = resolvePrintLanguages(opts);
  const lang = languages[0] as Language;

  const document = buildFrontendBillDocument(bill, tenant, {
    columns: columnsForReceiptPaperSize(paperSize === 'thermal80' ? 80 : 58),
    businessName: showBusinessName ? (businessName ?? tenant.business_name) : undefined,
    address,
    phone,
    footerNote,
    taxRegistrationNumber,
    includeTaxId: includeTaxId && !!taxRegistrationNumber,
    taxIdLabel: resolveTaxIdLabel(tenant.country, lang),
    showBusinessName,
    showTaxBreakdown,
    showCustomerName,
    showCustomerPhone,
    showTableNumber,
    isReprint,
    trimDecimals,
    languages,
  });
  const base = document.direction.base;
  const dir = base;
  const localeTag = LANGUAGES[lang]?.locale ?? lang;

  const header = getBlock(document, 'business-header') as BusinessHeaderBlock | undefined;
  const meta = getBlock(document, 'document-meta') as DocumentMetaBlock | undefined;
  const customer = getBlock(document, 'customer') as CustomerBlock | undefined;
  const itemsBlock = getBlock(document, 'item-table') as ItemTableBlock | undefined;
  const breakdown = getBlock(document, 'tax-breakdown') as TaxBreakdownBlock | undefined;
  const totals = getBlock(document, 'totals') as TotalsBlock | undefined;
  const payments = getBlock(document, 'payments') as PaymentsBlock | undefined;
  const messages = getBlock(document, 'message') as MessageBlock | undefined;

  // Presentation labels come from the document or fallback to shared catalog.
  const metaTableLabel = documentLabel(meta?.table?.label, 'pos.tableLabel', lang);
  const L = {
    billNumber: documentLabel(meta?.billNumberLabel, 'receipt.billNumber', lang),
    date: documentLabel(meta?.dateLabel, 'receipt.date', lang),
    table: stripLabelPlaceholder(metaTableLabel),
    customer: documentLabel(customer?.nameLabel, 'pos.customer', lang),
    customerNo: documentLabel(customer?.phoneLabel, 'print.numberShort', lang),
    rate: itemsBlock?.header.rate.primary ?? printLabelResolver('receipt.rate', lang),
    totalTax: surfaceLabel(totals?.tax?.label, 'pos.tax', 'receipt.totalTax', lang),
    deliveryCharge: surfaceLabel(totals?.deliveryCharge?.label, 'pos.delivery', 'receipt.deliveryCharge', lang),
    packagingCharge: documentLabel(totals?.packagingCharge?.label, 'pos.packaging', lang),
    grandTotal: surfaceLabel(totals?.grandTotal?.label, 'print.grandTotal', 'receipt.grandTotal', lang),
    taxDetails: breakdown?.heading.primary ?? printLabelResolver('receipt.taxDetails', lang),
    paymentsHeader: payments?.heading.primary ?? printLabelResolver('receipt.payments', lang),
    thankYou: surfaceLabel(messages?.thankYou, 'print.thankYouShort', 'receipt.thankYou', lang),
    taxIncluded: messages?.taxIncluded.primary ?? printLabelResolver('receipt.taxIncluded', lang),
    printBill: printLabelResolver('receipt.printBill', lang),
  };

  const invoiceNumberLabel = L.billNumber;
  const styles = getPaperStyles(paperSize);

  const items = itemsBlock?.rows ?? [];
  const fmtAmount = (value: number) => formatAmount(value, tenant, trimDecimals);
  const fmtQuantity = (value: number) => formatNumberForTenant(
    Number(value) || 0,
    tenant.country,
    { digits: tenant.number_digits },
  );

  const hasTax = (totals?.tax != null)
    || (breakdown != null && breakdown.lines.length > 0);

  const is58 = paperSize === 'thermal58';
  const resolvedCashier = cashierName
    || (bill as unknown as { cashier_name?: string }).cashier_name
    || (bill.order as unknown as { created_by_name?: string } | undefined)?.created_by_name
    || '';
  const rawOrderType = String(
    bill.order?.type
    || (bill.order as unknown as { order_type?: string } | undefined)?.order_type
    || ''
  ).toLowerCase();
  const orderTypeDisplay = rawOrderType === 'dine_in'
    ? 'Dine-In'
    : rawOrderType === 'takeaway'
      ? 'Takeaway'
      : rawOrderType === 'delivery'
        ? 'Delivery'
        : rawOrderType === 'online'
          ? 'Online'
          : '';
  const totalItemQty = items.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);

  return `<!DOCTYPE html>
<html lang="${localeTag}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(invoiceNumberLabel)} ${escapeHtml(meta?.invoiceNumber.text ?? '')}</title>
  <style>
    ${styles}
    @media print {
      .no-print { display: none !important; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="bill-container">
    ${messages?.reprintBanner ? `<div class="reprint-banner">${escapeHtml(messages.reprintBanner.primary)}</div>` : ''}
    ${messages?.onlineOrderBanner ? `<div class="online-order-banner">${escapeHtml(messages.onlineOrderBanner.label.primary)}${messages.onlineOrderBanner.platform.text ? `<div class="online-order-detail">${escapeHtml(messages.onlineOrderBanner.platform.text)}</div>` : ''}${messages.onlineOrderBanner.externalOrderId.text ? `<div class="online-order-detail">#${escapeHtml(messages.onlineOrderBanner.externalOrderId.text)}</div>` : ''}</div>` : ''}

    <!-- Store Header (matches Stitch 58mm / 80mm) -->
    <div class="header">
      ${header?.name ? `<h1>${escapeHtml(header.name.text)}</h1>` : (businessName || tenant.business_name ? `<h1>${escapeHtml(businessName || tenant.business_name)}</h1>` : '<h1>ORDER IT UP</h1>')}
      ${header?.address ? `<p>${escapeHtml(header.address.text).replace(/\n/g, '<br>')}</p>` : ''}
      ${header?.phone && header.phoneLabel ? `<p>${escapeHtml(header.phoneLabel.primary)}: ${directionalValue(header.phone, base)}</p>` : ''}
      ${header?.taxId ? `<p class="tax-id-line">${escapeHtml(header.taxId.label.primary)}: ${directionalValue(header.taxId.value, base)}</p>` : ''}
    </div>

    <!-- Order Metadata -->
    <div class="bill-details">
      <div class="meta-row">
        <span class="text-muted">${escapeHtml(invoiceNumberLabel)}</span>
        <span class="font-bold">${meta ? directionalValue(meta.invoiceNumber, base) : ''}</span>
      </div>
      ${orderTypeDisplay ? `<div class="meta-row"><span class="text-muted">Type</span><span class="font-semibold">${escapeHtml(orderTypeDisplay)}</span></div>` : ''}
      ${meta?.table ? `<div class="meta-row"><span class="text-muted">${escapeHtml(L.table)}</span><span class="font-semibold">${escapeHtml(meta.table.name.text)}</span></div>` : ''}
      <div class="meta-row">
        <span class="text-muted">${escapeHtml(L.date)}</span>
        <span>${meta ? escapeHtml(formatReceiptDate(meta.timestamp.text, tenant, LANGUAGES[lang]?.locale ?? lang)) : ''}</span>
      </div>
      ${resolvedCashier ? `<div class="meta-row"><span class="text-muted">Cashier:</span><span>${escapeHtml(resolvedCashier)}</span></div>` : ''}
      ${customer?.name ? `<div class="meta-row"><span class="text-muted">${escapeHtml(L.customer)}</span><span>${escapeHtml(customer.name.text)}</span></div>` : ''}
      ${customer?.phone ? `<div class="meta-row"><span class="text-muted">${escapeHtml(L.customerNo)}</span><span>${directionalValue(customer.phone, base)}</span></div>` : ''}
    </div>

    <!-- Items Table (58mm Compact: QTY ITEM / AMT | 80mm: ITEM / QTY / AMOUNT) -->
    ${is58 ? `
    <div class="items-head-58">
      <span>${escapeHtml(itemsBlock?.header.quantity.primary ?? 'QTY')} ${escapeHtml(itemsBlock?.header.item.primary ?? 'ITEM')}</span>
      <span>${escapeHtml(itemsBlock?.header.amount.primary ?? 'AMT')}</span>
    </div>
    <div class="items-list-58">
      ${items.map(row => `
        <div class="item-row-58">
          <span class="item-name-58">${fmtQuantity(row.quantity)}x ${escapeHtml(row.name.text)}${row.addons.length > 0 ? ` (${row.addons.map(a => `${escapeHtml(a.name.text)}${(a.quantity ?? 1) > 1 ? ` ×${escapeHtml(a.quantity)}` : ''}`).join(', ')})` : ''}${row.specialInstructions ? ` — ${escapeHtml(row.specialInstructions.text)}` : ''}</span>
          <span class="num">${fmtAmount(row.amount)}</span>
        </div>
      `).join('')}
    </div>
    ` : `
    <table class="items-table">
      <thead>
        <tr>
          <th style="width:52%">${escapeHtml(itemsBlock?.header.item.primary ?? 'ITEM')}</th>
          <th style="width:16%;text-align:center;">${escapeHtml(itemsBlock?.header.quantity.primary ?? 'QTY')}</th>
          <th style="width:32%" class="text-end">${escapeHtml(itemsBlock?.header.amount.primary ?? 'AMOUNT')}</th>
        </tr>
      </thead>
      <tbody>
        ${items.map(row => `
          <tr>
            <td>
              <div class="font-medium">${escapeHtml(row.name.text)}</div>
              <div class="text-muted">@ ${fmtAmount(row.unitPrice ?? 0)}</div>
              ${row.addons.length > 0 ? `<div class="text-muted">${row.addons.map(a => `+ ${escapeHtml(a.name.text)}${(a.quantity ?? 1) > 1 ? ` ×${escapeHtml(a.quantity)}` : ''}`).join(', ')}</div>` : ''}
              ${row.specialInstructions ? `<div class="text-italic">${escapeHtml(row.specialInstructions.text)}</div>` : ''}
            </td>
            <td class="num" style="text-align:center;">${fmtQuantity(row.quantity)}x</td>
            <td class="text-end num font-medium">${fmtAmount(row.amount)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
    `}

    <!-- Totals & Taxes -->
    <div class="totals-section">
      ${totals ? `
      ${totals.pointsEarned ? `<div class="total-line"><span class="text-muted">${escapeHtml(totals.pointsEarned.label.primary)}</span><span class="num">+${escapeHtml(totals.pointsEarned.points)} pts</span></div>` : ''}
      ${totals.pointsRedeemed ? `<div class="total-line"><span class="text-muted">${escapeHtml(totals.pointsRedeemed.label.primary)}</span><span class="num">-${escapeHtml(totals.pointsRedeemed.points)} pts</span></div>` : ''}
      ${totals.pointsBalance ? `<div class="total-line"><span class="text-muted">${escapeHtml(totals.pointsBalance.label.primary)}</span><span class="num">${escapeHtml(totals.pointsBalance.points)} pts</span></div>` : ''}
      <div class="total-line"><span class="text-muted">${escapeHtml(totals.subtotal.label.primary)}${is58 && totalItemQty > 0 ? ` (${escapeHtml(totalItemQty)} ${totalItemQty === 1 ? 'item' : 'items'})` : ''}</span><span class="num">${fmtAmount(totals.subtotal.amount)}</span></div>
      ${totals.discount ? `<div class="total-line"><span class="text-muted">${escapeHtml(totals.discount.label.primary)}</span><span class="num">-${fmtAmount(totals.discount.amount)}</span></div>` : ''}
      ${breakdown && breakdown.lines.length > 0 ? breakdown.lines.map((line) => `
        <div class="total-line"><span class="text-muted">${escapeHtml(line.rate === null ? line.label.primary : `${line.label.primary} (${line.rate}%)`)}</span><span class="num">${fmtAmount(line.amount)}</span></div>
      `).join('') : (totals.tax ? `<div class="total-line"><span class="text-muted">${escapeHtml(L.totalTax)}</span><span class="num">${fmtAmount(totals.tax.amount)}</span></div>` : '')}
      ${totals.serviceCharge ? `<div class="total-line"><span class="text-muted">${escapeHtml(totals.serviceCharge.label.primary)}</span><span class="num">${fmtAmount(totals.serviceCharge.amount)}</span></div>` : ''}
      ${totals.deliveryCharge ? `<div class="total-line"><span class="text-muted">${escapeHtml(L.deliveryCharge)}</span><span class="num">${fmtAmount(totals.deliveryCharge.amount)}</span></div>` : ''}
      ${totals.packagingCharge ? `<div class="total-line"><span class="text-muted">${escapeHtml(L.packagingCharge)}</span><span class="num">${fmtAmount(totals.packagingCharge.amount)}</span></div>` : ''}
      ` : ''}
    </div>

    ${totals ? `
    <div class="grand-total-row">
      <span>${escapeHtml(L.grandTotal).toUpperCase()}</span>
      <span class="num">${fmtAmount(totals.grandTotal.amount)}</span>
    </div>
    ` : ''}

    <!-- Payment Breakdown -->
    ${payments && payments.lines.length > 0 ? `
    <div class="payments-section">
      <div class="payments-heading">${escapeHtml(L.paymentsHeader).toUpperCase()}</div>
      ${payments.lines.map((line) => `
        <div class="total-line"><span class="text-muted">${escapeHtml(paymentLineLabel(line.label))}</span><span class="num">${fmtAmount(line.amount)}</span></div>
      `).join('')}
      ${!is58 ? `<div class="total-line font-semibold" style="padding-top:4px;margin-top:4px;border-top:1px dotted #dec1b2;"><span>Total Paid</span><span class="num">${fmtAmount(payments.lines.reduce((s, l) => s + l.amount, 0))}</span></div>` : ''}
    </div>
    ` : (bill.payment_details && Array.isArray(bill.payment_details) && bill.payment_details.length > 0 ? `
    <div class="payments-section">
      <div class="payments-heading">${escapeHtml(L.paymentsHeader).toUpperCase()}</div>
      <div class="total-line font-semibold"><span>Paid via ${escapeHtml(bill.payment_details.map((p: { method?: string }) => String(p.method || '').toUpperCase()).join(', '))}</span><span>PAID</span></div>
    </div>
    ` : '')}

    ${(() => {
      const isIndianTenant = (tenant.currency || 'INR').toUpperCase() === 'INR' || (tenant.country || 'IN').toUpperCase() === 'IN';
      if (!showUpiQr || !isIndianTenant || !upiVpa || (!upiQrSvg && !upiQrDataUrl)) return '';
      return `
      <div class="upi-payment-block">
        <div class="upi-title">SCAN TO PAY VIA UPI</div>
        <div class="upi-qr-frame">
          ${upiQrSvg ? `<div class="upi-qr-svg">${upiQrSvg}</div>` : `<img src="${escapeHtml(upiQrDataUrl!)}" alt="UPI QR Code" class="upi-qr-img" />`}
        </div>
        <div class="upi-vpa">${escapeHtml(upiVpa)}</div>
      </div>
      `;
    })()}

    <!-- Footer (matches Stitch: Thank you + 58mm Barcode + ORDER IT UP brand at bottom) -->
    <div class="footer">
      ${messages?.footerNote ? `<p class="thank-you">${escapeHtml(messages.footerNote.text)}</p>` : `<p class="thank-you">${escapeHtml(L.thankYou)}</p>`}
      ${hasTax ? `<p class="tax-note">${escapeHtml(L.taxIncluded)}</p>` : ''}
      ${is58 ? `
      <div class="barcode-wrap">
        <div class="barcode-bars">
          <span style="width:2px"></span><span style="width:1px"></span><span style="width:3px"></span><span style="width:1px"></span>
          <span style="width:2px"></span><span style="width:1px"></span><span style="width:1px"></span><span style="width:3px"></span>
          <span style="width:2px"></span><span style="width:1px"></span><span style="width:2px"></span><span style="width:3px"></span>
          <span style="width:1px"></span><span style="width:2px"></span><span style="width:1px"></span><span style="width:2px"></span>
          <span style="width:3px"></span><span style="width:1px"></span><span style="width:2px"></span><span style="width:1px"></span>
        </div>
        <div class="barcode-text">*${escapeHtml(meta?.invoiceNumber.text ?? bill.bill_number ?? '')}*</div>
      </div>
      ` : ''}
      <div class="footer-brand">ORDER IT UP</div>
    </div>
  </div>

  <div class="no-print" style="text-align:center;margin-top:20px;">
    <button onclick="window.print()" style="padding:10px 20px;font-size:16px;cursor:pointer;">${escapeHtml(L.printBill)}</button>
  </div>
</body>
</html>
  `;
}

// Helpers
/** Resolve the receipt language list through the shared policy bridge. */
function resolvePrintLanguages(opts: Pick<WebPrintOptions, 'language' | 'languages'>): ResolvedPrintLanguages {
  return opts.languages ?? resolveBillPrintLanguages(opts.language);
}

/** Read a semantic document label, retaining the canonical resolver fallback. */
function documentLabel(
  label: { primary: string } | null | undefined,
  conceptId: string,
  lang: Language,
): string {
  return label?.primary ?? printLabelResolver(conceptId, lang);
}

/** Retain browser wording while honoring semantic label override from merchant document. */
function surfaceLabel(
  semanticLabel: { primary: string } | null | undefined,
  semanticConceptId: string,
  browserConceptId: string,
  lang: Language,
): string {
  const semanticDefault = printLabelResolver(semanticConceptId, lang);
  return semanticLabel && semanticLabel.primary !== semanticDefault
    ? semanticLabel.primary
    : printLabelResolver(browserConceptId, lang);
}

/** Remove the semantic table label's interpolation token for a separate value cell. */
function stripLabelPlaceholder(label: string): string {
  return label.replace('{name}', '').replace(/[:：]\s*$/, '').trim();
}

/** Unknown payment methods keep their legacy capitalized literal rendering. */
function paymentLineLabel(label: { conceptId?: string; primary: string }): string {
  return label.conceptId !== undefined
    ? label.primary
    : label.primary.charAt(0).toUpperCase() + label.primary.slice(1);
}

function getPaperStyles(size: PaperSize): string {
  const baseStyles = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'JetBrains Mono', 'Courier New', Courier, monospace, -apple-system, sans-serif; font-variant-numeric: tabular-nums; font-size: 11px; line-height: 1.45; color: #1b1c1c; background: #fff; }
    .bill-container { max-width: 100%; margin: 0 auto; background: #fff; }
    .reprint-banner { text-align: center; font-size: 14px; font-weight: 800; letter-spacing: 2px; color: #dc2626; border: 2px dashed #dc2626; padding: 4px; margin-bottom: 8px; border-radius: 4px; }
    .online-order-banner { text-align: center; font-size: 13px; font-weight: 800; letter-spacing: 1px; border: 1.5px dashed #334155; padding: 5px; margin-bottom: 8px; border-radius: 4px; }
    .online-order-banner .online-order-detail { font-size: 10.5px; font-weight: normal; letter-spacing: normal; margin-top: 2px; }
    .header { text-align: center; padding-bottom: 10px; border-bottom: 1px dashed #dec1b2; }
    .header h1 { font-family: -apple-system, BlinkMacSystemFont, 'Geist', sans-serif; font-size: 15px; font-weight: 700; letter-spacing: -0.01em; color: #1b1c1c; text-transform: uppercase; margin-bottom: 3px; }
    .header p { font-size: 10.5px; color: #574237; line-height: 1.35; }
    .header .tax-id-line { font-weight: 600; color: #1b1c1c; margin-top: 2px; }
    .bill-details { padding: 8px 0; border-bottom: 1px dashed #dec1b2; font-size: 10.5px; }
    .meta-row { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
    .font-bold { font-weight: 700; }
    .font-semibold { font-weight: 600; }
    .font-medium { font-weight: 500; }
    .items-head-58 { display: flex; justify-content: space-between; padding: 6px 0 4px 0; font-size: 10px; font-weight: 700; border-bottom: 1px solid #dec1b2; }
    .items-list-58 { padding: 6px 0; border-bottom: 1px dashed #8a7265; font-size: 10.5px; }
    .item-row-58 { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; }
    .item-name-58 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .items-table { width: 100%; border-collapse: collapse; margin: 4px 0; font-size: 11px; }
    .items-table th { padding: 6px 2px 4px 2px; text-align: start; font-size: 10.5px; font-weight: 700; border-bottom: 1px dashed #dec1b2; }
    .items-table td { padding: 5px 2px; text-align: start; vertical-align: top; }
    .items-table tbody { border-bottom: 1px dashed #dec1b2; }
    .totals-section { padding: 8px 0; border-bottom: 1px dashed #dec1b2; font-size: 11px; break-inside: avoid; page-break-inside: avoid; }
    .total-line { display: flex; justify-content: space-between; padding: 1.5px 0; }
    .grand-total-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 2px solid #1b1c1c; font-size: 13px; font-weight: 700; color: #1b1c1c; break-inside: avoid; page-break-inside: avoid; }
    .payments-section { padding: 8px 0; border-bottom: 1px dashed #dec1b2; font-size: 10.5px; break-inside: avoid; page-break-inside: avoid; }
    .payments-heading { font-weight: 700; margin-bottom: 3px; }
    .footer { text-align: center; padding-top: 10px; break-inside: avoid; page-break-inside: avoid; }
    .thank-you { font-size: 11px; font-weight: 600; color: #1b1c1c; margin-bottom: 3px; }
    .tax-note { font-size: 9.5px; color: #574237; margin-top: 2px; }
    .footer-brand { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #dec1b2; font-family: -apple-system, BlinkMacSystemFont, 'Geist', sans-serif; font-size: 16px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #1b1c1c; }
    .barcode-wrap { padding-top: 6px; display: flex; flex-direction: column; align-items: center; }
    .barcode-bars { height: 22px; width: 132px; display: flex; align-items: stretch; justify-content: center; gap: 1.5px; }
    .barcode-bars span { display: block; background: #1b1c1c; }
    .barcode-text { font-size: 9px; letter-spacing: 0.14em; color: #574237; margin-top: 2px; }
    .text-end { text-align: end !important; }
    .num { unicode-bidi: isolate; white-space: nowrap; }
    .ltr { direction: ltr; unicode-bidi: isolate; }
    .text-muted { color: #574237; font-size: 10px; }
    .text-italic { font-style: italic; color: #574237; font-size: 10px; }
    .upi-payment-block { text-align: center; padding: 12px 0 4px 0; break-inside: avoid; page-break-inside: avoid; }
    .upi-title { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; color: #574237; text-transform: uppercase; margin-bottom: 6px; }
    .upi-qr-frame { display: inline-block; padding: 6px; border: 1px solid #1b1c1c; background: #ffffff; }
    .upi-qr-img, .upi-qr-svg svg { width: 96px; height: 96px; display: block; margin: 0 auto; }
    .upi-vpa { font-size: 10px; color: #574237; margin-top: 4px; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .no-print { display: none !important; }
    }
  `;

  switch (size) {
    case 'thermal58':
      return baseStyles + `
        .bill-container { padding: 12px 10px; max-width: 58mm; font-size: 10.5px; }
        .header h1 { font-size: 13px; }
        .grand-total-row { font-size: 12px; border-bottom: 1px dashed #8a7265; }
        .upi-qr-img, .upi-qr-svg svg { width: 84px; height: 84px; }
      `;
    case 'thermal80':
      return baseStyles + `
        .bill-container { padding: 16px 14px; max-width: 80mm; font-size: 11.5px; }
        .header h1 { font-size: 15px; }
      `;
    default:
      return baseStyles;
  }
}

/** Format amount per tenant currency display, digit mode, and trimDecimals prefs. */
function formatAmount(value: number, tenant: ReceiptTenant, trimDecimals = false): string {
  const numeric = Number.isFinite(Number(value)) ? Number(value) : 0;
  const prefs = { currencyDisplay: tenant.currency_display, digits: tenant.number_digits };
  const fractionDigits = getCurrencyFractionDigits(tenant.currency ?? 'INR');
  const factor = 10 ** fractionDigits;
  const hasDecimals = fractionDigits > 0 && Math.round(numeric * factor) % factor !== 0;
  const isToman =
    (tenant.currency === 'IRR' || (!tenant.currency && tenant.country === 'IR')) &&
    (tenant.currency_display === 'toman' || tenant.currency_display === 'toman_short');

  // trimDecimals hides trailing .00 only when there is no fractional part.
  if (trimDecimals && !hasDecimals && !isToman) {
    const locale = getCountryByCode(tenant.country ?? 'IN')?.locale ?? 'en-US';
    const numberingSystem = tenant.number_digits === 'latin' ? 'latn' : undefined;
    const currency = tenant.currency || 'INR';
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        currencyDisplay: getCurrencySymbol(currency, locale) === currency ? 'code' : 'narrowSymbol',
        ...(numberingSystem ? { numberingSystem } : {}),
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(numeric);
    } catch {
      return formatCurrencyForTenant(numeric, tenant.country, tenant.currency, prefs);
    }
  }

  return formatCurrencyForTenant(numeric, tenant.country, tenant.currency, prefs);
}

function formatReceiptDate(iso: string, tenant: ReceiptTenant, locale?: string): string {
  if (!iso) return '';
  try {
    const d = parseDbTimestamp(iso);
    if (isNaN(d.getTime())) return iso;
    return formatDateForTenant(
      d,
      tenant.country,
      tenant.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      { digits: tenant.number_digits, calendar: tenant.calendar },
      { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
      locale,
    );
  } catch {
    return iso;
  }
}
