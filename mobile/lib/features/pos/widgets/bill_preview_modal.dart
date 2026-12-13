import 'package:flutter/material.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../pos_provider.dart';

Future<void> showBillPreviewModal({
  required BuildContext context,
  required String businessName,
  required String currency,
  required String orderNumber,
  required String billNumber,
  required String orderType,
  required String paymentMethod,
  required String paymentStatus,
  required List<CartItem> items,
  required num subtotal,
  required num taxTotal,
  required num discountAmount,
  required num grandTotal,
  required bool queuedOffline,
  required VoidCallback onPrintReceipt,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: ctx.colors.success.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(Icons.check_circle,
                        color: ctx.colors.success, size: 22),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          queuedOffline
                              ? 'Order Queued (Offline)'
                              : paymentStatus == 'unpaid'
                                  ? 'KOT Sent to Kitchen'
                                  : 'Bill Generated',
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w700),
                        ),
                        Text(
                          '$billNumber • $orderNumber',
                          style: TextStyle(
                              fontSize: 12, color: ctx.colors.mutedForeground),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(ctx).pop(),
                    icon: const Icon(Icons.close, size: 20),
                  ),
                ],
              ),
              const Divider(height: 20),
              Center(
                child: Text(
                  businessName,
                  style: const TextStyle(
                      fontSize: 14, fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(height: 4),
              Center(
                child: Text(
                  '${orderType.replaceAll('_', ' ').toUpperCase()} • ${paymentMethod.toUpperCase()}',
                  style: TextStyle(
                      fontSize: 11, color: ctx.colors.mutedForeground),
                ),
              ),
              const Divider(height: 16),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 200),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: items.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 6),
                  itemBuilder: (_, idx) {
                    final item = items[idx];
                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('${item.quantity}x ${item.product.name}',
                                  style: const TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w600)),
                              if (item.addons.isNotEmpty)
                                Text(
                                  item.addons.map((a) => a.name).join(', '),
                                  style: TextStyle(
                                      fontSize: 11,
                                      color: ctx.colors.mutedForeground),
                                ),
                            ],
                          ),
                        ),
                        Text(
                          formatMoney(item.lineTotal, currency: currency),
                          style: const TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w600),
                        ),
                      ],
                    );
                  },
                ),
              ),
              const Divider(height: 16),
              _billRow('Subtotal', formatMoney(subtotal, currency: currency)),
              const SizedBox(height: 4),
              _billRow('Tax / GST', formatMoney(taxTotal, currency: currency)),
              if (discountAmount > 0) ...[
                const SizedBox(height: 4),
                _billRow('Discount',
                    '-${formatMoney(discountAmount, currency: currency)}'),
              ],
              const Divider(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('TOTAL',
                      style:
                          TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                  Text(
                    formatMoney(grandTotal, currency: currency),
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      color: ctx.colors.brand,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: onPrintReceipt,
                      icon: const Icon(Icons.print_outlined, size: 17),
                      label: const Text('Print Bill'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('New Order'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

Widget _billRow(String label, String value) {
  return Row(
    mainAxisAlignment: MainAxisAlignment.spaceBetween,
    children: [
      Text(label, style: const TextStyle(fontSize: 12)),
      Text(value,
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
    ],
  );
}
