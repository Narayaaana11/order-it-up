import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class ExpensesScreen extends ConsumerStatefulWidget {
  const ExpensesScreen({super.key});

  @override
  ConsumerState<ExpensesScreen> createState() => _ExpensesScreenState();
}

class _ExpensesScreenState extends ConsumerState<ExpensesScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _expenses = const [];
  List<Map<String, dynamic>> _categories = const [];
  String _categoryFilter = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = ref.read(apiClientProvider);
      final res = await api.get('/expenses');
      final rawList = res is List
          ? res
          : (res is Map ? (res['expenses'] ?? res['data']) : null);
      final list = rawList is List
          ? rawList.whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];
      try {
        final catRes = await api.get('/expenses/categories');
        if (catRes is Map && catRes['categories'] is List) {
          _categories = (catRes['categories'] as List)
              .whereType<Map<String, dynamic>>()
              .toList();
        }
      } catch (_) {}
      if (mounted) setState(() => _expenses = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addExpenseDialog() async {
    final descCtrl = TextEditingController();
    final amtCtrl = TextEditingController();
    String category = 'Supplies';
    String method = 'cash';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Record Expense'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: descCtrl,
                decoration: const InputDecoration(labelText: 'Description *'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: amtCtrl,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(labelText: 'Amount *'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: category,
                decoration: const InputDecoration(labelText: 'Category', isDense: true),
                items: const [
                  DropdownMenuItem(value: 'Supplies', child: Text('Supplies')),
                  DropdownMenuItem(value: 'Utilities', child: Text('Utilities')),
                  DropdownMenuItem(value: 'Rent', child: Text('Rent')),
                  DropdownMenuItem(value: 'Staff', child: Text('Staff')),
                  DropdownMenuItem(value: 'Other', child: Text('Other')),
                ],
                onChanged: (v) => setState(() => category = v ?? 'Supplies'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: method,
                decoration: const InputDecoration(labelText: 'Payment Method', isDense: true),
                items: const [
                  DropdownMenuItem(value: 'cash', child: Text('Cash')),
                  DropdownMenuItem(value: 'upi', child: Text('UPI')),
                  DropdownMenuItem(value: 'card', child: Text('Card')),
                  DropdownMenuItem(value: 'bank', child: Text('Bank Transfer')),
                ],
                onChanged: (v) => setState(() => method = v ?? 'cash'),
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

    if (ok == true && descCtrl.text.trim().isNotEmpty) {
      final desc = descCtrl.text.trim();
      try {
        final api = ref.read(apiClientProvider);
        String? categoryId;
        final match = _categories.where(
          (c) => (c['name']?.toString() ?? '').toLowerCase() == category.toLowerCase(),
        );
        if (match.isNotEmpty) {
          categoryId = match.first['id']?.toString();
        } else if (_categories.isNotEmpty) {
          categoryId = _categories.first['id']?.toString();
        } else {
          try {
            final createdCat = await api.post('/expenses/categories', data: {'name': category});
            if (createdCat is Map && createdCat['category'] is Map) {
              categoryId = createdCat['category']['id']?.toString();
            }
          } catch (_) {}
        }
        await api.post('/expenses', data: {
          'description': desc,
          'notes': desc,
          'amount': num.tryParse(amtCtrl.text) ?? 0,
          'category': category,
          if (categoryId != null) 'category_id': categoryId,
          'payment_method': method,
        });
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    descCtrl.dispose();
    amtCtrl.dispose();
  }

  Future<void> _deleteExpense(String id) async {
    try {
      await ref.read(apiClientProvider).delete('/expenses/$id');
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
    final filtered = _expenses.where((e) {
      if (_categoryFilter == 'all') return true;
      return (e['category'] ?? 'Other').toString() == _categoryFilter;
    }).toList();
    final total = filtered.fold<num>(0, (s, e) => s + asNum(e['amount']));

    return AppShell(
      currentRoute: '/settings',
      title: 'Expenses',
      actions: [
        IconButton(
            tooltip: 'Record Expense',
            icon: const Icon(Icons.add),
            onPressed: _addExpenseDialog),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Total Filtered Expenses',
                            style: TextStyle(fontWeight: FontWeight.w600)),
                        Text(
                          formatMoney(total, currency: currency),
                          style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w800,
                              color: c.brand),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final cat in ['all', 'Supplies', 'Utilities', 'Rent', 'Staff', 'Other'])
                        Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ChoiceChip(
                            label: Text(cat == 'all' ? 'All' : cat),
                            selected: _categoryFilter == cat,
                            onSelected: (_) => setState(() => _categoryFilter = cat),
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
                    icon: Icons.payments_outlined, title: 'No expenses recorded')
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final e = filtered[idx];
                        return Card(
                          child: ListTile(
                            title: Text(
                              (e['description'] ?? e['title'] ?? e['notes'] ?? 'Expense').toString(),
                              style: const TextStyle(fontWeight: FontWeight.w600),
                            ),
                            subtitle: Text(
                              '${e['category'] ?? e['category_name'] ?? 'General'} • ${formatCompactDate(e['expense_date']?.toString() ?? e['created_at']?.toString())}',
                              style: TextStyle(fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  formatMoney(asNum(e['amount']), currency: currency),
                                  style: TextStyle(
                                      fontWeight: FontWeight.w700, color: c.brand),
                                ),
                                IconButton(
                                  icon: Icon(Icons.delete_outline,
                                      size: 18, color: c.destructive),
                                  onPressed: () => _deleteExpense(e['id'].toString()),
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
