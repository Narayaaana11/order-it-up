import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:order_it_up_mobile/core/auth/role_permissions.dart';
import 'package:order_it_up_mobile/core/network/api_client.dart';
import 'package:order_it_up_mobile/core/network/server_config.dart';
import 'package:order_it_up_mobile/core/storage/offline_db.dart';
import 'package:order_it_up_mobile/core/storage/sync_service.dart';
import 'package:order_it_up_mobile/core/theme/app_theme.dart';
import 'package:order_it_up_mobile/core/utils/formatters.dart';
import 'package:order_it_up_mobile/features/finance/ai_insights_screen.dart';
import 'package:order_it_up_mobile/features/operations/operations_screens.dart';
import 'package:order_it_up_mobile/features/orders/online_orders_screen.dart';
import 'package:order_it_up_mobile/features/pos/pos_provider.dart';
import 'package:order_it_up_mobile/features/pos/pos_screen.dart';
import 'package:order_it_up_mobile/features/pos/widgets/payment_modal.dart';
import 'package:order_it_up_mobile/shared/widgets/app_shell.dart';

void main() {
  sqfliteFfiInit();
  databaseFactory = databaseFactoryFfi;

  test('ServerConfig derives local and cloud API + KDS WS URLs', () {
    const localCfg = ServerConfig(
      mode: ServerMode.local,
      localServerUrl: 'http://192.168.1.50:3001/',
    );
    expect(localCfg.apiBaseUrl, 'http://192.168.1.50:3001/api');
    expect(localCfg.kdsWsUrl, 'ws://192.168.1.50:3001/kds');

    const cloudCfg = ServerConfig(
      mode: ServerMode.cloud,
      cloudServerUrl: 'https://orderitup-cloud-api.example.workers.dev',
    );
    expect(cloudCfg.apiBaseUrl,
        'https://orderitup-cloud-api.example.workers.dev/api');
    expect(cloudCfg.kdsWsUrl,
        'wss://orderitup-cloud-api.example.workers.dev/ws/kds');
  });

  test('Role permissions and landing routes match Desktop POS', () {
    expect(getLandingRoute(UserRole.owner), '/dashboard');
    expect(getLandingRoute(UserRole.cashier), '/pos');
    expect(getLandingRoute(UserRole.server), '/tables');
    expect(getLandingRoute(UserRole.chef), '/kds');

    final chefRoutes = navForRole(UserRole.chef).map((d) => d.route).toSet();
    expect(chefRoutes.contains('/kds'), isTrue);
    expect(chefRoutes.contains('/dashboard'), isFalse);
    expect(chefRoutes.contains('/staff'), isFalse);

    final ownerNavRoutes =
        navForRole(UserRole.owner).map((d) => d.route).toList();
    expect(ownerNavRoutes, [
      '/pos',
      '/tables',
      '/orders',
      '/online-orders',
      '/kds',
      '/dashboard',
      '/reports',
      '/products',
      '/settings',
    ]);
    expect(
      primaryMobileTabsForRole(UserRole.owner).map((d) => d.route).toList(),
      ['/pos', '/tables', '/orders', '/dashboard'],
    );
    expect(
      primaryMobileTabsForRole(UserRole.cashier).map((d) => d.route).toList(),
      ['/pos', '/tables', '/orders', '/online-orders'],
    );
  });

  test('PosState calculates subtotal, tax, discount, and grandTotal', () {
    const prod =
        PosProduct(id: 'p1', name: 'Masala Chai', price: 100, taxRate: 5);
    const addon = PosAddon(id: 'a1', name: 'Ginger', price: 20);
    const item = CartItem(
      key: 'p1::a1::',
      product: prod,
      quantity: 2,
      addons: [addon],
    );
    const state = PosState(cart: [item], discountAmount: 10);
    expect(state.subtotal, 240);
    expect(state.taxTotal, 12);
    expect(state.grandTotal, 242);
    expect(state.totalItemCount, 2);

    const incProd = PosProduct(
      id: 'p2',
      name: 'Burger',
      price: 11,
      taxRate: 10,
      taxType: 'inclusive',
    );
    const incItem = CartItem(key: 'p2::::', product: incProd, quantity: 1);
    const incState = PosState(cart: [incItem]);
    expect(incState.grandTotal, 11);
    expect(incState.taxTotal, closeTo(1.0, 0.01));
  });

  testWidgets(
      'AppShell renders Bottom NavigationBar on phone and Sidebar on tablet',
      (tester) async {
    // Phone viewport (390x844)
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const AppShell(
            currentRoute: '/pos',
            title: 'POS Terminal',
            child: Center(child: Text('POS Body')),
          ),
        ),
      ),
    );
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('POS Body'), findsOneWidget);

    // Tablet viewport (1024x768)
    tester.view.physicalSize = const Size(1024, 768);
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const AppShell(
            currentRoute: '/pos',
            title: 'POS Terminal',
            child: Center(child: Text('POS Body')),
          ),
        ),
      ),
    );
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.text('Order It Up'), findsOneWidget);

    addTearDown(tester.view.resetPhysicalSize);
  });

  test('formatMoney formats INR with Rupee symbol', () {
    expect(formatMoney(249, currency: 'INR'), '₹249.00');
    expect(formatMoney(1250.5, currency: 'INR'), '₹1,250.50');
  });

  testWidgets(
      'PosScreen renders Desktop POS topbar, category sidebar, and cart panel on wide viewports',
      (tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          posProvider.overrideWith(
            (ref) => PosNotifier(
              ref.watch(apiClientProvider),
              ref.watch(syncProvider.notifier),
              autoLoad: false,
            ),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const PosScreen(),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('Dine in'), findsOneWidget);
    expect(find.text('Takeaway'), findsOneWidget);
    expect(find.text('Place Order'), findsOneWidget);
    expect(find.text('Pax'), findsOneWidget);
    expect(find.text('All'), findsOneWidget);
    addTearDown(tester.view.resetPhysicalSize);
  });

  test('PaymentCapabilities enforces cash-only when provider unconfigured', () {
    final caps = PaymentCapabilities.fromJson({
      'cash': true,
      'card': false,
      'upi': false,
      'configured': false,
      'reason': 'Provider keys missing.',
    });
    expect(caps.allows('cash'), isTrue);
    expect(caps.allows('card'), isFalse);
    expect(caps.allows('upi'), isFalse);
    expect(caps.allows('split'), isFalse);
    expect(caps.reason, 'Provider keys missing.');
  });

  testWidgets(
      'PaymentModal displays capability reason when non-cash is disabled',
      (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Builder(
          builder: (context) => Scaffold(
            body: ElevatedButton(
              onPressed: () {
                showPaymentModal(
                  context: context,
                  subtotal: 100,
                  taxTotal: 5,
                  initialDiscount: 0,
                  initialMethod: 'card',
                  orderType: 'takeaway',
                  currency: 'INR',
                  capabilities: const PaymentCapabilities.cashOnly(
                    reason: 'Razorpay not configured.',
                  ),
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    expect(find.text('Razorpay not configured.'), findsOneWidget);
    expect(find.text('Pay ₹105.00'), findsOneWidget);
  });

  testWidgets(
      'Cloud mode gates OnlineOrdersScreen, AiInsightsScreen, and WhatsAppScreen',
      (tester) async {
    final overrides = [
      syncProvider.overrideWith(
        (ref) => SyncNotifier(
          ref.watch(apiClientProvider),
          ref,
          autoInit: false,
        ),
      ),
    ];
    await tester.pumpWidget(
      ProviderScope(
        overrides: overrides,
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const OnlineOrdersScreen(),
        ),
      ),
    );
    expect(find.text('Partner integration unavailable in Cloud mode'),
        findsOneWidget);

    await tester.pumpWidget(
      ProviderScope(
        overrides: overrides,
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const AiInsightsScreen(),
        ),
      ),
    );
    expect(find.text('AI Copilot unavailable in Cloud mode'), findsOneWidget);

    await tester.pumpWidget(
      ProviderScope(
        overrides: overrides,
        child: MaterialApp(
          theme: AppTheme.light(),
          home: const WhatsAppScreen(),
        ),
      ),
    );
    expect(find.text('WhatsApp unavailable in Cloud mode'), findsOneWidget);
  });

  test('OfflineDb enqueues, lists, and removes pending mutations', () async {
    final before = await OfflineDb.getPendingMutations();
    for (final m in before) {
      await OfflineDb.removeMutation(m.id);
    }
    await OfflineDb.enqueueMutation('POST', '/orders', {'total': 100});
    final after = await OfflineDb.getPendingMutations();
    expect(after.length, 1);
    expect(after.first.method, 'POST');
    expect(after.first.path, '/orders');
    await OfflineDb.removeMutation(after.first.id);
    final cleared = await OfflineDb.getPendingMutations();
    expect(cleared, isEmpty);
  });
}
