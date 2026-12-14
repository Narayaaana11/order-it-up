import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../pos_provider.dart';
import 'payment_modal.dart';

Future<void> showTableCheckoutModal({
  required BuildContext context,
  required WidgetRef ref,
  required String tableId,
  required String tableLabel,
  required String currency,
  required VoidCallback onAppendItems,
  required VoidCallback onSettled,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 480, maxHeight: 540),
        child: _TableCheckoutBody(
          ref: ref,
          tableId: tableId,
          tableLabel: tableLabel,
          currency: currency,
          onAppendItems: onAppendItems,
          onSettled: onSettled,
        ),
      ),
    ),
  );
}

class _TableCheckoutBody extends StatefulWidget {
  final WidgetRef ref;
  final String tableId;
  final String tableLabel;
  final String currency;
  final VoidCallback onAppendItems;
  final VoidCallback onSettled;

  const _TableCheckoutBody({
    required this.ref,
    required this.tableId,
    required this.tableLabel,
    required this.currency,
    required this.onAppendItems,
    required this.onSettled,
  });

  @override
  State<_TableCheckoutBody> createState() => _TableCheckoutBodyState();
}

class _TableCheckoutBodyState extends State<_TableCheckoutBody> {
  bool _loading = true;
  bool _settling = false;
  List<Map<String, dynamic>> _orders = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await widget.ref.read(apiClientProvider).get(
        '/orders',
        query: {
          'table_id': widget.tableId,
          'payment_status': 'unpaid',
          'limit': '20'
        },
      );
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['orders'] is List
              ? (res['orders'] as List)
                  .whereType<Map<String, dynamic>>()
                  .toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _orders = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _settleOrder(Map<String, dynamic> order) async {
    final total = asNum(order['total_amount'] ?? order['total']);
    final subtotal = asNum(order['subtotal'] ?? total);
    final tax = asNum(order['tax_amount']);
    final payment = await showPaymentModal(
      context: context,
      subtotal: subtotal,
      taxTotal: tax,
      initialDiscount: asNum(order['discount_amount']),
      initialMethod: 'cash',
      orderType: 'dine_in',
      currency: widget.currency,
      capabilities: widget.ref.read(posProvider).paymentCapabilities,
    );
    if (payment == null || !mounted) return;

    setState(() => _settling = true);
    try {
      final api = widget.ref.read(apiClientProvider);
      final orderId = order['id']?.toString() ?? '';
      await api.patch('/orders/$orderId/status', data: {
        'payment_status': 'paid',
        'payment_method': payment.method,
        'status': 'completed',
      });
      await api.put('/tables/${widget.tableId}', data: {'status': 'available'});
      widget.ref.read(posProvider.notifier).loadCatalog();
      if (mounted) {
        Navigator.of(context).pop();
        widget.onSettled();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _settling = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 8, 10),
          child: Row(
            children: [
              Icon(Icons.table_restaurant_outlined, color: c.brand, size: 20),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Table ${widget.tableLabel} • Active Orders',
                  style: const TextStyle(
                      fontSize: 16, fontWeight: FontWeight.w700),
                ),
              ),
              IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close, size: 20),
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _orders.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                                'No unpaid orders on Table ${widget.tableLabel}.',
                                style: TextStyle(color: c.mutedForeground)),
                            const SizedBox(height: 12),
                            ElevatedButton.icon(
                              onPressed: () {
                                Navigator.of(context).pop();
                                widget.onAppendItems();
                              },
                              icon: const Icon(Icons.add),
                              label: const Text('Start New Order on Table'),
                            ),
                          ],
                        ),
                      ),
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.all(14),
                      itemCount: _orders.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final o = _orders[idx];
                        final total = asNum(o['total_amount'] ?? o['total']);
                        return Card(
                          child: ListTile(
                            title: Text(
                              '#${o['order_number'] ?? o['id']}',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            subtitle: Text(
                              '${(o['status'] ?? 'active').toString().toUpperCase()} • ${formatCompactDate(o['created_at']?.toString())}',
                              style: TextStyle(
                                  fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: ElevatedButton(
                              onPressed:
                                  _settling ? null : () => _settleOrder(o),
                              child: Text(
                                'Settle ${formatMoney(total, currency: widget.currency)}',
                              ),
                            ),
                          ),
                        );
                      },
                    ),
        ),
        const Divider(height: 1),
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () {
                    Navigator.of(context).pop();
                    widget.onAppendItems();
                  },
                  icon: const Icon(Icons.add, size: 17),
                  label: const Text('Add Items to Table'),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
