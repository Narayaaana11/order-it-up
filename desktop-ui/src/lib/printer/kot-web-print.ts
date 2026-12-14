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
import { parseDbTimestamp } from '@/lib/utils';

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
    created_by_name?: string | null;
    online_platform?: string | null;
    external_order_id?: string | null;
  };
  // Header facts annotated by the direction kernel.
  const orderNumber = directionalText(String(order.order_number ?? ''), base);
  const createdAt = String(order.created_at || cloudOrder.ordered_at || '');
  const stationName = String(opts.stationName ?? '').trim() || 'MAIN KITCHEN';

  const orderType = resolveOrderType(order.type || cloudOrder.order_type, lang, tr);
  const rawOrderType = String(order.type || cloudOrder.order_type || '').toLowerCase();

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

  const qtyFontSize = paperWidth === 58 ? '14px' : '17px';
  const nameFontSize = paperWidth === 58 ? '12px' : '15px';
  const modFontSize = paperWidth === 58 ? '10px' : '11.5px';

  const sansFont = "-apple-system,BlinkMacSystemFont,'Geist','Segoe UI',Roboto,sans-serif";
  const monoFont = "'JetBrains Mono','Courier New',monospace";

  const itemRows = items.length > 0
    ? items.map((item) => `
        <div style="margin:10px 0;">
          <div style="display:flex;align-items:flex-start;gap:8px;line-height:1.3;">
            <span style="font-family:${monoFont};font-size:${qtyFontSize};font-weight:800;color:#1b1c1c;flex-shrink:0;">${escapeHtml(item.quantity)}x</span>
            <span style="font-family:${sansFont};font-size:${nameFontSize};font-weight:700;color:#1b1c1c;">${directionalValue(item.name, base)}</span>
          </div>
          ${item.addons.map((addon) => {
            const qty = ('quantity' in addon && typeof addon.quantity === 'number' && addon.quantity) || 1;
            const suffix = qty > 1 ? ` x${qty}` : '';
            return `<div style="padding-inline-start:28px;font-size:${modFontSize};font-weight:500;color:#574237;margin-top:3px;display:flex;align-items:center;gap:5px;"><span style="color:#9b4500;font-weight:700;">&#8627;</span><span>${escapeHtml(addon.name)}${escapeHtml(suffix)}</span></div>`;
          }).join('')}
          ${item.specialInstructions ? `<div style="padding-inline-start:28px;font-size:${modFontSize};font-style:italic;color:#574237;margin-top:3px;display:flex;align-items:center;gap:5px;"><span style="color:#9b4500;font-weight:700;">&#8627;</span><span>${directionalValue(item.specialInstructions, base)}</span></div>` : ''}
        </div>
      `).join('')
    : `<div style="margin:${padding} 0;color:#574237;">${escapeHtml(tr('print.kot.noPendingItems'))}</div>`;

  const tableName = order.table?.name || cloudOrder.table_number || '';
  const customerName = order.customer?.name || cloudOrder.customer_name || '';
  const serverName = cloudOrder.created_by_name || '';
  const platformTag = cloudOrder.online_platform
    ? `${cloudOrder.online_platform}${cloudOrder.external_order_id ? ` #${cloudOrder.external_order_id}` : ''}`
    : '';
  const badgeParts = [
    orderType,
    tableName ? `${labelWithoutPlaceholder(tr('pos.tableLabel'))} ${tableName}` : '',
    platformTag,
  ].filter(Boolean);

  const formattedTime = formatTime(createdAt, locale, timezone ? { timeZone: timezone } : undefined);
  const formattedDate = (() => {
    if (!createdAt) return '';
    try {
      const parsed = parseDbTimestamp(createdAt);
      if (Number.isNaN(parsed.getTime())) return '';
      return new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        ...(timezone ? { timeZone: timezone } : {}),
      }).format(parsed);
    } catch {
      return '';
    }
  })();
  const dateTimeLine = [formattedDate, formattedTime].filter(Boolean).join(' • ');
  const isPackedOrder = ['takeaway', 'delivery', 'online'].includes(rawOrderType);
  const orderNotes = order.special_instructions ? directionalText(String(order.special_instructions), base) : null;
  const badgeIconSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#9b4500" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`;
  const checklistItems = [
    { label: 'Cutlery & Napkins', checked: true },
    { label: 'Condiments & Sauces', checked: true },
    { label: 'Tamper-Proof Seal', checked: false },
    { label: `${platformTag || 'Order'} Bag Verified`, checked: false },
  ];

  return `
    <div class="kot-container" dir="${base}" style="width:100%;max-width:${paperWidthCss};min-width:0;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;text-align:start;padding:${paperWidth === 58 ? '12px 10px' : '16px 14px'};font-family:${sansFont};font-size:${fontSize};color:#1b1c1c;background:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
      <div style="text-align:center;border-bottom:2px dashed #dec1b2;padding-bottom:14px;margin-bottom:10px;">
        <div style="font-family:${monoFont};font-size:10px;text-transform:uppercase;letter-spacing:0.12em;color:#574237;font-weight:600;">${directionalValue(directionalText(stationName, base), base)} &bull; ${paperWidth}MM</div>
        <h2 style="margin:4px 0 0 0;font-family:${sansFont};font-size:${paperWidth === 58 ? '22px' : '26px'};font-weight:800;letter-spacing:-0.025em;color:#1b1c1c;line-height:1.1;">KOT #${directionalValue(orderNumber, base)}</h2>
        <span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;">${escapeHtml(tr('print.kot.banner'))}</span>
        ${badgeParts.length > 0 ? `<div style="margin-top:10px;display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;background:#ffdbc9;border:1px solid #ffb68e;font-size:11px;font-weight:700;color:#331200;">${badgeIconSvg}<span>${escapeHtml(badgeParts.join(' • '))}</span></div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px dashed #dec1b2;font-family:${monoFont};font-size:10.5px;color:#574237;">
        <span>${escapeHtml(dateTimeLine || formatOrderNumberLabel(tr('pos.orderNumber'), orderNumber, base))}</span>
        ${serverName ? `<span style="font-weight:600;color:#1b1c1c;">Server: ${escapeHtml(serverName)}</span>` : (customerName ? `<span style="font-weight:600;color:#1b1c1c;">${escapeHtml(tr('pos.customer'))}: ${directionalValue(directionalText(String(customerName), base), base)}</span>` : '')}
      </div>
      ${serverName && customerName ? `<p style="margin:0 0 8px 0;font-size:10.5px;color:#574237;">${escapeHtml(tr('pos.customer'))}: <strong style="color:#1b1c1c;">${directionalValue(directionalText(String(customerName), base), base)}</strong></p>` : ''}
      <div style="padding:4px 0 8px 0;border-bottom:2px dashed #dec1b2;">
        ${itemRows}
      </div>
      ${orderNotes ? `<div style="margin-top:10px;padding:6px 8px;border:1px dashed #dec1b2;border-radius:4px;font-size:10.5px;color:#574237;"><strong style="color:#1b1c1c;">Note:</strong> ${directionalValue(orderNotes, base)}</div>` : ''}
      ${isPackedOrder ? `
      <div style="padding-top:12px;font-size:11px;color:#1b1c1c;">
        <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px;">
          <span>Packing &amp; Cutlery Checklist</span>
          <span style="font-family:${monoFont};font-size:10px;color:#574237;font-weight:500;">${escapeHtml(checklistItems.length)} items</span>
        </div>
        <div style="space-y:6px;line-height:1.7;">
          ${checklistItems.map((entry) => `<div style="display:flex;align-items:center;gap:8px;"><span style="display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;border-radius:3px;border:1px solid ${entry.checked ? '#9b4500' : '#8a7265'};background:${entry.checked ? '#9b4500' : '#ffffff'};color:#ffffff;font-size:9px;font-weight:700;flex-shrink:0;">${entry.checked ? '&#10003;' : ''}</span><span style="font-weight:500;color:#1b1c1c;">${escapeHtml(entry.label)}</span></div>`).join('')}
        </div>
      </div>
      ` : ''}
      <div style="margin-top:14px;padding-top:10px;border-top:1px dashed #dec1b2;text-align:center;">
        <p style="margin:0;font-family:${monoFont};font-size:10.5px;color:#574237;">*** END OF KOT #${directionalValue(orderNumber, base)} ***</p>
        <p style="margin:6px 0 0 0;font-family:${sansFont};font-size:16px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#1b1c1c;">ORDER IT UP</p>
      </div>
    </div>
  `;
}
