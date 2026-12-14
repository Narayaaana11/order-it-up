import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/network/server_config.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class InventoryScreen extends ConsumerStatefulWidget {
  const InventoryScreen({super.key});

  @override
  ConsumerState<InventoryScreen> createState() => _InventoryScreenState();
}

class _InventoryScreenState extends ConsumerState<InventoryScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _items = const [];
  String _search = '';
  String _filter = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final isCloud = ref.read(serverConfigProvider).mode == ServerMode.cloud;
      final endpoint = isCloud ? '/inventory' : '/inventory/ingredients';
      final res = await ref.read(apiClientProvider).get(endpoint);
      final rawList = res is List
          ? res
          : (res is Map ? (res['items'] ?? res['ingredients'] ?? res['data']) : null);
      final list = rawList is List
          ? rawList.whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];
      if (mounted) setState(() => _items = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addItemDialog() async {
    final nameCtrl = TextEditingController();
    final stockCtrl = TextEditingController(text: '0');
    final reorderCtrl = TextEditingController(text: '5');
    final unitCtrl = TextEditingController(text: 'pcs');

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Inventory Item'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(labelText: 'Item Name *'),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: stockCtrl,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Current Stock'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: unitCtrl,
                    decoration: const InputDecoration(labelText: 'Unit (pcs/kg/L)'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            TextField(
              controller: reorderCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: 'Low Stock Threshold'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Create'),
          ),
        ],
      ),
    );

    if (ok == true && nameCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiClientProvider).post('/inventory', data: {
          'name': nameCtrl.text.trim(),
          'current_stock': num.tryParse(stockCtrl.text) ?? 0,
          'reorder_level': num.tryParse(reorderCtrl.text) ?? 5,
          'unit': unitCtrl.text.trim().isEmpty ? 'pcs' : unitCtrl.text.trim(),
        });
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    nameCtrl.dispose();
    stockCtrl.dispose();
    reorderCtrl.dispose();
    unitCtrl.dispose();
  }

  Future<void> _adjustStockDialog(Map<String, dynamic> item) async {
    final qtyCtrl = TextEditingController();
    final reasonCtrl = TextEditingController(text: 'Manual adjustment');
    String type = 'add';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: Text('Adjust Stock • ${item['name'] ?? item['item_name']}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'add', label: Text('Stock In (+)')),
                  ButtonSegment(value: 'subtract', label: Text('Stock Out (-)')),
                ],
                selected: {type},
                onSelectionChanged: (s) => setState(() => type = s.first),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: qtyCtrl,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: InputDecoration(
                  labelText: 'Quantity (${item['unit'] ?? 'pcs'})',
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: reasonCtrl,
                decoration: const InputDecoration(labelText: 'Reason'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Apply'),
            ),
          ],
        ),
      ),
    );

    if (ok == true) {
      final delta = num.tryParse(qtyCtrl.text.trim()) ?? 0;
      if (delta > 0) {
        try {
          await ref.read(apiClientProvider).post('/inventory/${item['id']}/adjust', data: {
            'adjustment': type == 'add' ? delta : -delta,
            'reason': reasonCtrl.text.trim(),
          });
          await _load();
        } catch (e) {
          if (mounted) {
            ScaffoldMessenger.of(context)
                .showSnackBar(SnackBar(content: Text(e.toString())));
          }
        }
      }
    }
    qtyCtrl.dispose();
    reasonCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final filtered = _items.where((i) {
      final cur = asNum(i['current_stock'] ?? i['quantity']);
      final min = asNum(i['reorder_level'] ?? i['min_stock']);
      if (_filter == 'low' && !(cur > 0 && cur <= min)) return false;
      if (_filter == 'out' && cur > 0) return false;
      if (_search.isNotEmpty) {
        final name = (i['name'] ?? i['item_name'] ?? '').toString().toLowerCase();
        if (!name.contains(_search.toLowerCase())) return false;
      }
      return true;
    }).toList();

    return AppShell(
      currentRoute: '/products',
      title: 'Inventory',
      actions: [
        IconButton(icon: const Icon(Icons.add), onPressed: _addItemDialog),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  ActionChip(
                    avatar: const Icon(Icons.inventory_2_outlined, size: 16),
                    label: const Text('Products'),
                    onPressed: () => context.go('/products'),
                  ),
                  const SizedBox(width: 8),
                  ActionChip(
                    avatar: const Icon(Icons.tune_outlined, size: 16),
                    label: const Text('Addon Groups'),
                    onPressed: () => context.go('/addon-groups'),
                  ),
                  const SizedBox(width: 8),
                  ChoiceChip(
                    label: const Text('Inventory'),
                    selected: true,
                    onSelected: (_) {},
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: Column(
              children: [
                TextField(
                  onChanged: (v) => setState(() => _search = v.trim()),
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search, size: 18),
                    hintText: 'Search inventory...',
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    for (final f in [('all', 'All'), ('low', 'Low Stock'), ('out', 'Out of Stock')])
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(
                          label: Text(f.$2),
                          selected: _filter == f.$1,
                          onSelected: (_) => setState(() => _filter = f.$1),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? const EmptyState(
                    icon: Icons.warehouse_outlined,
                    title: 'No inventory items found',
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final item = filtered[idx];
                        final cur = asNum(item['current_stock'] ?? item['quantity']);
                        final min = asNum(item['reorder_level'] ?? item['min_stock']);
                        final statusColor = cur <= 0
                            ? c.destructive
                            : (cur <= min ? c.warning : c.success);
                        final statusLabel = cur <= 0
                            ? 'OUT'
                            : (cur <= min ? 'LOW' : 'OK');
                        return Card(
                          child: ListTile(
                            title: Text(
                              (item['name'] ?? item['item_name'] ?? 'Item').toString(),
                              style: const TextStyle(fontWeight: FontWeight.w600),
                            ),
                            subtitle: Text(
                              'Unit: ${item['unit'] ?? 'pcs'} • Reorder at: $min',
                              style: TextStyle(fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: statusColor.withValues(alpha: 0.14),
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: Text(
                                    '$cur ${item['unit'] ?? ''} ($statusLabel)',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: statusColor,
                                    ),
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18),
                                  tooltip: 'Adjust Stock',
                                  onPressed: () => _adjustStockDialog(item),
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
