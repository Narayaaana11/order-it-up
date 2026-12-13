import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class ReportsScreen extends ConsumerStatefulWidget {
  const ReportsScreen({super.key});

  @override
  ConsumerState<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends ConsumerState<ReportsScreen> {
  bool _loading = true;
  num _totalSales = 0;
  int _totalOrders = 0;
  num _avgOrder = 0;
  num _totalTax = 0;
  List<Map<String, dynamic>> _byMethod = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/reports/summary');
      if (res is Map<String, dynamic> && mounted) {
        final methods = (res['payment_methods'] ?? res['by_payment_method']) as List?;
        setState(() {
          _totalSales = asNum(res['total_sales'] ?? res['revenue']);
          _totalOrders = asNum(res['total_orders']).toInt();
          _avgOrder = asNum(res['average_order_value'] ??
              (_totalOrders > 0 ? _totalSales / _totalOrders : 0));
          _totalTax = asNum(res['total_tax']);
          _byMethod = methods?.whereType<Map<String, dynamic>>().toList() ?? const [];
        });
      }
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final currency = ref.watch(authProvider).currentTenant?.currency ?? 'INR';
    final c = context.colors;
    final width = MediaQuery.sizeOf(context).width;

    return AppShell(
      currentRoute: '/reports',
      title: 'Reports & Analytics',
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            const SizedBox(height: 6),
            GridView.count(
              crossAxisCount: width >= 900 ? 4 : 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: width >= 600 ? 1.7 : 1.35,
              children: [
                KpiCard(
                  title: 'Gross Sales',
                  value: formatMoney(_totalSales, currency: currency),
                  icon: Icons.trending_up,
                  accentColor: c.brand,
                ),
                KpiCard(
                  title: 'Total Orders',
                  value: '$_totalOrders',
                  icon: Icons.receipt_outlined,
                  accentColor: c.success,
                ),
                KpiCard(
                  title: 'Avg Ticket',
                  value: formatMoney(_avgOrder, currency: currency),
                  icon: Icons.analytics_outlined,
                  accentColor: c.warning,
                ),
                KpiCard(
                  title: 'Tax Collected',
                  value: formatMoney(_totalTax, currency: currency),
                  icon: Icons.account_balance_outlined,
                  accentColor: c.mutedForeground,
                ),
              ],
            ),
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Sales by Payment Method',
                        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 16),
                    if (_byMethod.isEmpty)
                      const SizedBox(
                        height: 140,
                        child: Center(child: Text('No payment breakdown data available')),
                      )
                    else
                      SizedBox(
                        height: 200,
                        child: BarChart(
                          BarChartData(
                            borderData: FlBorderData(show: false),
                            gridData: const FlGridData(show: true),
                            titlesData: FlTitlesData(
                              topTitles: const AxisTitles(),
                              rightTitles: const AxisTitles(),
                              bottomTitles: AxisTitles(
                                sideTitles: SideTitles(
                                  showTitles: true,
                                  getTitlesWidget: (val, _) {
                                    final idx = val.toInt();
                                    if (idx < 0 || idx >= _byMethod.length) {
                                      return const SizedBox.shrink();
                                    }
                                    return Padding(
                                      padding: const EdgeInsets.only(top: 6),
                                      child: Text(
                                        (_byMethod[idx]['payment_method'] ??
                                                _byMethod[idx]['method'] ??
                                                '')
                                            .toString()
                                            .toUpperCase(),
                                        style: const TextStyle(fontSize: 10),
                                      ),
                                    );
                                  },
                                ),
                              ),
                            ),
                            barGroups: List.generate(
                              _byMethod.length,
                              (i) => BarChartGroupData(
                                x: i,
                                barRods: [
                                  BarChartRodData(
                                    toY: asNum(_byMethod[i]['total'] ??
                                            _byMethod[i]['amount'])
                                        .toDouble(),
                                    color: c.brand,
                                    width: 22,
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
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
