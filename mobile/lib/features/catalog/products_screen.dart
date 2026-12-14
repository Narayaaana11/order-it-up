import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class ProductsScreen extends ConsumerStatefulWidget {
  const ProductsScreen({super.key});

  @override
  ConsumerState<ProductsScreen> createState() => _ProductsScreenState();
}

class _ProductsScreenState extends ConsumerState<ProductsScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _products = const [];
  List<Map<String, dynamic>> _categories = const [];
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = ref.read(apiClientProvider);
      final results = await Future.wait([
        api.get('/products'),
        api.get('/categories').catchError((_) => const []),
      ]);
      final res = results[0];
      final catRes = results[1];
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['products'] is List
              ? (res['products'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      final cats = catRes is List
          ? catRes.whereType<Map<String, dynamic>>().toList()
          : (catRes is Map && catRes['categories'] is List
              ? (catRes['categories'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) {
        setState(() {
          _products = list;
          _categories = cats;
        });
      }
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openProductDialog([Map<String, dynamic>? existing]) async {
    final nameCtrl = TextEditingController(text: existing?['name']?.toString() ?? '');
    final priceCtrl = TextEditingController(text: '${existing?['price'] ?? ''}');
    final taxCtrl = TextEditingController(text: '${existing?['tax_rate'] ?? 5}');
    final skuCtrl = TextEditingController(text: existing?['sku']?.toString() ?? '');
    String? categoryId = existing?['category_id']?.toString();
    String dietary = existing?['dietary_type']?.toString() ?? 'veg';
    bool isActive = existing == null || (existing['is_active'] != false && existing['is_active'] != 0);

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: Text(existing == null ? 'Add Product' : 'Edit Product'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(labelText: 'Product Name *')),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                          controller: priceCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: const InputDecoration(labelText: 'Price *')),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                          controller: taxCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          decoration: const InputDecoration(labelText: 'Tax (%)')),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (_categories.isNotEmpty)
                  DropdownButtonFormField<String?>(
                    initialValue: _categories.any((c) => c['id']?.toString() == categoryId)
                        ? categoryId
                        : null,
                    decoration: const InputDecoration(labelText: 'Category', isDense: true),
                    items: [
                      const DropdownMenuItem<String?>(value: null, child: Text('Uncategorized')),
                      ..._categories.map((c) => DropdownMenuItem<String?>(
                            value: c['id']?.toString(),
                            child: Text(c['name']?.toString() ?? ''),
                          )),
                    ],
                    onChanged: (v) => setState(() => categoryId = v),
                  ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        initialValue: ['veg', 'non_veg', 'egg', 'vegan'].contains(dietary)
                            ? dietary
                            : 'veg',
                        decoration: const InputDecoration(labelText: 'Dietary', isDense: true),
                        items: const [
                          DropdownMenuItem(value: 'veg', child: Text('Veg')),
                          DropdownMenuItem(value: 'non_veg', child: Text('Non-Veg')),
                          DropdownMenuItem(value: 'egg', child: Text('Egg')),
                          DropdownMenuItem(value: 'vegan', child: Text('Vegan')),
                        ],
                        onChanged: (v) => setState(() => dietary = v ?? 'veg'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                          controller: skuCtrl,
                          decoration: const InputDecoration(labelText: 'SKU / Code')),
                    ),
                  ],
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Active on Menu'),
                  value: isActive,
                  onChanged: (v) => setState(() => isActive = v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('Cancel')),
            ElevatedButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: Text(existing == null ? 'Create' : 'Save')),
          ],
        ),
      ),
    );
    if (ok == true && nameCtrl.text.trim().isNotEmpty) {
      final payload = {
        'name': nameCtrl.text.trim(),
        'price': num.tryParse(priceCtrl.text) ?? 0,
        'tax_rate': num.tryParse(taxCtrl.text) ?? 0,
        if (categoryId != null) 'category_id': categoryId,
        'dietary_type': dietary,
        if (skuCtrl.text.trim().isNotEmpty) 'sku': skuCtrl.text.trim(),
        'is_active': isActive ? 1 : 0,
      };
      try {
        final api = ref.read(apiClientProvider);
        if (existing == null) {
          await api.post('/products', data: payload);
        } else {
          await api.put('/products/${existing['id']}', data: payload);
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
    priceCtrl.dispose();
    taxCtrl.dispose();
    skuCtrl.dispose();
  }

  Future<void> _deleteProduct(String id) async {
    try {
      await ref.read(apiClientProvider).delete('/products/$id');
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
    final filtered = _products.where((p) {
      if (_search.isEmpty) return true;
      return (p['name'] ?? '')
          .toString()
          .toLowerCase()
          .contains(_search.toLowerCase());
    }).toList();

    return AppShell(
      currentRoute: '/products',
      title: 'Products & Menu',
      actions: [
        IconButton(
            tooltip: 'Add Product',
            icon: const Icon(Icons.add),
            onPressed: () => _openProductDialog()),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  ChoiceChip(
                    label: const Text('Products'),
                    selected: true,
                    onSelected: (_) {},
                  ),
                  const SizedBox(width: 8),
                  ActionChip(
                    avatar: const Icon(Icons.tune_outlined, size: 16),
                    label: const Text('Addon Groups'),
                    onPressed: () => context.go('/addon-groups'),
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
          Padding(
            padding: const EdgeInsets.all(16),
            child: TextField(
              onChanged: (v) => setState(() => _search = v.trim()),
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search, size: 18),
                hintText: 'Search products...',
                isDense: true,
              ),
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? const EmptyState(
                    icon: Icons.inventory_2_outlined, title: 'No products found')
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final p = filtered[idx];
                        return Card(
                          child: ListTile(
                            leading: DietaryBadge(type: p['dietary_type']?.toString()),
                            title: Text(p['name']?.toString() ?? 'Item',
                                style: const TextStyle(fontWeight: FontWeight.w600)),
                            subtitle: Text(
                              'Tax: ${asNum(p['tax_rate'])}% • SKU: ${p['sku'] ?? '-'}',
                              style: TextStyle(
                                  fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  formatMoney(asNum(p['price']), currency: currency),
                                  style: TextStyle(
                                      fontWeight: FontWeight.w700, color: c.brand),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18),
                                  onPressed: () => _openProductDialog(p),
                                ),
                                IconButton(
                                  icon: Icon(Icons.delete_outline,
                                      size: 18, color: c.destructive),
                                  onPressed: () => _deleteProduct(p['id'].toString()),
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
