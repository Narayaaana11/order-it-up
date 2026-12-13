import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  bool _loading = true;
  num _todaySales = 0;
  int _todayOrders = 0;
  int _activeTables = 0;
  int _lowStock = 0;
  List<Map<String, dynamic>> _recentOrders = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    try {
      final results = await Future.wait([
        api.get('/reports/summary').catchError((_) => <String, dynamic>{}),
        api.get('/orders', query: {'limit': 10}).catchError((_) => <String, dynamic>{}),
        api.get('/tables').catchError((_) => <String, dynamic>{}),
        api.get('/inventory/low-stock').catchError((_) => <String, dynamic>{}),
      ]);
      final summary = results[0] is Map<String, dynamic> ? results[0] as Map<String, dynamic> : {};
      final ordersRaw = results[1];
      final tablesRaw = results[2];
      final invRaw = results[3];

      final ordersList = ordersRaw is Map && ordersRaw['orders'] is List
          ? (ordersRaw['orders'] as List).whereType<Map<String, dynamic>>().toList()
          : (ordersRaw is List ? ordersRaw.whereType<Map<String, dynamic>>().toList() : <Map<String, dynamic>>[]);

      final tablesList = tablesRaw is Map && tablesRaw['tables'] is List
          ? (tablesRaw['tables'] as List).whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];

      final lowStockList = invRaw is Map && invRaw['items'] is List
          ? (invRaw['items'] as List)
          : (invRaw is List ? invRaw : const []);

      if (!mounted) return;
      setState(() {
        _todaySales = asNum(summary['total_sales'] ?? summary['today_sales'] ?? summary['revenue']);
        _todayOrders = asNum(summary['total_orders'] ?? summary['today_orders'] ?? ordersList.length).toInt();
        _activeTables = tablesList.where((t) => t['status'] == 'occupied').length;
        _lowStock = lowStockList.length;
        _recentOrders = ordersList.take(8).toList();
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final currency = ref.watch(authProvider).currentTenant?.currency ?? 'INR';
    final width = MediaQuery.sizeOf(context).width;
    final cols = width >= 1100 ? 4 : (width >= 600 ? 2 : 2);
    final c = context.colors;

    return AppShell(
      currentRoute: '/dashboard',
      title: 'Dashboard',
      actions: [
        IconButton(icon: const Icon(Icons.refresh, size: 20), onPressed: _load),
      ],
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            const SizedBox(height: 4),
            GridView.count(
              crossAxisCount: cols,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: width >= 600 ? 1.75 : 1.35,
              children: [
                KpiCard(
                  title: 'Revenue',
                  value: formatMoney(_todaySales, currency: currency),
                  subtitle: 'Today / Active period',
                  icon: Icons.payments_outlined,
                  accentColor: c.brand,
                ),
                KpiCard(
                  title: 'Orders',
                  value: '$_todayOrders',
                  subtitle: 'Recent & active orders',
                  icon: Icons.receipt_long_outlined,
                  accentColor: c.success,
                ),
                KpiCard(
                  title: 'Occupied Tables',
                  value: '$_activeTables',
                  subtitle: 'Floorplan status',
                  icon: Icons.table_restaurant_outlined,
                  accentColor: c.warning,
                ),
                KpiCard(
                  title: 'Low Stock Alerts',
                  value: '$_lowStock',
                  subtitle: 'Items below threshold',
                  icon: Icons.inventory_2_outlined,
                  accentColor: _lowStock > 0 ? c.destructive : c.mutedForeground,
                ),
              ],
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                ElevatedButton.icon(
                  onPressed: () => context.go('/pos'),
                  icon: const Icon(Icons.point_of_sale, size: 18),
                  label: const Text('Open POS Terminal'),
                ),
                OutlinedButton.icon(
                  onPressed: () => context.go('/tables'),
                  icon: const Icon(Icons.table_restaurant_outlined, size: 18),
                  label: const Text('Tables'),
                ),
                OutlinedButton.icon(
                  onPressed: () => context.go('/kds'),
                  icon: const Icon(Icons.soup_kitchen_outlined, size: 18),
                  label: const Text('Kitchen Display'),
                ),
                OutlinedButton.icon(
                  onPressed: () => context.go('/reports'),
                  icon: const Icon(Icons.bar_chart_outlined, size: 18),
                  label: const Text('Reports'),
                ),
              ],
            ),
            const SizedBox(height: 20),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Text('Recent Orders',
                            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                        const Spacer(),
                        TextButton(
                          onPressed: () => context.go('/orders'),
                          child: const Text('View all'),
                        ),
                      ],
                    ),
                    const Divider(),
                    if (_recentOrders.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 20),
                        child: Center(child: Text('No recent orders yet')),
                      )
                    else
                      ..._recentOrders.map((o) {
                        final numId = o['order_number'] ?? o['id'] ?? '';
                        final total = asNum(o['total'] ?? o['total_amount']);
                        final status = o['status']?.toString() ?? 'pending';
                        return ListTile(
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          title: Text(
                            'Order #$numId',
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                          ),
                          subtitle: Text(
                            '${o['order_type'] ?? 'dine_in'} • ${formatCompactDate(o['created_at']?.toString())}',
                            style: TextStyle(fontSize: 11, color: c.mutedForeground),
                          ),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              OiuBadge(label: status),
                              const SizedBox(width: 10),
                              Text(
                                formatMoney(total, currency: currency),
                                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                              ),
                            ],
                          ),
                          onTap: () => context.go('/orders'),
                        );
                      }),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
