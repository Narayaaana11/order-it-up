import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';
import 'pos_provider.dart';
import 'widgets/addon_modal.dart';
import 'widgets/bill_preview_modal.dart';
import 'widgets/payment_modal.dart';
import 'widgets/pos_action_modals.dart';
import 'widgets/pos_lock_modal.dart';
import 'widgets/table_checkout_modal.dart';
import 'widgets/table_picker_modal.dart';

class PosScreen extends ConsumerStatefulWidget {
  const PosScreen({super.key});

  @override
  ConsumerState<PosScreen> createState() => _PosScreenState();
}

class _PosScreenState extends ConsumerState<PosScreen> {
  String _selectedCatId = 'all';
  String _search = '';
  final _searchCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();

  @override
  void dispose() {
    _searchCtrl.dispose();
    _phoneCtrl.dispose();
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _lookupCustomerByPhone(String phone) async {
    final trimmed = phone.trim();
    if (trimmed.length < 4) return;
    final matches =
        await ref.read(posProvider.notifier).searchCustomers(trimmed);
    if (!mounted) return;
    if (matches.isNotEmpty) {
      final first = matches.first;
      final name = first['name']?.toString() ?? '';
      _nameCtrl.text = name;
      ref.read(posProvider.notifier).setCustomer(
            first['id']?.toString(),
            name,
            phone: first['phone']?.toString() ?? trimmed,
          );
    }
  }

  void _onSearchSubmitted(String query) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return;
    final pos = ref.read(posProvider);
    final exactBarcode = pos.products.where((p) =>
        (p.barcode != null && p.barcode!.toLowerCase() == q) ||
        (p.sku != null && p.sku!.toLowerCase() == q));
    if (exactBarcode.isNotEmpty) {
      _onProductTap(exactBarcode.first);
      _searchCtrl.clear();
      setState(() => _search = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final pos = ref.watch(posProvider);
    final notifier = ref.read(posProvider.notifier);
    final auth = ref.watch(authProvider);
    final currency = auth.currentTenant?.currency ?? 'INR';
    final isRestaurant =
        (auth.currentTenant?.businessType ?? 'restaurant') == 'restaurant';
    final c = context.colors;
    final width = MediaQuery.sizeOf(context).width;
    final isWide = width >= 860;

    final filtered = pos.products.where((p) {
      if (!p.isActive) return false;
      if (_selectedCatId != 'all' && p.categoryId != _selectedCatId)
        return false;
      if (_search.isNotEmpty) {
        final q = _search.toLowerCase();
        final matchName = p.name.toLowerCase().contains(q);
        final matchSku = p.sku?.toLowerCase().contains(q) ?? false;
        final matchBarcode = p.barcode?.toLowerCase().contains(q) ?? false;
        if (!matchName && !matchSku && !matchBarcode) return false;
      }
      return true;
    }).toList();

    final qtyByProduct = <String, int>{};
    for (final item in pos.cart) {
      qtyByProduct[item.product.id] =
          (qtyByProduct[item.product.id] ?? 0) + item.quantity;
    }

    final gridCols = width >= 1280 ? 4 : (width >= 980 ? 3 : 2);

    final productGridWidget = filtered.isEmpty
        ? const EmptyState(
            icon: Icons.restaurant_menu,
            title: 'No menu items found',
            subtitle: 'Try clearing your search or refreshing the menu.',
          )
        : GridView.builder(
            padding: EdgeInsets.fromLTRB(12, 10, 12, isWide ? 16 : 88),
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: gridCols,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: isWide ? 1.18 : 1.08,
            ),
            itemCount: filtered.length,
            itemBuilder: (context, idx) {
              final product = filtered[idx];
              final inCartQty = qtyByProduct[product.id] ?? 0;
              return InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () => _onProductTap(product),
                child: Container(
                  decoration: BoxDecoration(
                    color: c.background,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: inCartQty > 0 ? c.brand : c.border,
                      width: inCartQty > 0 ? 1.5 : 1,
                    ),
                  ),
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              product.name,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          if (inCartQty > 0)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: c.brand,
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                '${inCartQty}x',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            )
                          else
                            DietaryBadge(type: product.dietaryType),
                        ],
                      ),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            formatMoney(product.price, currency: currency),
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                              color: c.brand,
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.all(5),
                            decoration: BoxDecoration(
                              color: c.sidebarAccent,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Icon(Icons.add, size: 16, color: c.brand),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              );
            },
          );

    final catalogSection = Column(
      children: [
        _buildTopbar(
          pos: pos,
          notifier: notifier,
          isWide: isWide,
          isRestaurant: isRestaurant,
          currency: currency,
          c: c,
        ),
        if (pos.loading) const LinearProgressIndicator(minHeight: 2),
        if (isWide)
          Expanded(
            child: Row(
              children: [
                // Vertical left category sidebar matching Desktop POS ProductGrid.tsx
                Container(
                  width: 164,
                  decoration: BoxDecoration(
                    color: c.background,
                    border: Border(right: BorderSide(color: c.border)),
                  ),
                  child: ListView(
                    padding: const EdgeInsets.all(10),
                    children: [
                      _verticalCatButton('all', 'All', c),
                      ...pos.categories.map(
                          (cat) => _verticalCatButton(cat.id, cat.name, c)),
                    ],
                  ),
                ),
                Expanded(child: productGridWidget),
              ],
            ),
          )
        else ...[
          SizedBox(
            height: 38,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              children: [
                _horizontalCatChip('all', 'All', c),
                ...pos.categories
                    .map((cat) => _horizontalCatChip(cat.id, cat.name, c)),
              ],
            ),
          ),
          const SizedBox(height: 4),
          Expanded(child: productGridWidget),
        ],
      ],
    );

    return AppShell(
      currentRoute: '/pos',
      title: 'POS Terminal',
      showTopBar: false,
      child: isWide
          ? Row(
              children: [
                Expanded(child: catalogSection),
                Container(
                  width: 344,
                  margin: const EdgeInsets.fromLTRB(0, 10, 12, 10),
                  decoration: BoxDecoration(
                    color: c.background,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: c.border),
                  ),
                  child: _CartPanel(
                    currency: currency,
                    onPlaceOrder: () => _handlePlaceOrder(currency),
                    onShowTablePicker: () => _openTablePicker(currency),
                    onEditItem: (item) => _editCartItem(item, currency),
                  ),
                ),
              ],
            )
          : Stack(
              children: [
                catalogSection,
                if (pos.cart.isNotEmpty)
                  Positioned(
                    left: 12,
                    right: 12,
                    bottom: 12,
                    child: Material(
                      elevation: 6,
                      borderRadius: BorderRadius.circular(14),
                      color: c.brand,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () => _openMobileCart(currency),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 16, vertical: 14),
                          child: Row(
                            children: [
                              const Icon(Icons.shopping_bag_outlined,
                                  color: Colors.white),
                              const SizedBox(width: 10),
                              Text(
                                '${pos.totalItemCount} item${pos.totalItemCount == 1 ? "" : "s"}',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const Spacer(),
                              Text(
                                '${formatMoney(pos.grandTotal, currency: currency)}  •  View Cart',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
    );
  }

  Widget _buildTopbar({
    required PosState pos,
    required PosNotifier notifier,
    required bool isWide,
    required bool isRestaurant,
    required String currency,
    required AppColors c,
  }) {
    if (!isWide) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 38,
                    child: TextField(
                      controller: _searchCtrl,
                      onChanged: (v) => setState(() => _search = v.trim()),
                      onSubmitted: _onSearchSubmitted,
                      decoration: InputDecoration(
                        prefixIcon: const Icon(Icons.search, size: 18),
                        hintText: 'Search products...',
                        isDense: true,
                        filled: true,
                        fillColor: c.muted,
                        contentPadding: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 8),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(999),
                          borderSide: BorderSide.none,
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(999),
                          borderSide: BorderSide.none,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                IconButton(
                  onPressed: () => showOpenTabsModal(
                      context: context, ref: ref, currency: currency),
                  icon: const Icon(Icons.receipt_outlined, size: 19),
                  tooltip: 'Open Tabs & Held',
                ),
                IconButton(
                  onPressed: notifier.loadCatalog,
                  icon: const Icon(Icons.refresh, size: 19),
                  tooltip: 'Refresh Menu',
                ),
              ],
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: _orderTypePills(
                pos.orderType,
                notifier.setOrderType,
                isRestaurant,
                c,
              ),
            ),
          ],
        ),
      );
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: c.background,
        border: Border(bottom: BorderSide(color: c.border)),
      ),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          _orderTypePills(
            pos.orderType,
            notifier.setOrderType,
            isRestaurant,
            c,
          ),
          SizedBox(
            width: 190,
            height: 38,
            child: TextField(
              controller: _searchCtrl,
              onChanged: (v) => setState(() => _search = v.trim()),
              onSubmitted: _onSearchSubmitted,
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search, size: 17),
                hintText: 'Search products...',
                isDense: true,
                filled: true,
                fillColor: c.muted,
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(999),
                  borderSide: BorderSide.none,
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(999),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
          ),
          SizedBox(
            width: 112,
            height: 38,
            child: TextField(
              controller: _phoneCtrl,
              keyboardType: TextInputType.phone,
              onChanged: _lookupCustomerByPhone,
              decoration: InputDecoration(
                hintText: 'Phone',
                isDense: true,
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                  borderSide: BorderSide(color: c.border),
                ),
              ),
            ),
          ),
          SizedBox(
            width: 124,
            height: 38,
            child: TextField(
              controller: _nameCtrl,
              readOnly: pos.customerId != null,
              onTap: () => pos.customerId != null
                  ? showEditCustomerModal(
                      context: context,
                      ref: ref,
                      customerId: pos.customerId!,
                      initialName: pos.customerName ?? _nameCtrl.text,
                      initialPhone: pos.customerPhone ?? _phoneCtrl.text,
                    )
                  : showCreateCustomerModal(
                      context: context,
                      ref: ref,
                      initialPhone: _phoneCtrl.text,
                      initialName: _nameCtrl.text,
                    ),
              decoration: InputDecoration(
                hintText: pos.customerName ?? 'Name auto-fills',
                isDense: true,
                filled: true,
                fillColor: c.muted.withValues(alpha: 0.5),
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                  borderSide: BorderSide(color: c.border),
                ),
              ),
            ),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              _topbarActionBtn(
                icon: Icons.account_balance_wallet_outlined,
                tooltip: 'Cash Drawer & Shift',
                onTap: () => showCashDrawerShiftModal(
                  context: context,
                  ref: ref,
                  currency: currency,
                ),
                c: c,
              ),
              const SizedBox(width: 4),
              _topbarActionBtn(
                icon: Icons.key_outlined,
                tooltip: 'Switch Operator (PIN)',
                onTap: () => showPinSwitchModal(context: context, ref: ref),
                c: c,
              ),
              const SizedBox(width: 4),
              _topbarActionBtn(
                icon: Icons.receipt_outlined,
                tooltip: 'Open Tabs & Held Orders',
                onTap: () => showOpenTabsModal(
                  context: context,
                  ref: ref,
                  currency: currency,
                ),
                c: c,
              ),
              const SizedBox(width: 4),
              _topbarActionBtn(
                icon: Icons.lock_outline,
                tooltip: 'Lock POS Screen',
                onTap: () => showPosLockModal(
                  context: context,
                  ref: ref,
                  staffName: ref.read(authProvider).user?.name ?? 'Staff',
                ),
                c: c,
              ),
              const SizedBox(width: 4),
              _topbarActionBtn(
                icon: Icons.refresh,
                tooltip: 'Refresh Menu',
                onTap: notifier.loadCatalog,
                c: c,
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _topbarActionBtn({
    required IconData icon,
    required String tooltip,
    required VoidCallback onTap,
    required AppColors c,
  }) {
    return Tooltip(
      message: tooltip,
      child: InkWell(
        borderRadius: BorderRadius.circular(9),
        onTap: onTap,
        child: Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: c.background,
            borderRadius: BorderRadius.circular(9),
            border: Border.all(color: c.border),
          ),
          child: Icon(icon, size: 17, color: c.mutedForeground),
        ),
      ),
    );
  }

  Widget _orderTypePills(
    String selected,
    ValueChanged<String> onChanged,
    bool isRestaurant,
    AppColors c,
  ) {
    final types = [
      if (isRestaurant) ('dine_in', 'Dine in', Icons.restaurant),
      ('takeaway', 'Takeaway', Icons.shopping_bag_outlined),
      ('delivery', 'Delivery', Icons.delivery_dining_outlined),
      ('online', 'Online', Icons.public),
    ];
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: c.muted,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: types.map((t) {
          final active = selected == t.$1;
          return InkWell(
            borderRadius: BorderRadius.circular(9),
            onTap: () => onChanged(t.$1),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
              decoration: BoxDecoration(
                color: active ? c.background : Colors.transparent,
                borderRadius: BorderRadius.circular(9),
                boxShadow: active
                    ? [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.06),
                          blurRadius: 4,
                          offset: const Offset(0, 1),
                        ),
                      ]
                    : null,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    t.$3,
                    size: 14,
                    color: active ? c.brand : c.mutedForeground,
                  ),
                  const SizedBox(width: 5),
                  Text(
                    t.$2,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                      color: active ? c.brand : c.mutedForeground,
                    ),
                  ),
                ],
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _verticalCatButton(String id, String label, AppColors c) {
    final active = _selectedCatId == id;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: () => setState(() => _selectedCatId = id),
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
          decoration: BoxDecoration(
            color: active ? c.brand : Colors.transparent,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            label,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 13,
              fontWeight: active ? FontWeight.w700 : FontWeight.w600,
              color: active ? Colors.white : c.mutedForeground,
            ),
          ),
        ),
      ),
    );
  }

  Widget _horizontalCatChip(String id, String label, AppColors c) {
    final active = _selectedCatId == id;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: () => setState(() => _selectedCatId = id),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          decoration: BoxDecoration(
            color: active ? c.brand : c.background,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: active ? c.brand : c.border),
          ),
          alignment: Alignment.center,
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              color: active ? Colors.white : c.foreground,
            ),
          ),
        ),
      ),
    );
  }

  void _onProductTap(PosProduct product) {
    final pos = ref.read(posProvider);
    final matchingGroups = pos.addonGroups
        .where((g) => product.addonGroupIds.contains(g['id']?.toString()))
        .toList();
    if (matchingGroups.isEmpty) {
      ref.read(posProvider.notifier).addToCart(product);
      return;
    }
    final currency = ref.read(authProvider).currentTenant?.currency ?? 'INR';
    showAddonModal(
      context: context,
      product: product,
      groups: matchingGroups,
      currency: currency,
      onConfirm: (addons, notes) {
        ref.read(posProvider.notifier).addToCart(
              product,
              addons: addons,
              notes: notes,
            );
      },
    );
  }

  void _editCartItem(CartItem item, String currency) {
    final pos = ref.read(posProvider);
    final matchingGroups = pos.addonGroups
        .where((g) => item.product.addonGroupIds.contains(g['id']?.toString()))
        .toList();
    showAddonModal(
      context: context,
      product: item.product,
      groups: matchingGroups,
      currency: currency,
      initialAddons: item.addons,
      initialNotes: item.notes,
      isEdit: true,
      onConfirm: (addons, notes) {
        ref.read(posProvider.notifier).editCartItem(
              item.key,
              addons: addons,
              notes: notes,
            );
      },
    );
  }

  void _openTablePicker(String currency) {
    final pos = ref.read(posProvider);
    showTablePickerModal(
      context: context,
      tables: pos.tables,
      selectedTableId: pos.selectedTableId,
      heldOrders: pos.heldOrders,
      currency: currency,
      onSelectTable: (id, label) =>
          ref.read(posProvider.notifier).setTable(id, label),
      onRecallHeld: (heldId) =>
          ref.read(posProvider.notifier).recallHeldOrder(heldId),
    );
  }

  void _openMobileCart(String currency) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => SizedBox(
        height: MediaQuery.sizeOf(ctx).height * 0.88,
        child: _CartPanel(
          currency: currency,
          onPlaceOrder: () async {
            Navigator.of(ctx).pop();
            await _handlePlaceOrder(currency);
          },
          onShowTablePicker: () => _openTablePicker(currency),
          onEditItem: (item) => _editCartItem(item, currency),
        ),
      ),
    );
  }

  Future<void> _handlePlaceOrder(String currency) async {
    final posBefore = ref.read(posProvider);
    if (posBefore.cart.isEmpty) return;

    final payment = await showPaymentModal(
      context: context,
      subtotal: posBefore.subtotal,
      taxTotal: posBefore.exclusiveTaxTotal,
      initialDiscount: posBefore.discountAmount,
      initialMethod: posBefore.paymentMethod,
      orderType: posBefore.orderType,
      currency: currency,
      capabilities: posBefore.paymentCapabilities,
    );
    if (payment == null || !mounted) return;

    final notifier = ref.read(posProvider.notifier);
    notifier.setPaymentMethod(payment.method);
    notifier.setDiscount(payment.discountAmount);

    final posSnapshot = ref.read(posProvider);
    final itemsSnapshot = List<CartItem>.from(posSnapshot.cart);
    final subtotalSnapshot = posSnapshot.subtotal;
    final taxSnapshot = posSnapshot.taxTotal;
    final discountSnapshot = posSnapshot.discountAmount;
    final totalSnapshot = posSnapshot.grandTotal;
    final orderTypeSnapshot = posSnapshot.orderType;
    final businessName =
        ref.read(authProvider).currentTenant?.businessName ?? 'Order It Up';

    try {
      final result = await notifier.placeOrder(
        paymentStatus: payment.paymentStatus,
        splitPayments: payment.splitPayments,
      );
      if (!mounted) return;
      _phoneCtrl.clear();
      _nameCtrl.clear();

      final orderNumber = result.order?['order_number']?.toString() ??
          result.order?['id']?.toString() ??
          'ORD-${DateTime.now().millisecondsSinceEpoch.toString().substring(7)}';
      final billNumber = result.bill?['bill_number']?.toString() ??
          'BILL-${orderNumber.replaceAll('ORD-', '')}';

      await showBillPreviewModal(
        context: context,
        businessName: businessName,
        currency: currency,
        orderNumber: orderNumber,
        billNumber: billNumber,
        orderType: orderTypeSnapshot,
        paymentMethod: payment.method,
        paymentStatus: payment.paymentStatus,
        items: itemsSnapshot,
        subtotal: subtotalSnapshot,
        taxTotal: taxSnapshot,
        discountAmount: discountSnapshot,
        grandTotal: totalSnapshot,
        queuedOffline: result.queuedOffline,
        onPrintReceipt: () => _printPdfReceipt(
          businessName: businessName,
          currency: currency,
          items: itemsSnapshot,
          total: totalSnapshot,
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _printPdfReceipt({
    required String businessName,
    required String currency,
    required List<CartItem> items,
    required num total,
  }) async {
    final doc = pw.Document();
    doc.addPage(
      pw.Page(
        pageFormat: PdfPageFormat.roll80,
        build: (_) => pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Center(
              child: pw.Text(
                businessName,
                style:
                    pw.TextStyle(fontSize: 14, fontWeight: pw.FontWeight.bold),
              ),
            ),
            pw.Divider(),
            ...items.map(
              (i) => pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                children: [
                  pw.Expanded(
                      child: pw.Text('${i.quantity}x ${i.product.name}')),
                  pw.Text(formatMoney(i.lineTotal, currency: currency)),
                ],
              ),
            ),
            pw.Divider(),
            pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Text('TOTAL',
                    style: pw.TextStyle(fontWeight: pw.FontWeight.bold)),
                pw.Text(formatMoney(total, currency: currency),
                    style: pw.TextStyle(fontWeight: pw.FontWeight.bold)),
              ],
            ),
          ],
        ),
      ),
    );
    await Printing.layoutPdf(onLayout: (_) async => doc.save());
  }
}

class _CartPanel extends ConsumerWidget {
  final String currency;
  final VoidCallback onPlaceOrder;
  final VoidCallback onShowTablePicker;
  final ValueChanged<CartItem> onEditItem;

  const _CartPanel({
    required this.currency,
    required this.onPlaceOrder,
    required this.onShowTablePicker,
    required this.onEditItem,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final pos = ref.watch(posProvider);
    final notifier = ref.read(posProvider.notifier);
    final c = context.colors;
    final canHold = pos.orderType == 'dine_in' && pos.cart.isNotEmpty;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
          child: Column(
            children: [
              Row(
                children: [
                  Text(
                    'Items: ${pos.totalItemCount}',
                    style: const TextStyle(
                        fontSize: 13.5, fontWeight: FontWeight.w600),
                  ),
                  const Spacer(),
                  if (pos.cart.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: InkWell(
                        onTap: notifier.clearCart,
                        child: Text('Clear',
                            style: TextStyle(
                                color: c.destructive,
                                fontSize: 12,
                                fontWeight: FontWeight.w500)),
                      ),
                    ),
                  Text(
                    formatMoney(pos.grandTotal, currency: currency),
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                      color: c.brand,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  if (canHold) ...[
                    OutlinedButton.icon(
                      onPressed: () {
                        notifier.holdCurrentOrder();
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Order held')),
                        );
                      },
                      icon: const Icon(Icons.pause, size: 15),
                      label: const Text('Hold'),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 44),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                      ),
                    ),
                    const SizedBox(width: 8),
                  ],
                  Expanded(
                    child: SizedBox(
                      height: 44,
                      child: ElevatedButton(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: c.brand,
                          disabledBackgroundColor:
                              c.brand.withValues(alpha: 0.45),
                          disabledForegroundColor: Colors.white,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10)),
                          elevation: 0,
                        ),
                        onPressed: pos.cart.isEmpty || pos.submitting
                            ? null
                            : onPlaceOrder,
                        child: pos.submitting
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2, color: Colors.white),
                              )
                            : const Text(
                                'Place Order',
                                style: TextStyle(
                                    fontSize: 14, fontWeight: FontWeight.w700),
                              ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: c.muted.withValues(alpha: 0.45),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Icon(Icons.people_outline,
                        size: 16, color: c.mutedForeground),
                    const SizedBox(width: 6),
                    Text('Pax',
                        style: TextStyle(
                            fontSize: 12.5, color: c.mutedForeground)),
                    const Spacer(),
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: pos.pax > 1
                          ? () => notifier.setPax(pos.pax - 1)
                          : null,
                      child: Container(
                        width: 26,
                        height: 26,
                        decoration: BoxDecoration(
                          color: c.background,
                          shape: BoxShape.circle,
                          border: Border.all(color: c.border),
                        ),
                        child: const Icon(Icons.remove, size: 14),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      child: Text(
                        '${pos.pax}',
                        style: const TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                    ),
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: () => notifier.setPax(pos.pax + 1),
                      child: Container(
                        width: 26,
                        height: 26,
                        decoration: BoxDecoration(
                          color: c.background,
                          shape: BoxShape.circle,
                          border: Border.all(color: c.border),
                        ),
                        child: const Icon(Icons.add, size: 14),
                      ),
                    ),
                  ],
                ),
              ),
              if (pos.orderType == 'dine_in' && pos.tables.isNotEmpty) ...[
                const SizedBox(height: 8),
                InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: onShowTablePicker,
                  child: Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: pos.selectedTableId != null ? c.brand : c.border,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(Icons.table_restaurant_outlined,
                            size: 16,
                            color: pos.selectedTableId != null
                                ? c.brand
                                : c.mutedForeground),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            pos.selectedTableLabel != null
                                ? 'Table: ${pos.selectedTableLabel}'
                                : 'Select Table',
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w600,
                              color: pos.selectedTableId != null
                                  ? c.brand
                                  : c.foreground,
                            ),
                          ),
                        ),
                        Icon(Icons.chevron_right,
                            size: 16, color: c.mutedForeground),
                      ],
                    ),
                  ),
                ),
                if (pos.selectedTableId != null) ...[
                  const SizedBox(height: 6),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () => showTableCheckoutModal(
                        context: context,
                        ref: ref,
                        tableId: pos.selectedTableId!,
                        tableLabel: pos.selectedTableLabel ?? 'Table',
                        currency: currency,
                        onAppendItems: () {},
                        onSettled: () {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                                content: Text('Table bill settled!')),
                          );
                        },
                      ),
                      icon: const Icon(Icons.receipt_long_outlined, size: 15),
                      label: const Text('Table Orders / Settle',
                          style: TextStyle(fontSize: 12)),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 34),
                      ),
                    ),
                  ),
                ],
              ],
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: pos.cart.isEmpty
              ? const EmptyState(
                  icon: Icons.shopping_cart_outlined,
                  title: 'Cart is empty',
                  subtitle: '',
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(12),
                  itemCount: pos.cart.length,
                  separatorBuilder: (_, __) => const Divider(height: 12),
                  itemBuilder: (context, idx) {
                    final item = pos.cart[idx];
                    return InkWell(
                      onTap: () => onEditItem(item),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(item.product.name,
                                    style: const TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600)),
                                if (item.addons.isNotEmpty)
                                  Text(
                                    item.addons.map((a) => a.name).join(', '),
                                    style: TextStyle(
                                        fontSize: 11, color: c.mutedForeground),
                                  ),
                                if (item.notes.isNotEmpty)
                                  Text(
                                    'Note: ${item.notes}',
                                    style: TextStyle(
                                        fontSize: 11,
                                        fontStyle: FontStyle.italic,
                                        color: c.mutedForeground),
                                  ),
                                Text(
                                  formatMoney(item.lineTotal,
                                      currency: currency),
                                  style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: c.brand),
                                ),
                              ],
                            ),
                          ),
                          Row(
                            children: [
                              IconButton(
                                icon: const Icon(Icons.remove_circle_outline,
                                    size: 20),
                                onPressed: () =>
                                    notifier.updateQty(item.key, -1),
                              ),
                              Text('${item.quantity}',
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w700)),
                              IconButton(
                                icon: const Icon(Icons.add_circle_outline,
                                    size: 20),
                                onPressed: () =>
                                    notifier.updateQty(item.key, 1),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
        if (pos.cart.isNotEmpty) ...[
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('Subtotal',
                        style:
                            TextStyle(color: c.mutedForeground, fontSize: 12)),
                    Text(formatMoney(pos.subtotal, currency: currency),
                        style: const TextStyle(fontSize: 12)),
                  ],
                ),
                const SizedBox(height: 4),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('Tax / GST',
                        style:
                            TextStyle(color: c.mutedForeground, fontSize: 12)),
                    Text(formatMoney(pos.taxTotal, currency: currency),
                        style: const TextStyle(fontSize: 12)),
                  ],
                ),
                const SizedBox(height: 6),
                TextField(
                  onChanged: notifier.setOrderNotes,
                  decoration: const InputDecoration(
                    hintText: 'Order notes (optional)...',
                    isDense: true,
                    contentPadding:
                        EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
