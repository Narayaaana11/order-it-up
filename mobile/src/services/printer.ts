import { Platform, Share } from "react-native";
import { getSecureItem, setSecureItem } from "./storage";

const KEY_PRINTER_CONFIG = "oiu_printer_config";

export type PrinterTransport = "share" | "lan_tcp";

export interface PrinterConfig {
  transport: PrinterTransport;
  host: string;
  port: number;
  paperWidth: 58 | 80;
}

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  transport: "share",
  host: "192.168.1.200",
  port: 9100,
  paperWidth: 80,
};

export interface PrintableReceipt {
  businessName: string;
  address?: string;
  phone?: string;
  gstin?: string;
  billHeader?: string;
  billFooter?: string;
  upiId?: string;
  showUpiQr?: boolean;
  customerName?: string | null;
  customerPhone?: string | null;
  orderNumber: string;
  tableName?: string | null;
  orderType: string;
  items: Array<{ name: string; quantity: number; unitPrice: number; notes?: string }>;
  subtotal: number;
  cgst: number;
  sgst: number;
  cgstRate?: number;
  sgstRate?: number;
  gstEnabled?: boolean;
  discount: number;
  grandTotal: number;
  paymentMethod?: string | null;
}

export async function getPrinterConfig(): Promise<PrinterConfig> {
  const raw = await getSecureItem(KEY_PRINTER_CONFIG);
  if (!raw) return DEFAULT_PRINTER_CONFIG;
  try {
    return { ...DEFAULT_PRINTER_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export async function savePrinterConfig(config: PrinterConfig): Promise<void> {
  await setSecureItem(KEY_PRINTER_CONFIG, JSON.stringify(config));
}

export function formatReceiptText(receipt: PrintableReceipt, paperWidth: 58 | 80 = 80): string {
  const cols = paperWidth === 58 ? 32 : 42;
  const divider = "-".repeat(cols);
  const padLine = (left: string, right: string) => {
    const space = Math.max(1, cols - left.length - right.length);
    return `${left}${" ".repeat(space)}${right}`;
  };

  const lines: string[] = [receipt.businessName.toUpperCase()];
  if (receipt.address) lines.push(receipt.address);
  if (receipt.phone) lines.push(`Ph: ${receipt.phone}`);
  if (receipt.gstin) lines.push(`GSTIN: ${receipt.gstin}`);
  if (receipt.billHeader) lines.push(receipt.billHeader);
  lines.push(divider);
  lines.push(`Order: #${receipt.orderNumber}`);
  lines.push(receipt.tableName ? `Table: ${receipt.tableName}` : `Type: ${receipt.orderType}`);
  lines.push(divider);

  for (const item of receipt.items) {
    lines.push(
      padLine(
        `${item.quantity}x ${item.name}`.slice(0, cols - 10),
        `Rs.${(item.unitPrice * item.quantity).toFixed(2)}`
      )
    );
    if (item.notes) {
      lines.push(`  * ${item.notes}`.slice(0, cols));
    }
  }

  lines.push(divider);
  lines.push(padLine("Subtotal", `Rs.${receipt.subtotal.toFixed(2)}`));
  if (receipt.gstEnabled !== false) {
    const cgstLbl = `CGST (${receipt.cgstRate ?? 2.5}%)`;
    const sgstLbl = `SGST (${receipt.sgstRate ?? 2.5}%)`;
    lines.push(padLine(cgstLbl, `Rs.${receipt.cgst.toFixed(2)}`));
    lines.push(padLine(sgstLbl, `Rs.${receipt.sgst.toFixed(2)}`));
  }

  if (receipt.discount > 0) {
    lines.push(padLine("Discount", `-Rs.${receipt.discount.toFixed(2)}`));
  }
  lines.push(divider);
  lines.push(padLine("GRAND TOTAL", `Rs.${receipt.grandTotal.toFixed(2)}`));
  if (receipt.paymentMethod) {
    lines.push(padLine("Paid via", receipt.paymentMethod.toUpperCase()));
  }
  lines.push(divider);
  lines.push(receipt.billFooter || "Thank you for dining with us!");
  return lines.join("\n");
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function generateOfflineQrSvg(value: string): Promise<string> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const QRCode = require("qrcode") as {
      toString: (
        text: string,
        opts: { type: "svg"; margin?: number; width?: number }
      ) => Promise<string>;
    };
    return await QRCode.toString(value, { type: "svg", margin: 0, width: 120 });
  } catch {
    return "";
  }
}

export function generateDesktopBillHtml(
  receipt: PrintableReceipt,
  paperWidth: 58 | 80 = 80,
  qrSvg?: string
): string {
  const is58 = paperWidth === 58;
  const effectiveVpa = receipt.upiId || "orderitup@upi";
  const cleanBiz = receipt.businessName.replace(/[^a-zA-Z0-9 ]/g, "").trim() || "Restaurant";
  const upiUri = `upi://pay?pa=${encodeURIComponent(effectiveVpa)}&pn=${encodeURIComponent(
    cleanBiz
  )}&am=${receipt.grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
    `Bill ${receipt.orderNumber}`
  )}&tr=${encodeURIComponent(receipt.orderNumber)}`;
  const nowStr = new Date().toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const showQr = receipt.showUpiQr !== false && Boolean(qrSvg);

  const itemsHtml = is58
    ? `
      <div class="items-head-58"><span>QTY ITEM</span><span>AMT</span></div>
      <div class="items-list-58">
        ${receipt.items
          .map(
            (row) => `
          <div class="item-row-58">
            <span class="item-name-58">${row.quantity}x ${escapeHtml(row.name)}</span>
            <span class="num">₹${(row.unitPrice * row.quantity).toFixed(2)}</span>
          </div>
          ${row.notes ? `<div class="text-italic">${escapeHtml(row.notes)}</div>` : ""}
        `
          )
          .join("")}
      </div>
    `
    : `
      <table class="items-table">
        <thead>
          <tr>
            <th style="width:52%">ITEM</th>
            <th style="width:16%;text-align:center;">QTY</th>
            <th style="width:32%" class="text-end">AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          ${receipt.items
            .map(
              (row) => `
            <tr>
              <td>
                <div class="font-medium">${escapeHtml(row.name)}</div>
                <div class="text-muted">@ ₹${row.unitPrice.toFixed(2)}</div>
                ${row.notes ? `<div class="text-italic">${escapeHtml(row.notes)}</div>` : ""}
              </td>
              <td class="num" style="text-align:center;">${row.quantity}x</td>
              <td class="text-end num font-medium">₹${(row.unitPrice * row.quantity).toFixed(2)}</td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Bill #${escapeHtml(receipt.orderNumber)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'JetBrains Mono', 'Courier New', Courier, monospace, sans-serif; font-variant-numeric: tabular-nums; font-size: ${is58 ? "10.5px" : "11.5px"}; line-height: 1.45; color: #1b1c1c; background: #fff; }
    .bill-container { max-width: ${is58 ? "58mm" : "80mm"}; margin: 0 auto; padding: ${is58 ? "12px 10px" : "16px 14px"}; background: #fff; }
    .header { text-align: center; padding-bottom: 10px; border-bottom: 1px dashed #dec1b2; }
    .header h1 { font-size: ${is58 ? "13px" : "15px"}; font-weight: 700; letter-spacing: -0.01em; color: #1b1c1c; text-transform: uppercase; margin-bottom: 3px; }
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
    .totals-section { padding: 8px 0; border-bottom: 1px dashed #dec1b2; font-size: 11px; }
    .total-line { display: flex; justify-content: space-between; padding: 1.5px 0; }
    .grand-total-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 2px solid #1b1c1c; font-size: ${is58 ? "12px" : "13px"}; font-weight: 700; color: #1b1c1c; }
    .payments-section { padding: 8px 0; border-bottom: 1px dashed #dec1b2; font-size: 10.5px; }
    .payments-heading { font-weight: 700; margin-bottom: 3px; }
    .upi-payment-block { text-align: center; padding: 12px 0 4px 0; }
    .upi-title { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; color: #574237; text-transform: uppercase; margin-bottom: 6px; }
    .upi-qr-frame { display: inline-block; padding: 6px; border: 1px solid #1b1c1c; background: #ffffff; }
    .upi-qr-img { width: ${is58 ? "84px" : "96px"}; height: ${is58 ? "84px" : "96px"}; display: block; margin: 0 auto; }
    .upi-vpa { font-size: 10px; color: #574237; margin-top: 4px; }
    .footer { text-align: center; padding-top: 10px; }
    .thank-you { font-size: 11px; font-weight: 600; color: #1b1c1c; margin-bottom: 3px; }
    .tax-note { font-size: 9.5px; color: #574237; margin-top: 2px; }
    .footer-brand { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #dec1b2; font-size: 16px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #1b1c1c; }
    .text-end { text-align: end !important; }
    .num { unicode-bidi: isolate; white-space: nowrap; }
    .text-muted { color: #574237; font-size: 10px; }
    .text-italic { font-style: italic; color: #574237; font-size: 10px; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="bill-container">
    <div class="header">
      <h1>${escapeHtml(receipt.businessName)}</h1>
      ${receipt.address ? `<p>${escapeHtml(receipt.address)}</p>` : ""}
      ${receipt.phone ? `<p>Ph: ${escapeHtml(receipt.phone)}</p>` : ""}
      ${receipt.gstin ? `<p class="tax-id-line">GSTIN: ${escapeHtml(receipt.gstin)}</p>` : ""}
      ${receipt.billHeader ? `<p>${escapeHtml(receipt.billHeader)}</p>` : ""}
    </div>

    <div class="bill-details">
      <div class="meta-row"><span class="text-muted">Bill No.</span><span class="font-bold">#${escapeHtml(receipt.orderNumber)}</span></div>
      ${receipt.tableName ? `<div class="meta-row"><span class="text-muted">Table</span><span class="font-semibold">${escapeHtml(receipt.tableName)}</span></div>` : `<div class="meta-row"><span class="text-muted">Type</span><span class="font-semibold">${escapeHtml(receipt.orderType.toUpperCase())}</span></div>`}
      <div class="meta-row"><span class="text-muted">Date</span><span>${escapeHtml(nowStr)}</span></div>
      ${receipt.customerName ? `<div class="meta-row"><span class="text-muted">Customer</span><span>${escapeHtml(receipt.customerName)}</span></div>` : ""}
      ${receipt.customerPhone ? `<div class="meta-row"><span class="text-muted">Phone</span><span>${escapeHtml(receipt.customerPhone)}</span></div>` : ""}
    </div>

    ${itemsHtml}

    <div class="totals-section">
      <div class="total-line"><span class="text-muted">Subtotal</span><span class="num">₹${receipt.subtotal.toFixed(2)}</span></div>
      ${receipt.discount > 0 ? `<div class="total-line"><span class="text-muted">Discount</span><span class="num">-₹${receipt.discount.toFixed(2)}</span></div>` : ""}
      ${
        receipt.gstEnabled !== false
          ? `<div class="total-line"><span class="text-muted">CGST (${receipt.cgstRate ?? 2.5}%)</span><span class="num">₹${receipt.cgst.toFixed(2)}</span></div>
             <div class="total-line"><span class="text-muted">SGST (${receipt.sgstRate ?? 2.5}%)</span><span class="num">₹${receipt.sgst.toFixed(2)}</span></div>`
          : ""
      }
    </div>

    <div class="grand-total-row">
      <span>GRAND TOTAL</span>
      <span class="num">₹${receipt.grandTotal.toFixed(2)}</span>
    </div>

    ${
      receipt.paymentMethod
        ? `<div class="payments-section">
             <div class="payments-heading">PAYMENTS</div>
             <div class="total-line font-semibold"><span>Paid via ${escapeHtml(receipt.paymentMethod.toUpperCase())}</span><span>PAID</span></div>
           </div>`
        : ""
    }

    ${
      showQr
        ? `<div class="upi-payment-block">
             <div class="upi-title">SCAN TO PAY VIA UPI</div>
             <div class="upi-qr-frame">${qrSvg}</div>
             <div class="upi-vpa">${escapeHtml(effectiveVpa)}</div>
           </div>`
        : ""
    }

    <div class="footer">
      <p class="thank-you">${escapeHtml(receipt.billFooter || "Thank you for dining with us!")}</p>
      ${receipt.gstEnabled !== false ? `<p class="tax-note">Tax included where applicable</p>` : ""}
      <div class="footer-brand">ORDER IT UP</div>
    </div>
  </div>
  <div class="no-print" style="text-align:center;margin-top:20px;">
    <button onclick="window.print()" style="padding:10px 20px;font-size:14px;cursor:pointer;">Print Bill</button>
  </div>
</body>
</html>`;
}

export async function generateDesktopBillHtmlAsync(
  receipt: PrintableReceipt,
  paperWidth: 58 | 80 = 80
): Promise<string> {
  let qrSvg = "";
  if (receipt.showUpiQr !== false) {
    const effectiveVpa = receipt.upiId || "orderitup@upi";
    const cleanBiz = receipt.businessName.replace(/[^a-zA-Z0-9 ]/g, "").trim() || "Restaurant";
    const upiUri = `upi://pay?pa=${encodeURIComponent(effectiveVpa)}&pn=${encodeURIComponent(
      cleanBiz
    )}&am=${receipt.grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      `Bill ${receipt.orderNumber}`
    )}&tr=${encodeURIComponent(receipt.orderNumber)}`;
    qrSvg = await generateOfflineQrSvg(upiUri);
  }
  return generateDesktopBillHtml(receipt, paperWidth, qrSvg);
}

export async function printOrShareReceipt(
  receipt: PrintableReceipt,
  paperWidthOverride?: 58 | 80
): Promise<{ mode: PrinterTransport; text: string }> {
  const config = await getPrinterConfig();
  const width = paperWidthOverride ?? config.paperWidth;
  const text = formatReceiptText(receipt, width);

  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      const html = await generateDesktopBillHtmlAsync(receipt, width);
      const printWin = window.open("", "_blank", "width=420,height=740");
      if (printWin) {
        printWin.document.open();
        printWin.document.write(html);
        printWin.document.close();
        printWin.onload = () => {
          try {
            printWin.print();
          } catch {
            // Ignore print cancel
          }
        };
        return { mode: config.transport, text };
      }
    } catch {
      // Fallback to Share if popup blocked
    }
  }

  try {
    await Share.share({ message: text, title: `Receipt #${receipt.orderNumber}` });
  } catch {
    // Ignore share cancellation
  }
  return { mode: config.transport, text };
}
