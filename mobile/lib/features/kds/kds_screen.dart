import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/server_config.dart';
import '../../core/network/ws_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class KdsScreen extends ConsumerStatefulWidget {
  const KdsScreen({super.key});

  @override
  ConsumerState<KdsScreen> createState() => _KdsScreenState();
}

class _KdsScreenState extends ConsumerState<KdsScreen> {
  bool _loading = true;
  bool _wsConnected = false;
  List<Map<String, dynamic>> _tickets = const [];
  String _statusFilter = 'active';
  StreamSubscription? _wsSub;
  StreamSubscription? _wsStatusSub;

  @override
  void initState() {
    super.initState();
    _load();
    final ws = ref.read(kdsWsProvider);
    _wsSub = ws.events.listen((_) => _load());
    _wsStatusSub = ws.connectionStatus.listen((connected) {
      if (mounted) setState(() => _wsConnected = connected);
    });
  }

  @override
  void dispose() {
    _wsSub?.cancel();
    _wsStatusSub?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final isCloud = ref.read(serverConfigProvider).mode == ServerMode.cloud;
    try {
      final res = isCloud
          ? await ref.read(apiClientProvider).get('/kitchen/tickets')
          : await ref
              .read(apiClientProvider)
              .get('/orders', query: {'limit': 50});
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && (res['tickets'] is List || res['orders'] is List)
              ? ((res['tickets'] ?? res['orders']) as List)
                  .whereType<Map<String, dynamic>>()
                  .toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _tickets = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _updateStatus(String orderId, String nextStatus) async {
    final isCloud = ref.read(serverConfigProvider).mode == ServerMode.cloud;
    try {
      final path = isCloud
          ? '/kitchen/tickets/$orderId/status'
          : '/orders/$orderId/status';
      await ref
          .read(apiClientProvider)
          .patch(path, data: {'status': nextStatus});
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
    final c = context.colors;
    final width = MediaQuery.sizeOf(context).width;
    final cols = width >= 1100 ? 4 : (width >= 768 ? 3 : 1);

    final filtered = _tickets.where((t) {
      final raw = (t['status'] ?? 'pending').toString().toLowerCase();
      final s =
          raw == 'waiting' ? 'pending' : (raw == 'served' ? 'completed' : raw);
      if (_statusFilter == 'active') {
        return s == 'pending' || s == 'confirmed' || s == 'preparing';
      }
      return s == _statusFilter;
    }).toList();

    return AppShell(
      currentRoute: '/kds',
      title: 'Kitchen Display (KDS)',
      actions: [
        OiuBadge(
          label: _wsConnected ? 'Live WS' : 'Polling',
          color: _wsConnected ? c.success : c.warning,
        ),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final tab in [
                    ('active', 'Active Kitchen'),
                    ('pending', 'Pending'),
                    ('preparing', 'Preparing'),
                    ('ready', 'Ready'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(tab.$2),
                        selected: _statusFilter == tab.$1,
                        selectedColor: c.sidebarAccent,
                        onSelected: (_) =>
                            setState(() => _statusFilter = tab.$1),
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? const EmptyState(
                    icon: Icons.soup_kitchen_outlined,
                    title: 'Kitchen queue is clear',
                    subtitle:
                        'New orders from POS, Tables, or QR will appear here automatically.',
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: GridView.builder(
                      padding: const EdgeInsets.all(16),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: cols,
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        childAspectRatio: cols == 1 ? 1.55 : 0.95,
                      ),
                      itemCount: filtered.length,
                      itemBuilder: (context, idx) {
                        final ticket = filtered[idx];
                        final id = ticket['id']?.toString() ?? '';
                        final numId = ticket['order_number'] ?? id;
                        final rawStatus = (ticket['status'] ?? 'pending')
                            .toString()
                            .toLowerCase();
                        final status = rawStatus == 'waiting'
                            ? 'pending'
                            : (rawStatus == 'served' ? 'completed' : rawStatus);
                        final items = (ticket['items'] as List? ?? const [])
                            .whereType<Map<String, dynamic>>()
                            .toList();
                        final nextStatus =
                            status == 'preparing' ? 'ready' : 'preparing';
                        final nextLabel = status == 'preparing'
                            ? 'Mark Ready'
                            : (status == 'ready'
                                ? 'Complete'
                                : 'Start Preparing');

                        return Card(
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text('#$numId',
                                        style: const TextStyle(
                                            fontSize: 16,
                                            fontWeight: FontWeight.w800)),
                                    OiuBadge(
                                      label: status.toUpperCase(),
                                      color: status == 'preparing'
                                          ? c.brand
                                          : (status == 'ready'
                                              ? c.success
                                              : c.warning),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '${ticket['order_type'] ?? 'dine_in'} • ${formatCompactDate(ticket['created_at']?.toString())}',
                                  style: TextStyle(
                                      fontSize: 11, color: c.mutedForeground),
                                ),
                                const Divider(height: 16),
                                Expanded(
                                  child: ListView.builder(
                                    itemCount: items.length,
                                    itemBuilder: (_, i) {
                                      final item = items[i];
                                      return Padding(
                                        padding:
                                            const EdgeInsets.only(bottom: 4),
                                        child: Text(
                                          '${item['quantity'] ?? 1}x ${item['product_name'] ?? item['name'] ?? 'Item'}',
                                          style: const TextStyle(
                                              fontSize: 13,
                                              fontWeight: FontWeight.w600),
                                        ),
                                      );
                                    },
                                  ),
                                ),
                                const SizedBox(height: 8),
                                SizedBox(
                                  width: double.infinity,
                                  child: ElevatedButton(
                                    onPressed: () => _updateStatus(
                                      id,
                                      status == 'ready'
                                          ? 'completed'
                                          : nextStatus,
                                    ),
                                    child: Text(nextLabel),
                                  ),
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
