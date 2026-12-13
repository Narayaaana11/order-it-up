import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/products');
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['products'] is List
              ? (res['products'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _products = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addProductDialog() async {
    final nameCtrl = TextEditingController();
    final priceCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Product'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Product Name')),
            const SizedBox(height: 10),
            TextField(
                controller: priceCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Price')),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel')),
          ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Create')),
        ],
      ),
    );
    if (ok == true && nameCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiClientProvider).post('/products', data: {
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
        IconButton(icon: const Icon(Icons.add), onPressed: _addProductDialog),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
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
                            trailing: Text(
                              formatMoney(asNum(p['price']), currency: currency),
                              style: TextStyle(
                                  fontWeight: FontWeight.w700, color: c.brand),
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
