import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class AddonGroupsScreen extends ConsumerStatefulWidget {
  const AddonGroupsScreen({super.key});

  @override
  ConsumerState<AddonGroupsScreen> createState() => _AddonGroupsScreenState();
}

class _AddonGroupsScreenState extends ConsumerState<AddonGroupsScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _groups = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/addon-groups');
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['addon_groups'] is List
              ? (res['addon_groups'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _groups = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openGroupDialog([Map<String, dynamic>? existing]) async {
    final nameCtrl = TextEditingController(text: existing?['name']?.toString() ?? '');
    final minCtrl = TextEditingController(text: '${existing?['min_selections'] ?? 0}');
    final maxCtrl = TextEditingController(text: '${existing?['max_selections'] ?? 1}');
    bool isRequired = existing?['is_required'] == true || existing?['is_required'] == 1;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: Text(existing == null ? 'New Addon Group' : 'Edit Addon Group'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Group Name *'),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: minCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'Min'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextField(
                      controller: maxCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'Max'),
                    ),
                  ),
                ],
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Required Selection'),
                value: isRequired,
                onChanged: (v) => setState(() => isRequired = v),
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
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );

    if (ok == true && nameCtrl.text.trim().isNotEmpty) {
      final payload = {
        'name': nameCtrl.text.trim(),
        'is_required': isRequired ? 1 : 0,
        'min_selections': int.tryParse(minCtrl.text) ?? 0,
        'max_selections': int.tryParse(maxCtrl.text) ?? 1,
      };
      try {
        final api = ref.read(apiClientProvider);
        if (existing == null) {
          await api.post('/addon-groups', data: payload);
        } else {
          await api.put('/addon-groups/${existing['id']}', data: payload);
        }
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    nameCtrl.dispose();
    minCtrl.dispose();
    maxCtrl.dispose();
  }

  Future<void> _addOptionDialog(Map<String, dynamic> group) async {
    final nameCtrl = TextEditingController();
    final priceCtrl = TextEditingController(text: '0');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Add Option to ${group['name']}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration: const InputDecoration(labelText: 'Option Name *'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: priceCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(labelText: 'Extra Price'),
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
            child: const Text('Add'),
          ),
        ],
      ),
    );

    if (ok == true && nameCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiClientProvider).post('/addon-groups/${group['id']}/addons', data: {
          'name': nameCtrl.text.trim(),
          'price': num.tryParse(priceCtrl.text) ?? 0,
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
    priceCtrl.dispose();
  }

  Future<void> _deleteGroup(String id) async {
    try {
      await ref.read(apiClientProvider).delete('/addon-groups/$id');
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

    return AppShell(
      currentRoute: '/products',
      title: 'Addon Groups',
      actions: [
        IconButton(icon: const Icon(Icons.add), onPressed: () => _openGroupDialog()),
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
                  ActionChip(
                    avatar: const Icon(Icons.inventory_2_outlined, size: 16),
                    label: const Text('Products'),
                    onPressed: () => context.go('/products'),
                  ),
                  const SizedBox(width: 8),
                  ChoiceChip(
                    label: const Text('Addon Groups'),
                    selected: true,
                    onSelected: (_) {},
                  ),
                  const SizedBox(width: 8),
                  ActionChip(
                    avatar: const Icon(Icons.warehouse_outlined, size: 16),
                    label: const Text('Inventory'),
                    onPressed: () => context.go('/inventory'),
                  ),
                ],
              ),
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: _groups.isEmpty
                ? const EmptyState(
                    icon: Icons.tune_outlined,
                    title: 'No addon groups found',
                    subtitle: 'Tap + to create modifiers like Size, Toppings, or Spice Level.',
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _groups.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final g = _groups[idx];
                        final addons = (g['addons'] as List? ?? const [])
                            .whereType<Map<String, dynamic>>()
                            .toList();
                        final req = g['is_required'] == true || g['is_required'] == 1;
                        return Card(
                          child: ExpansionTile(
                            title: Text(g['name']?.toString() ?? 'Group',
                                style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text(
                              '${addons.length} option(s) • ${req ? 'Required' : 'Optional'} • Min ${g['min_selections'] ?? 0} / Max ${g['max_selections'] ?? 1}',
                              style: TextStyle(fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18),
                                  onPressed: () => _openGroupDialog(g),
                                ),
                                IconButton(
                                  icon: Icon(Icons.delete_outline,
                                      size: 18, color: c.destructive),
                                  onPressed: () => _deleteGroup(g['id'].toString()),
                                ),
                              ],
                            ),
                            children: [
                              ...addons.map((a) => ListTile(
                                    dense: true,
                                    title: Text(a['name']?.toString() ?? ''),
                                    trailing: Text(
                                      formatMoney(asNum(a['price']), currency: currency),
                                      style: TextStyle(
                                          fontWeight: FontWeight.w600, color: c.brand),
                                    ),
                                  )),
                              Padding(
                                padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                                child: Align(
                                  alignment: Alignment.centerLeft,
                                  child: OutlinedButton.icon(
                                    onPressed: () => _addOptionDialog(g),
                                    icon: const Icon(Icons.add, size: 16),
                                    label: const Text('Add Option'),
                                  ),
                                ),
                              ),
                            ],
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
