import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../features/pos/pos_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class TablesScreen extends ConsumerStatefulWidget {
  const TablesScreen({super.key});

  @override
  ConsumerState<TablesScreen> createState() => _TablesScreenState();
}

class _TablesScreenState extends ConsumerState<TablesScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _tables = const [];
  String _filter = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/tables');
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['tables'] is List
              ? (res['tables'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _tables = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleStatus(Map<String, dynamic> table) async {
    final id = table['id']?.toString() ?? '';
    final cur = (table['status'] ?? 'available').toString();
    final next = cur == 'available' ? 'occupied' : 'available';
    try {
      await ref.read(apiClientProvider).put('/tables/$id', data: {'status': next});
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _addTableDialog() async {
    final numCtrl = TextEditingController();
    final capCtrl = TextEditingController(text: '4');
    final sectionCtrl = TextEditingController(text: 'Main Hall');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Table'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: numCtrl,
              decoration: const InputDecoration(labelText: 'Table Number / Name'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: capCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Capacity'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: sectionCtrl,
              decoration: const InputDecoration(labelText: 'Section'),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel')),
          ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Save')),
        ],
      ),
    );
    if (ok == true && numCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiClientProvider).post('/tables', data: {
          'number': numCtrl.text.trim(),
          'table_number': numCtrl.text.trim(),
          'capacity': int.tryParse(capCtrl.text) ?? 4,
          'section': sectionCtrl.text.trim(),
        });
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    numCtrl.dispose();
    capCtrl.dispose();
    sectionCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final width = MediaQuery.sizeOf(context).width;
    final cols = width >= 1100 ? 5 : (width >= 768 ? 4 : 2);
    final filtered = _tables.where((t) {
      if (_filter == 'all') return true;
      return (t['status'] ?? 'available').toString() == _filter;
    }).toList();

    return AppShell(
      currentRoute: '/tables',
      title: 'Tables & Floorplan',
      actions: [
        IconButton(icon: const Icon(Icons.add), onPressed: _addTableDialog),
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
                  for (final f in [
                    ('all', 'All (${_tables.length})'),
                    ('available', 'Available'),
                    ('occupied', 'Occupied'),
                    ('reserved', 'Reserved'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(f.$2),
                        selected: _filter == f.$1,
                        selectedColor: c.sidebarAccent,
                        onSelected: (_) => setState(() => _filter = f.$1),
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? EmptyState(
                    icon: Icons.table_restaurant_outlined,
                    title: 'No tables configured',
                    action: ElevatedButton.icon(
                      onPressed: _addTableDialog,
                      icon: const Icon(Icons.add),
                      label: const Text('Add Table'),
                    ),
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: GridView.builder(
                      padding: const EdgeInsets.all(16),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: cols,
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        childAspectRatio: 1.15,
                      ),
                      itemCount: filtered.length,
                      itemBuilder: (context, idx) {
                        final t = filtered[idx];
                        final status = (t['status'] ?? 'available').toString();
                        final statusColor = status == 'occupied'
                            ? c.brand
                            : (status == 'reserved' ? c.warning : c.success);
                        final label =
                            (t['table_number'] ?? t['name'] ?? t['id']).toString();
                        return Card(
                          child: InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: () {
                              ref.read(posProvider.notifier).setOrderType('dine_in');
                              ref
                                  .read(posProvider.notifier)
                                  .setTable(t['id']?.toString(), label);
                              context.go('/pos');
                            },
                            onLongPress: () => _toggleStatus(t),
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        'Table $label',
                                        style: const TextStyle(
                                            fontSize: 15,
                                            fontWeight: FontWeight.w700),
                                      ),
                                      OiuBadge(
                                          label: status, color: statusColor),
                                    ],
                                  ),
                                  Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '${t['capacity'] ?? 4} seats • ${t['section'] ?? 'Main'}',
                                        style: TextStyle(
                                            fontSize: 12,
                                            color: c.mutedForeground),
                                      ),
                                      const SizedBox(height: 6),
                                      Text(
                                        'Tap to open POS • Hold to toggle',
                                        style: TextStyle(
                                            fontSize: 10,
                                            color: c.mutedForeground),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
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
