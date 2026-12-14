import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/server_config.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class OnlineOrdersScreen extends ConsumerStatefulWidget {
  const OnlineOrdersScreen({super.key});

  @override
  ConsumerState<OnlineOrdersScreen> createState() => _OnlineOrdersScreenState();
}

class _OnlineOrdersScreenState extends ConsumerState<OnlineOrdersScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _orders = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (ref.read(serverConfigProvider).mode == ServerMode.cloud) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/online-orders');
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

  Future<void> _action(String id, String action) async {
    try {
      await ref.read(apiClientProvider).post('/online-orders/$id/$action');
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
    final isCloud = ref.watch(serverConfigProvider).mode == ServerMode.cloud;
    final c = context.colors;

    if (isCloud) {
      return const AppShell(
        currentRoute: '/online-orders',
        title: 'Online Orders',
        child: EmptyState(
          icon: Icons.cloud_off_outlined,
          title: 'Partner integration unavailable in Cloud mode',
          subtitle:
              'Swiggy/Zomato ingestion requires partner certification and live credentials on a Local POS server.',
        ),
      );
    }

    return AppShell(
      currentRoute: '/online-orders',
      title: 'Online Orders',
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      child: Column(
        children: [
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: _orders.isEmpty
                ? const EmptyState(
                    icon: Icons.delivery_dining_outlined,
                    title: 'No online aggregator orders',
                    subtitle:
                        'Swiggy, Zomato, and QR delivery orders appear here.',
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _orders.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 10),
                      itemBuilder: (context, idx) {
                        final o = _orders[idx];
                        final id = o['id']?.toString() ?? '';
                        final status = (o['status'] ?? 'pending').toString();
                        return Card(
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Text(
                                      '${o['platform'] ?? 'Online'} #${o['external_order_id'] ?? id}',
                                      style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                          fontSize: 14),
                                    ),
                                    const Spacer(),
                                    OiuBadge(label: status),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '${o['customer_name'] ?? 'Guest'} • ${formatMoney(asNum(o['total_amount']), currency: currency)}',
                                  style: TextStyle(
                                      fontSize: 12, color: c.mutedForeground),
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    ElevatedButton(
                                      onPressed: () => _action(id, 'accept'),
                                      child: const Text('Accept'),
                                    ),
                                    const SizedBox(width: 8),
                                    OutlinedButton(
                                      onPressed: () => _action(id, 'reject'),
                                      child: const Text('Reject'),
                                    ),
                                  ],
                                ),
                              ],
                            ),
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
}
