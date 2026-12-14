import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/server_config.dart';
import '../../core/storage/offline_db.dart';
import '../../core/storage/sync_service.dart';
import '../../core/utils/formatters.dart';
import '../auth/auth_provider.dart';

class PosCategory {
  final String id;
  final String name;
  final String? color;

  const PosCategory({required this.id, required this.name, this.color});

  factory PosCategory.fromJson(Map<String, dynamic> j) => PosCategory(
        id: j['id']?.toString() ?? '',
        name: j['name']?.toString() ?? 'Category',
        color: j['color']?.toString(),
      );
}

class PosAddon {
  final String id;
  final String name;
  final num price;

  const PosAddon({required this.id, required this.name, required this.price});

  factory PosAddon.fromJson(Map<String, dynamic> j) => PosAddon(
        id: j['id']?.toString() ?? '',
        name: j['name']?.toString() ?? '',
        price: asNum(j['price']),
      );
}

class PosProduct {
  final String id;
  final String name;
  final num price;
  final String? categoryId;
  final String? dietaryType;
  final String? sku;
  final String? barcode;
  final String? description;
  final num taxRate;
  final String taxType;
  final bool trackInventory;
  final num stockQuantity;
  final bool isActive;
  final List<String> addonGroupIds;

  const PosProduct({
    required this.id,
    required this.name,
    required this.price,
    this.categoryId,
    this.dietaryType,
    this.sku,
    this.barcode,
    this.description,
    this.taxRate = 0,
    this.taxType = 'exclusive',
    this.trackInventory = false,
    this.stockQuantity = 0,
    this.isActive = true,
    this.addonGroupIds = const [],
  });

  factory PosProduct.fromJson(Map<String, dynamic> j) {
    final rawGroups = j['addon_group_ids'] ?? j['addon_groups'];
    final groups = rawGroups is List
        ? rawGroups
            .map((e) => e is Map ? (e['id']?.toString() ?? '') : e.toString())
            .where((id) => id.isNotEmpty)
            .toList()
        : <String>[];
    return PosProduct(
      id: j['id']?.toString() ?? '',
      name: j['name']?.toString() ?? 'Item',
      price: asNum(j['price']),
      categoryId: j['category_id']?.toString(),
      dietaryType: (j['dietary_type'] ?? j['dietary_tags_json'])?.toString(),
      sku: j['sku']?.toString(),
      barcode: j['barcode']?.toString(),
      description: j['description']?.toString(),
      taxRate: asNum(j['tax_rate']),
      taxType: j['tax_type']?.toString() ?? 'exclusive',
      trackInventory: j['track_inventory'] == true || j['track_inventory'] == 1,
      stockQuantity: asNum(j['stock_quantity']),
      isActive: j['is_active'] != false && j['is_active'] != 0,
      addonGroupIds: groups,
    );
  }
}

class HeldOrder {
  final String id;
  final String tableId;
  final String tableName;
  final List<CartItem> items;
  final String? customerId;
  final String? customerName;
  final int pax;
  final String notes;
  final DateTime createdAt;

  const HeldOrder({
    required this.id,
    required this.tableId,
    required this.tableName,
    required this.items,
    this.customerId,
    this.customerName,
    this.pax = 1,
    this.notes = '',
    required this.createdAt,
  });

  num get total => items.fold<num>(0, (s, i) => s + i.lineTotal);
}

class CartItem {
  final String key;
  final PosProduct product;
  final int quantity;
  final List<PosAddon> addons;
  final String notes;

  const CartItem({
    required this.key,
    required this.product,
    required this.quantity,
    this.addons = const [],
    this.notes = '',
  });

  num get unitTotal =>
      product.price + addons.fold<num>(0, (sum, a) => sum + a.price);

  num get lineTotal => unitTotal * quantity;

  CartItem copyWith({int? quantity, String? notes}) => CartItem(
        key: key,
        product: product,
        quantity: quantity ?? this.quantity,
        addons: addons,
        notes: notes ?? this.notes,
      );
}

class PaymentCapabilities {
  final bool cash;
  final bool card;
  final bool upi;
  final String? provider;
  final String? reason;

  const PaymentCapabilities({
    this.cash = true,
    this.card = true,
    this.upi = true,
    this.provider,
    this.reason,
  });

  const PaymentCapabilities.all()
      : cash = true,
        card = true,
        upi = true,
        provider = null,
        reason = null;

  const PaymentCapabilities.cashOnly({
    this.reason =
        'Payment provider credentials are not configured; only cash can be recorded.',
  })  : cash = true,
        card = false,
        upi = false,
        provider = null;

  factory PaymentCapabilities.fromJson(Map<String, dynamic> j) {
    final configured = j['configured'] == true;
    final card = j['card'] == true || (configured && j['card'] != false);
    final upi = j['upi'] == true || (configured && j['upi'] != false);
    return PaymentCapabilities(
      cash: j['cash'] != false,
      card: card,
      upi: upi,
      provider: j['provider']?.toString(),
      reason: j['reason']?.toString(),
    );
  }

  bool allows(String method) {
    switch (method) {
      case 'cash':
        return cash;
      case 'card':
        return card;
      case 'upi':
        return upi;
      case 'split':
        return card || upi;
      default:
        return true;
    }
  }
}

class PosState {
  final bool loading;
  final List<PosCategory> categories;
  final List<PosProduct> products;
  final List<Map<String, dynamic>> addonGroups;
  final List<Map<String, dynamic>> tables;
  final List<CartItem> cart;
  final String orderType;
  final String? selectedTableId;
  final String? selectedTableLabel;
  final String? customerId;
  final String? customerName;
  final String? customerPhone;
  final int pax;
  final String orderNotes;
  final String paymentMethod;
  final num discountAmount;
  final List<HeldOrder> heldOrders;
  final bool submitting;
  final PaymentCapabilities paymentCapabilities;

  const PosState({
    this.loading = false,
    this.categories = const [],
    this.products = const [],
    this.addonGroups = const [],
    this.tables = const [],
    this.cart = const [],
    this.orderType = 'dine_in',
    this.selectedTableId,
    this.selectedTableLabel,
    this.customerId,
    this.customerName,
    this.customerPhone,
    this.pax = 1,
    this.orderNotes = '',
    this.paymentMethod = 'cash',
    this.discountAmount = 0,
    this.heldOrders = const [],
    this.submitting = false,
    this.paymentCapabilities = const PaymentCapabilities.all(),
  });

  num get subtotal => cart.fold<num>(0, (s, item) => s + item.lineTotal);
  num get taxTotal => cart.fold<num>(0, (s, item) {
        if (item.product.taxRate <= 0) return s;
        if (item.product.taxType == 'inclusive') {
          return s +
              (item.lineTotal -
                  (item.lineTotal / (1 + (item.product.taxRate / 100))));
        }
        return s + (item.lineTotal * (item.product.taxRate / 100));
      });
  num get exclusiveTaxTotal => cart.fold<num>(0, (s, item) {
        if (item.product.taxRate <= 0 || item.product.taxType == 'inclusive') {
          return s;
        }
        return s + (item.lineTotal * (item.product.taxRate / 100));
      });
  num get grandTotal {
    final total = subtotal + exclusiveTaxTotal - discountAmount;
    return total < 0 ? 0 : total;
  }

  int get totalItemCount => cart.fold<int>(0, (s, i) => s + i.quantity);

  PosState copyWith({
    bool? loading,
    List<PosCategory>? categories,
    List<PosProduct>? products,
    List<Map<String, dynamic>>? addonGroups,
    List<Map<String, dynamic>>? tables,
    List<CartItem>? cart,
    String? orderType,
    String? selectedTableId,
    String? selectedTableLabel,
    bool clearTable = false,
    String? customerId,
    String? customerName,
    String? customerPhone,
    bool clearCustomer = false,
    int? pax,
    String? orderNotes,
    String? paymentMethod,
    num? discountAmount,
    List<HeldOrder>? heldOrders,
    bool? submitting,
    PaymentCapabilities? paymentCapabilities,
  }) {
    return PosState(
      loading: loading ?? this.loading,
      categories: categories ?? this.categories,
      products: products ?? this.products,
      addonGroups: addonGroups ?? this.addonGroups,
      tables: tables ?? this.tables,
      cart: cart ?? this.cart,
      orderType: orderType ?? this.orderType,
      selectedTableId:
          clearTable ? null : (selectedTableId ?? this.selectedTableId),
      selectedTableLabel:
          clearTable ? null : (selectedTableLabel ?? this.selectedTableLabel),
      customerId: clearCustomer ? null : (customerId ?? this.customerId),
      customerName: clearCustomer ? null : (customerName ?? this.customerName),
      customerPhone:
          clearCustomer ? null : (customerPhone ?? this.customerPhone),
      pax: pax ?? this.pax,
      orderNotes: orderNotes ?? this.orderNotes,
      paymentMethod: paymentMethod ?? this.paymentMethod,
      discountAmount: discountAmount ?? this.discountAmount,
      heldOrders: heldOrders ?? this.heldOrders,
      submitting: submitting ?? this.submitting,
      paymentCapabilities: paymentCapabilities ?? this.paymentCapabilities,
    );
  }
}

class PosNotifier extends StateNotifier<PosState> {
  final ApiClient _api;
  final SyncNotifier _sync;
  String? _branchId;
  final bool _isCloudMode;

  PosNotifier(
    this._api,
    this._sync, {
    String? branchId,
    bool autoLoad = true,
    bool isCloudMode = false,
  })  : _branchId = branchId,
        _isCloudMode = isCloudMode,
        super(const PosState()) {
    if (autoLoad) loadCatalog();
  }

  Future<String?> _resolveBranchId() async {
    if (_branchId != null && _branchId!.isNotEmpty) return _branchId;
    if (!_isCloudMode) return null;
    try {
      final res = await _api.get('/branches');
      final list = _extractList(res, 'branches');
      if (list.isNotEmpty) {
        _branchId = list.first['id']?.toString();
        return _branchId;
      }
    } catch (_) {}
    return null;
  }

  Future<void> loadCatalog() async {
    state = state.copyWith(loading: true);
    try {
      final results = await Future.wait([
        _api.get('/categories'),
        _api.get('/products'),
        _api.get('/addon-groups').catchError((_) => const []),
        _api.get('/tables').catchError((_) => const []),
        if (_isCloudMode)
          _api.get('/payments/capabilities').catchError((_) => null),
      ]);
      final catsRaw = _extractList(results[0], 'categories');
      final prodsRaw = _extractList(results[1], 'products');
      final groupsRaw = _extractList(results[2], 'addon_groups');
      final tablesRaw = _extractList(results[3], 'tables');
      PaymentCapabilities capabilities = const PaymentCapabilities.all();
      if (_isCloudMode) {
        final capRaw = results.length > 4 ? results[4] : null;
        capabilities = capRaw is Map<String, dynamic>
            ? PaymentCapabilities.fromJson(capRaw)
            : const PaymentCapabilities.cashOnly();
      }

      await OfflineDb.setCache('pos_catalog', {
        'categories': catsRaw,
        'products': prodsRaw,
        'addon_groups': groupsRaw,
        'tables': tablesRaw,
      });

      state = state.copyWith(
        loading: false,
        categories: catsRaw.map(PosCategory.fromJson).toList(),
        products: prodsRaw.map(PosProduct.fromJson).toList(),
        addonGroups: groupsRaw,
        tables: tablesRaw,
        paymentCapabilities: capabilities,
      );
    } catch (_) {
      final cached = await OfflineDb.getCache('pos_catalog');
      if (cached is Map<String, dynamic>) {
        final catsRaw = _extractList(cached['categories'], 'categories');
        final prodsRaw = _extractList(cached['products'], 'products');
        final groupsRaw = _extractList(cached['addon_groups'], 'addon_groups');
        final tablesRaw = _extractList(cached['tables'], 'tables');
        state = state.copyWith(
          loading: false,
          categories: catsRaw.map(PosCategory.fromJson).toList(),
          products: prodsRaw.map(PosProduct.fromJson).toList(),
          addonGroups: groupsRaw,
          tables: tablesRaw,
        );
      } else {
        state = state.copyWith(loading: false);
      }
    }
  }

  List<Map<String, dynamic>> _extractList(dynamic raw, String key) {
    if (raw is List) return raw.whereType<Map<String, dynamic>>().toList();
    if (raw is Map && raw[key] is List) {
      return (raw[key] as List).whereType<Map<String, dynamic>>().toList();
    }
    return const [];
  }

  void addToCart(
    PosProduct product, {
    List<PosAddon> addons = const [],
    String notes = '',
  }) {
    final addonIds = addons.map((a) => a.id).toList()..sort();
    final key = '${product.id}::${addonIds.join(",")}::$notes';
    final existingIdx = state.cart.indexWhere((c) => c.key == key);
    if (existingIdx >= 0) {
      final updated = [...state.cart];
      final item = updated[existingIdx];
      updated[existingIdx] = item.copyWith(quantity: item.quantity + 1);
      state = state.copyWith(cart: updated);
    } else {
      state = state.copyWith(
        cart: [
          ...state.cart,
          CartItem(
            key: key,
            product: product,
            quantity: 1,
            addons: addons,
            notes: notes,
          ),
        ],
      );
    }
  }

  void updateQty(String key, int delta) {
    final updated = <CartItem>[];
    for (final item in state.cart) {
      if (item.key == key) {
        final nextQty = item.quantity + delta;
        if (nextQty > 0) updated.add(item.copyWith(quantity: nextQty));
      } else {
        updated.add(item);
      }
    }
    state = state.copyWith(cart: updated);
  }

  void setOrderType(String type) {
    state = state.copyWith(
      orderType: type,
      clearTable: type != 'dine_in',
    );
  }

  void setTable(String? id, String? label) {
    state = state.copyWith(
      selectedTableId: id,
      selectedTableLabel: label,
      clearTable: id == null,
    );
  }

  void setCustomer(String? id, String? name, {String? phone}) {
    state = state.copyWith(
      customerId: id,
      customerName: name,
      customerPhone: phone,
      clearCustomer: id == null && name == null && phone == null,
    );
  }

  void setPax(int pax) => state = state.copyWith(pax: pax < 1 ? 1 : pax);

  void setOrderNotes(String notes) => state = state.copyWith(orderNotes: notes);

  void removeFromCart(String key) {
    state = state.copyWith(
      cart: state.cart.where((item) => item.key != key).toList(),
    );
  }

  void editCartItem(
    String oldKey, {
    required List<PosAddon> addons,
    required String notes,
  }) {
    final existing = state.cart.where((i) => i.key == oldKey).firstOrNull;
    if (existing == null) return;
    final addonIds = addons.map((a) => a.id).toList()..sort();
    final newKey = '${existing.product.id}::${addonIds.join(",")}::$notes';
    final updated = state.cart.map((item) {
      if (item.key != oldKey) return item;
      return CartItem(
        key: newKey,
        product: existing.product,
        quantity: existing.quantity,
        addons: addons,
        notes: notes,
      );
    }).toList();
    state = state.copyWith(cart: updated);
  }

  Future<List<Map<String, dynamic>>> searchCustomers(String query) async {
    try {
      final res = await _api.get('/customers', query: {'search': query});
      return _extractList(res, 'customers');
    } catch (_) {
      return const [];
    }
  }

  Future<Map<String, dynamic>?> createCustomer({
    required String name,
    required String phone,
    String? email,
  }) async {
    final res = await _api.post('/customers', data: {
      'name': name.trim(),
      'phone': phone.trim(),
      if (email != null && email.trim().isNotEmpty) 'email': email.trim(),
    });
    if (res is Map<String, dynamic>) {
      final customer = res['customer'] is Map<String, dynamic>
          ? res['customer'] as Map<String, dynamic>
          : res;
      setCustomer(
        customer['id']?.toString(),
        customer['name']?.toString() ?? name.trim(),
        phone: customer['phone']?.toString() ?? phone.trim(),
      );
      return customer;
    }
    return null;
  }

  void holdCurrentOrder() {
    if (state.cart.isEmpty) return;
    final tableId = state.selectedTableId ??
        'walkin-${DateTime.now().millisecondsSinceEpoch}';
    final tableName = state.selectedTableLabel ?? 'Walk-in';
    final held = HeldOrder(
      id: 'held-${DateTime.now().millisecondsSinceEpoch}',
      tableId: tableId,
      tableName: tableName,
      items: List<CartItem>.from(state.cart),
      customerId: state.customerId,
      customerName: state.customerName,
      pax: state.pax,
      notes: state.orderNotes,
      createdAt: DateTime.now(),
    );
    state = state.copyWith(
      heldOrders: [...state.heldOrders, held],
    );
    clearCart();
  }

  void recallHeldOrder(String heldId) {
    final match = state.heldOrders.where((h) => h.id == heldId).firstOrNull;
    if (match == null) return;
    state = state.copyWith(
      cart: List<CartItem>.from(match.items),
      selectedTableId:
          match.tableId.startsWith('walkin-') ? null : match.tableId,
      selectedTableLabel:
          match.tableId.startsWith('walkin-') ? null : match.tableName,
      customerId: match.customerId,
      customerName: match.customerName,
      pax: match.pax,
      orderNotes: match.notes,
      heldOrders: state.heldOrders.where((h) => h.id != heldId).toList(),
    );
  }

  void deleteHeldOrder(String heldId) {
    state = state.copyWith(
      heldOrders: state.heldOrders.where((h) => h.id != heldId).toList(),
    );
  }

  void setPaymentMethod(String method) =>
      state = state.copyWith(paymentMethod: method);

  void setDiscount(num amount) =>
      state = state.copyWith(discountAmount: amount < 0 ? 0 : amount);

  void clearCart() {
    state = state.copyWith(
      cart: const [],
      discountAmount: 0,
      pax: 1,
      orderNotes: '',
      clearTable: true,
      clearCustomer: true,
    );
  }

  Future<
      ({
        bool queuedOffline,
        Map<String, dynamic>? order,
        Map<String, dynamic>? bill
      })> placeOrder({
    String paymentStatus = 'paid',
    List<Map<String, dynamic>>? splitPayments,
  }) async {
    if (state.cart.isEmpty) {
      throw Exception('Cart is empty');
    }
    state = state.copyWith(submitting: true);
    final branchId = await _resolveBranchId();
    final payload = {
      if (branchId != null && branchId.isNotEmpty) 'branch_id': branchId,
      'type': state.orderType,
      'order_type': state.orderType,
      if (state.selectedTableId != null) 'table_id': state.selectedTableId,
      if (state.customerId != null) 'customer_id': state.customerId,
      if (state.customerName != null) 'customer_name': state.customerName,
      if (state.customerPhone != null) 'customer_phone': state.customerPhone,
      'guest_count': state.pax,
      if (state.orderNotes.isNotEmpty) 'notes': state.orderNotes,
      'payment_method': state.paymentMethod,
      'payment_status': paymentStatus,
      'discount_amount': state.discountAmount,
      if (splitPayments != null && splitPayments.isNotEmpty)
        'payments': splitPayments,
      'items': state.cart
          .map((c) => {
                'product_id': c.product.id,
                'name': c.product.name,
                'quantity': c.quantity,
                'unit_price': c.product.price,
                if (c.notes.isNotEmpty) 'notes': c.notes,
                if (c.addons.isNotEmpty)
                  'addons': c.addons
                      .map(
                          (a) => {'id': a.id, 'name': a.name, 'price': a.price})
                      .toList(),
              })
          .toList(),
    };

    try {
      final res = await _api.post('/orders', data: payload);
      final resMap = res is Map<String, dynamic> ? res : <String, dynamic>{};
      final orderMap = resMap['order'] is Map<String, dynamic>
          ? resMap['order'] as Map<String, dynamic>
          : resMap;

      Map<String, dynamic>? billMap;
      final orderId = orderMap['id']?.toString();
      if (paymentStatus == 'paid' && orderId != null && orderId.isNotEmpty) {
        try {
          final billRes = await _api.post('/bills/generate', data: {
            'order_id': orderId,
            if (state.discountAmount > 0)
              'discount_amount': state.discountAmount,
          });
          if (billRes is Map<String, dynamic>) {
            billMap = billRes['bill'] is Map<String, dynamic>
                ? billRes['bill'] as Map<String, dynamic>
                : billRes;
          }
        } catch (_) {
          // Cloud worker or offline routes may generate bill inline on order creation.
        }
      }

      clearCart();
      state = state.copyWith(submitting: false);
      return (
        queuedOffline: false,
        order: orderMap,
        bill: billMap,
      );
    } on ApiException catch (e) {
      final status = e.statusCode;
      if (status != null && status >= 400 && status < 500) {
        state = state.copyWith(submitting: false);
        throw Exception(e.message);
      }
      await _sync.enqueueOffline('POST', '/orders', payload);
      clearCart();
      state = state.copyWith(submitting: false);
      return (queuedOffline: true, order: payload, bill: null);
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      if (status != null && status >= 400 && status < 500) {
        state = state.copyWith(submitting: false);
        final msg = e.response?.data is Map
            ? (e.response?.data['error']?.toString() ??
                e.message ??
                'Order rejected')
            : (e.message ?? 'Order rejected ($status)');
        throw Exception(msg);
      }
      await _sync.enqueueOffline('POST', '/orders', payload);
      clearCart();
      state = state.copyWith(submitting: false);
      return (queuedOffline: true, order: payload, bill: null);
    } catch (_) {
      await _sync.enqueueOffline('POST', '/orders', payload);
      clearCart();
      state = state.copyWith(submitting: false);
      return (queuedOffline: true, order: payload, bill: null);
    }
  }
}

final posProvider = StateNotifierProvider<PosNotifier, PosState>((ref) {
  final auth = ref.watch(authProvider);
  final serverConfig = ref.watch(serverConfigProvider);
  return PosNotifier(
    ref.watch(apiClientProvider),
    ref.watch(syncProvider.notifier),
    branchId: auth.user?.branchId,
    autoLoad: auth.isAuthenticated,
    isCloudMode: serverConfig.mode == ServerMode.cloud,
  );
});
