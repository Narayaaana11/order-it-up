import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class OrdersScreen extends ConsumerStatefulWidget {
  const OrdersScreen({super.key});

  @override
  ConsumerState<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends ConsumerState<OrdersScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _orders = const [];
  String _statusFilter = 'all';
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res =
          await ref.read(apiClientProvider).get('/orders', query: {'limit': 100});
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['orders'] is List
              ? (res['orders'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _orders = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _updateStatus(String id, String status) async {
    try {
      await ref
          .read(apiClientProvider)
          .patch('/orders/$id/status', data: {'status': status});
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final currency = ref.watch(authProvider).currentTenant?.currency ?? 'INR';
    final c = context.colors;
    final filtered = _orders.where((o) {
      final s = (o['status'] ?? 'pending').toString().toLowerCase();
      if (_statusFilter != 'all' && s != _statusFilter) return false;
      if (_search.isNotEmpty) {
        final numStr = (o['order_number'] ?? o['id'] ?? '').toString();
        if (!numStr.toLowerCase().contains(_search.toLowerCase())) return false;
      }
      return true;
    }).toList();

    return AppShell(
      currentRoute: '/orders',
      title: 'Orders',
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Column(
              children: [
                TextField(
                  onChanged: (v) => setState(() => _search = v.trim()),
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search, size: 18),
                    hintText: 'Search by order #...',
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 8),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final st in [
                        'all',
                        'pending',
                        'preparing',
                        'ready',
                        'completed',
                        'cancelled',
                      ])
                        Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ChoiceChip(
                            label: Text(st[0].toUpperCase() + st.substring(1)),
                            selected: _statusFilter == st,
                            selectedColor: c.sidebarAccent,
                            onSelected: (_) => setState(() => _statusFilter = st),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? const EmptyState(
                    icon: Icons.receipt_long_outlined,
                    title: 'No orders found',
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (context, idx) {
                        final o = filtered[idx];
                        final id = o['id']?.toString() ?? '';
                        final numId = o['order_number'] ?? id;
                        final status = (o['status'] ?? 'pending').toString();
                        final total = asNum(o['total'] ?? o['total_amount']);
                        return Card(
                          child: ListTile(
                            title: Row(
                              children: [
                                Text('Order #$numId',
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w700, fontSize: 14)),
                                const SizedBox(width: 8),
                                OiuBadge(label: status),
                              ],
                            ),
                            subtitle: Text(
                              '${o['order_type'] ?? 'dine_in'} • ${o['payment_method'] ?? 'cash'} • ${formatCompactDate(o['created_at']?.toString())}',
                              style: TextStyle(
                                  fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: Text(
                              formatMoney(total, currency: currency),
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 14,
                                color: c.brand,
                              ),
                            ),
                            onTap: () => _showOrderDetail(o, currency),
                          ),
                        );
                      },
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  void _showOrderDetail(Map<String, dynamic> o, String currency) {
    final id = o['id']?.toString() ?? '';
    final items = (o['items'] as List? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    showModalBottomSheet<void>(
      context: context,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Order #${o['order_number'] ?? id}',
                style:
                    const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            ...items.map(
              (i) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('${i['quantity'] ?? 1}x ${i['product_name'] ?? i['name'] ?? 'Item'}'),
                    Text(formatMoney(asNum(i['total_price'] ?? i['unit_price']),
                        currency: currency)),
                  ],
                ),
              ),
            ),
            const Divider(height: 20),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OutlinedButton(
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _updateStatus(id, 'preparing');
                  },
                  child: const Text('Preparing'),
                ),
                OutlinedButton(
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _updateStatus(id, 'ready');
                  },
                  child: const Text('Ready'),
                ),
                ElevatedButton(
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _updateStatus(id, 'completed');
                  },
                  child: const Text('Complete'),
                ),
                if (o['payment_status'] != 'paid')
                  ElevatedButton(
                    onPressed: () async {
                      Navigator.of(ctx).pop();
                      try {
                        await ref.read(apiClientProvider).patch('/orders/$id/status',
                            data: {'payment_status': 'paid', 'status': 'completed'});
                        await _load();
                      } catch (e) {
                        if (mounted) {
                          ScaffoldMessenger.of(context)
                              .showSnackBar(SnackBar(content: Text(e.toString())));
                        }
                      }
                    },
                    child: const Text('Mark Paid'),
                  ),
                TextButton(
                  onPressed: () {
                    Navigator.of(ctx).pop();
                    _updateStatus(id, 'cancelled');
                  },
                  style: TextButton.styleFrom(
                      foregroundColor: context.colors.destructive),
                  child: const Text('Void / Cancel'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
