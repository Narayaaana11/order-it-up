import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:order_it_up_mobile/core/auth/role_permissions.dart';
import 'package:order_it_up_mobile/core/network/server_config.dart';
import 'package:order_it_up_mobile/core/theme/app_theme.dart';
import 'package:order_it_up_mobile/features/pos/pos_provider.dart';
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
    expect(cloudCfg.apiBaseUrl, 'https://orderitup-cloud-api.example.workers.dev/api');
    expect(cloudCfg.kdsWsUrl, 'wss://orderitup-cloud-api.example.workers.dev/ws/kds');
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
  });

  test('PosState calculates subtotal, tax, discount, and grandTotal', () {
    const prod = PosProduct(id: 'p1', name: 'Masala Chai', price: 100, taxRate: 5);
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

  testWidgets('AppShell renders Bottom NavigationBar on phone and Sidebar on tablet',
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
}
