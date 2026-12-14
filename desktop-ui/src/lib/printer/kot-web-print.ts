/** Semantic Kitchen Order Ticket HTML renderer for the browser print dialog. */

import type { Order } from '@/lib/types';
import { createTranslator } from 'use-intl/core';
import { getCachedMessages } from '@/lib/i18n/loader';
import { LANGUAGES, getLanguageDirection, type Language } from '@/lib/i18n/languages';
import { defaultPrintLanguagePolicy, resolveKotLanguage } from '@print/policy';
import { directionalText, isKotItemPending, type DirectionalText } from '@print/document';
import { containsRtlScript } from '@print/direction';
import type { TextDirection } from '@print/types';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useAuthStore } from '@/store/auth';
import { formatTime } from './format-date';
import { escapeHtml } from './web-print';

export interface KotWebPrintOptions {
  /** 58 mm or 80mm paper. Controls font sizing. Default: 58 */
  paperWidth?: 58 | 80;
  /** UI/receipt language (defaults to the client KOT language policy). */
  language?: Language;
  /** Kitchen station name to print on the ticket. */
  stationName?: string;
  /** Store timezone used for business-local time formatting. */
  timezone?: string;
}

/** Resolve the KOT ticket language: fixed policy language or the UI language. */
export function resolveKotTicketLanguage(language?: Language): Language {
  if (language) return language;
  try {
    const store = usePosSettingsStore.getState();
    const uiLanguage = store.language;
    return resolveKotLanguage(store.kotLanguagePolicy ?? defaultPrintLanguagePolicy(), uiLanguage) as Language;
  } catch {
    return 'en';
  }
}
function translatorFor(lang: Language): ((key: string) => string) {
  const locale = LANGUAGES[lang]?.locale ?? 'en';
  const messages = getCachedMessages(lang) ?? getCachedMessages('en') ?? {};
  return createTranslator({ locale, messages }) as unknown as (key: string) => string;
}

/** Render one kernel-annotated value with bidi-isolated LTR span inside RTL tickets. */
function directionalValue(value: DirectionalText, base: TextDirection): string {
  if (value.direction === 'ltr' && base === 'rtl') {
    return `<span dir="ltr" style="direction:ltr;unicode-bidi:isolate;">${escapeHtml(value.text)}</span>`;
  }
  return escapeHtml(value.text);
}

function detectTicketDirection(lang: Language): TextDirection {
  try {
    return getLanguageDirection(lang);
  } catch {
    const sample = translatorFor(lang)('print.kot.banner');
    return containsRtlScript(sample) ? 'rtl' : 'ltr';
  }
}

/** Strip the `{name}` placeholder (and its separator) from an interpolated label. */
function labelWithoutPlaceholder(label: string): string {
  return label.replace('{name}', '').replace(/[:：]\s*$/, '').trim();
}

function formatOrderNumberLabel(label: string, orderNumber: DirectionalText, base: TextDirection): string {
  const placeholder = '{number}';
  const position = label.indexOf(placeholder);
  if (position === -1) return escapeHtml(label + ': ') + directionalValue(orderNumber, base);
  return escapeHtml(label.slice(0, position)) + directionalValue(orderNumber, base) + escapeHtml(label.slice(position + placeholder.length));
}

function resolveKotTimezone(timezone?: string): string | undefined {
  if (timezone) return timezone;
  try {
    return useAuthStore.getState().currentTenant?.timezone ?? undefined;
  } catch {
    return undefined;
  }
}

function resolveOrderType(type: unknown, language: Language, tr: (key: string) => string): string {
  const keys: Record<string, string> = {
    dine_in: 'pos.orderTypeDineIn',
    delivery: 'pos.orderTypeDelivery',
    online: 'pos.orderTypeOnline',
    takeaway: 'pos.orderTypeTakeaway',
  };
  const normalized = String(type ?? '').trim();
  const key = keys[normalized];
  if (!key) return normalized.replace(/_/g, ' ').toUpperCase();
  return tr(key);
}

/** Generate the semantic KOT HTML fragment (without opening a print dialog). */
export function generateKotHtml(
  order: Order,
  opts: KotWebPrintOptions = {}
): string {
  const paperWidth = opts.paperWidth ?? 58;
  const lang = resolveKotTicketLanguage(opts.language);
  const tr = translatorFor(lang);
  const base = detectTicketDirection(lang);
  const timezone = resolveKotTimezone(opts.timezone);

  const fontSize = paperWidth === 58 ? '10px' : '12px';
  const padding = paperWidth === 58 ? '4px' : '6px';
  const paperWidthCss = paperWidth === 58 ? '58mm' : '80mm';
  const locale = LANGUAGES[lang]?.locale ?? 'en-US';

  const cloudOrder = order as unknown as {
    ordered_at?: string;
    order_type?: string;
    table_number?: string | null;
    customer_name?: string | null;
  };
  // Header facts annotated by the direction kernel.
  const orderNumber = directionalText(String(order.order_number ?? ''), base);
  const createdAt = String(order.created_at || cloudOrder.ordered_at || '');
  const stationName = String(opts.stationName ?? '');

  const orderType = resolveOrderType(order.type || cloudOrder.order_type, lang, tr);

  const items = (order.items ?? [])
    .filter((item) => isKotItemPending(item.status))
    .map((item) => ({
      name: directionalText(String(item.product_name ?? ''), base),
      quantity: Number(item.quantity) || 0,
      addons: (Array.isArray(item.addons) ? item.addons : []).filter((addon) => addon?.name),
      specialInstructions: item.special_instructions
        ? directionalText(String(item.special_instructions), base)
        : null,
    }));

  const itemRows = items.length > 0
    ? items.map((item) => `
        <div style="margin:${padding} 0;padding-bottom:4px;">
          <div style="font-weight:800;font-size:${paperWidth === 58 ? '12px' : '14px'};line-height:1.3;">
            <span style="margin-inline-end:6px;">${escapeHtml(item.quantity)}x</span>${directionalValue(item.name, base)}
          </div>
          ${item.addons.map((addon) => {
            const qty = ('quantity' in addon && typeof addon.quantity === 'number' && addon.quantity) || 1;
            const suffix = qty > 1 ? ` x${qty}` : '';
            return `<div style="padding-inline-start:1.25em;font-size:${paperWidth === 58 ? '10px' : '11px'};color:#334155;margin-top:2px;">&#8627; ${escapeHtml(addon.name)}${escapeHtml(suffix)}</div>`;
          }).join('')}
          ${item.specialInstructions ? `<div style="padding-inline-start:1.25em;font-size:${paperWidth === 58 ? '10px' : '11px'};font-style:italic;color:#334155;margin-top:2px;">&#8627; ${directionalValue(item.specialInstructions, base)}</div>` : ''}
        </div>
      `).join('')
    : `<div style="margin:${padding} 0;">${escapeHtml(tr('print.kot.noPendingItems'))}</div>`;

  const tableName = order.table?.name || cloudOrder.table_number || '';
  const customerName = order.customer?.name || cloudOrder.customer_name || '';
  const badgeParts = [orderType, tableName ? `${labelWithoutPlaceholder(tr('pos.tableLabel'))} ${tableName}` : ''].filter(Boolean);

  return `
    <div class="kot-container" dir="${base}" style="width:100%;max-width:${paperWidthCss};min-width:0;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;text-align:start;padding:${padding};font-family:'JetBrains Mono','Courier New',monospace;font-size:${fontSize};color:#0f172a;">
      <div style="text-align:center;border-bottom:2px dashed #334155;padding-bottom:6px;margin-bottom:6px;">
        ${stationName ? `<div style="font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#475569;font-weight:700;">${directionalValue(directionalText(stationName, base), base)} &bull; ${paperWidth}MM</div>` : ''}
        <h2 style="margin:2px 0 4px 0;font-size:${paperWidth === 58 ? '16px' : '20px'};font-weight:900;letter-spacing:-0.3px;">${escapeHtml(tr('print.kot.banner'))}</h2>
        ${badgeParts.length > 0 ? `<div style="display:inline-block;padding:2px 8px;border-radius:999px;background:#fff3e8;border:1px solid #fdba74;font-size:10px;font-weight:700;color:#9a3412;">${escapeHtml(badgeParts.join(' • '))}</div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:#475569;margin-bottom:4px;">
        <span style="font-weight:700;color:#0f172a;">${formatOrderNumberLabel(tr('pos.orderNumber'), orderNumber, base)}</span>
        <span>${escapeHtml(formatTime(createdAt, locale, timezone ? { timeZone: timezone } : undefined))}</span>
      </div>
      ${customerName ? `<p style="margin:2px 0;font-size:10px;color:#334155;">${escapeHtml(tr('pos.customer'))}: ${directionalValue(directionalText(String(customerName), base), base)}</p>` : ''}
      <hr style="border:none;border-top:1px dashed #94a3b8;margin:${padding} 0;">
      ${itemRows}
      <div style="margin-top:10px;padding-top:8px;border-top:1px dashed #dec1b2;text-align:center;">
        <p style="margin:0;font-size:10px;color:#574237;">${escapeHtml(`*** ${tr('print.kot.end')} ***`)}</p>
        <p style="margin:6px 0 0 0;font-size:15px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#1b1c1c;">ORDER IT UP</p>
      </div>
    </div>
  `;
}
