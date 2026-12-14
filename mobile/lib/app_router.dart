import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'core/auth/role_permissions.dart';
import 'features/auth/auth_provider.dart';
import 'features/auth/login_screen.dart';
import 'features/auth/recover_screen.dart';
import 'features/catalog/addon_groups_screen.dart';
import 'features/catalog/inventory_screen.dart';
import 'features/catalog/products_screen.dart';
import 'features/crm/customers_screen.dart';
import 'features/dashboard/dashboard_screen.dart';
import 'features/finance/ai_insights_screen.dart';
import 'features/finance/expenses_screen.dart';
import 'features/finance/reports_screen.dart';
import 'features/kds/kds_screen.dart';
import 'features/operations/operations_screens.dart';
import 'features/orders/online_orders_screen.dart';
import 'features/orders/orders_screen.dart';
import 'features/pos/pos_screen.dart';
import 'features/reservations/reservations_screen.dart';
import 'features/settings/settings_screen.dart';
import 'features/staff/staff_screen.dart';
import 'features/tables/tables_screen.dart';

class _AuthRefreshListenable extends ChangeNotifier {
  _AuthRefreshListenable(Ref ref) {
    ref.listen<AuthState>(authProvider, (_, __) => notifyListeners());
  }
}

final routerProvider = Provider<GoRouter>((ref) {
  final refreshListenable = _AuthRefreshListenable(ref);
  ref.onDispose(refreshListenable.dispose);

  return GoRouter(
    initialLocation: '/login',
    refreshListenable: refreshListenable,
    redirect: (context, state) {
      final auth = ref.read(authProvider);
      if (!auth.initialized) return null;
      final loc = state.matchedLocation;
      final isAuthRoute = loc == '/login' || loc == '/recover';
      if (!auth.isAuthenticated) {
        return isAuthRoute ? null : '/login';
      }
      if (isAuthRoute) {
        return getLandingRoute(auth.user!.role);
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
      GoRoute(path: '/recover', builder: (_, __) => const RecoverScreen()),
      GoRoute(path: '/dashboard', builder: (_, __) => const DashboardScreen()),
      GoRoute(path: '/pos', builder: (_, __) => const PosScreen()),
      GoRoute(path: '/tables', builder: (_, __) => const TablesScreen()),
      GoRoute(path: '/orders', builder: (_, __) => const OrdersScreen()),
      GoRoute(path: '/online-orders', builder: (_, __) => const OnlineOrdersScreen()),
      GoRoute(path: '/reservations', builder: (_, __) => const ReservationsScreen()),
      GoRoute(path: '/kds', builder: (_, __) => const KdsScreen()),
      GoRoute(path: '/products', builder: (_, __) => const ProductsScreen()),
      GoRoute(path: '/addon-groups', builder: (_, __) => const AddonGroupsScreen()),
      GoRoute(path: '/inventory', builder: (_, __) => const InventoryScreen()),
      GoRoute(path: '/customers', builder: (_, __) => const CustomersScreen()),
      GoRoute(path: '/expenses', builder: (_, __) => const ExpensesScreen()),
      GoRoute(path: '/reports', builder: (_, __) => const ReportsScreen()),
      GoRoute(path: '/ai-insights', builder: (_, __) => const AiInsightsScreen()),
      GoRoute(path: '/staff', builder: (_, __) => const StaffScreen()),
      GoRoute(path: '/whatsapp', builder: (_, __) => const WhatsAppScreen()),
      GoRoute(path: '/audit-logs', builder: (_, __) => const AuditLogsScreen()),
      GoRoute(path: '/settings', builder: (_, __) => const SettingsScreen()),
      GoRoute(path: '/support', builder: (_, __) => const SupportScreen()),
    ],
  );
});
