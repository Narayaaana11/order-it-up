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

  const itemRows = items.length > 0
    ? items.map((item) => `
        <div style="margin:10px 0;">
          <div style="display:flex;align-items:flex-start;gap:8px;line-height:1.3;">
            <span style="font-size:${qtyFontSize};font-weight:800;color:#1b1c1c;flex-shrink:0;">${escapeHtml(item.quantity)}x</span>
            <span style="font-size:${nameFontSize};font-weight:700;color:#1b1c1c;">${directionalValue(item.name, base)}</span>
          </div>
          ${item.addons.map((addon) => {
            const qty = ('quantity' in addon && typeof addon.quantity === 'number' && addon.quantity) || 1;
            const suffix = qty > 1 ? ` x${qty}` : '';
            return `<div style="padding-inline-start:28px;font-size:${modFontSize};font-weight:500;color:#574237;margin-top:3px;display:flex;align-items:center;gap:5px;"><span style="color:#b34300;font-weight:700;">&#8627;</span><span>${escapeHtml(addon.name)}${escapeHtml(suffix)}</span></div>`;
          }).join('')}
          ${item.specialInstructions ? `<div style="padding-inline-start:28px;font-size:${modFontSize};font-style:italic;color:#574237;margin-top:3px;display:flex;align-items:center;gap:5px;"><span style="color:#b34300;font-weight:700;">&#8627;</span><span>${directionalValue(item.specialInstructions, base)}</span></div>` : ''}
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
  const isPackedOrder = ['takeaway', 'delivery', 'online'].includes(rawOrderType);
  const orderNotes = order.special_instructions ? directionalText(String(order.special_instructions), base) : null;

  return `
    <div class="kot-container" dir="${base}" style="width:100%;max-width:${paperWidthCss};min-width:0;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;text-align:start;padding:${paperWidth === 58 ? '12px 10px' : '16px 14px'};font-family:'JetBrains Mono','Courier New',monospace;font-size:${fontSize};color:#1b1c1c;background:#ffffff;">
      <div style="text-align:center;border-bottom:2px dashed #dec1b2;padding-bottom:12px;margin-bottom:10px;">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.12em;color:#574237;font-weight:700;">${directionalValue(directionalText(stationName, base), base)} &bull; ${paperWidth}MM</div>
        <h2 style="margin:4px 0 2px 0;font-size:${paperWidth === 58 ? '20px' : '24px'};font-weight:800;letter-spacing:-0.02em;color:#1b1c1c;">KOT #${directionalValue(orderNumber, base)}</h2>
        <div style="font-size:9.5px;text-transform:uppercase;letter-spacing:0.08em;color:#574237;font-weight:600;">${escapeHtml(tr('print.kot.banner'))}</div>
        ${badgeParts.length > 0 ? `<div style="margin-top:8px;display:inline-block;padding:3px 10px;border-radius:999px;background:#ffdbc9;border:1px solid #f5be9f;font-size:10.5px;font-weight:700;color:#7e2d00;">${escapeHtml(badgeParts.join(' • '))}</div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px dashed #dec1b2;font-size:10.5px;color:#574237;">
        <span>${escapeHtml(formattedTime || formatOrderNumberLabel(tr('pos.orderNumber'), orderNumber, base))}</span>
        ${serverName ? `<span style="font-weight:600;color:#1b1c1c;">Server: ${escapeHtml(serverName)}</span>` : (customerName ? `<span style="font-weight:600;color:#1b1c1c;">${escapeHtml(tr('pos.customer'))}: ${directionalValue(directionalText(String(customerName), base), base)}</span>` : '')}
      </div>
      ${serverName && customerName ? `<p style="margin:0 0 8px 0;font-size:10.5px;color:#574237;">${escapeHtml(tr('pos.customer'))}: <strong style="color:#1b1c1c;">${directionalValue(directionalText(String(customerName), base), base)}</strong></p>` : ''}
      <div style="padding:4px 0 8px 0;border-bottom:2px dashed #dec1b2;">
        ${itemRows}
      </div>
      ${orderNotes ? `<div style="margin-top:10px;padding:6px 8px;border:1px dashed #dec1b2;border-radius:4px;font-size:10.5px;color:#574237;"><strong style="color:#1b1c1c;">Note:</strong> ${directionalValue(orderNotes, base)}</div>` : ''}
      ${isPackedOrder ? `
      <div style="padding-top:10px;font-size:10.5px;color:#1b1c1c;">
        <div style="display:flex;justify-content:space-between;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">
          <span>Packing &amp; Cutlery</span>
          <span style="color:#574237;font-weight:500;">${escapeHtml(items.length)} items</span>
        </div>
        <div style="color:#574237;line-height:1.5;">
          <div>[ ] Cutlery &amp; Napkins</div>
          <div>[ ] Tamper-Proof Seal</div>
        </div>
      </div>
      ` : ''}
      <div style="margin-top:14px;padding-top:10px;border-top:1px dashed #dec1b2;text-align:center;">
        <p style="margin:0;font-size:10px;color:#574237;">*** END OF KOT #${directionalValue(orderNumber, base)} ***</p>
        <p style="margin:6px 0 0 0;font-size:16px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#1b1c1c;">ORDER IT UP</p>
      </div>
    </div>
  `;
}
