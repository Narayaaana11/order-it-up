import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'core/auth/role_permissions.dart';
import 'core/utils/formatters.dart';
import 'features/auth/auth_provider.dart';
import 'features/auth/login_screen.dart';
import 'features/auth/recover_screen.dart';
import 'features/catalog/products_screen.dart';
import 'features/dashboard/dashboard_screen.dart';
import 'features/finance/ai_insights_screen.dart';
import 'features/finance/reports_screen.dart';
import 'features/kds/kds_screen.dart';
import 'features/orders/online_orders_screen.dart';
import 'features/orders/orders_screen.dart';
import 'features/pos/pos_screen.dart';
import 'features/reservations/reservations_screen.dart';
import 'features/settings/settings_screen.dart';
import 'features/tables/tables_screen.dart';
import 'shared/widgets/generic_list_screen.dart';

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
      GoRoute(
        path: '/addon-groups',
        builder: (_, __) => GenericListScreen(
          route: '/addon-groups',
          title: 'Addon Groups',
          endpoint: '/addon-groups',
          listKey: 'addon_groups',
          emptyIcon: Icons.tune_outlined,
          emptyTitle: 'No addon groups found',
          itemTitle: (i) => (i['name'] ?? 'Group').toString(),
          itemSubtitle: (i) {
            final addons = i['addons'] as List? ?? const [];
            return '${addons.length} option(s) • ${i['is_required'] == 1 ? 'Required' : 'Optional'}';
          },
        ),
      ),
      GoRoute(
        path: '/inventory',
        builder: (_, __) => GenericListScreen(
          route: '/inventory',
          title: 'Inventory',
          endpoint: '/inventory',
          listKey: 'items',
          emptyIcon: Icons.warehouse_outlined,
          emptyTitle: 'No inventory items found',
          itemTitle: (i) => (i['name'] ?? i['item_name'] ?? 'Item').toString(),
          itemSubtitle: (i) =>
              'Unit: ${i['unit'] ?? 'pcs'} • Reorder at: ${i['reorder_level'] ?? i['min_stock'] ?? 0}',
          itemTrailing: (i) => '${asNum(i['current_stock'] ?? i['quantity'])} ${i['unit'] ?? ''}',
        ),
      ),
      GoRoute(
        path: '/customers',
        builder: (_, __) => GenericListScreen(
          route: '/customers',
          title: 'Customers',
          endpoint: '/customers',
          listKey: 'customers',
          emptyIcon: Icons.people_outline,
          emptyTitle: 'No customers yet',
          itemTitle: (i) => (i['name'] ?? 'Customer').toString(),
          itemSubtitle: (i) => '${i['phone'] ?? ''} ${i['email'] ?? ''}'.trim(),
          itemTrailing: (i) => '${asNum(i['loyalty_points'])} pts',
        ),
      ),
      GoRoute(
        path: '/expenses',
        builder: (_, __) => GenericListScreen(
          route: '/expenses',
          title: 'Expenses',
          endpoint: '/expenses',
          listKey: 'expenses',
          emptyIcon: Icons.payments_outlined,
          emptyTitle: 'No expenses recorded',
          itemTitle: (i) => (i['description'] ?? i['title'] ?? i['category'] ?? 'Expense').toString(),
          itemSubtitle: (i) =>
              '${i['category'] ?? 'General'} • ${formatCompactDate(i['expense_date']?.toString() ?? i['created_at']?.toString())}',
          itemTrailing: (i) => formatMoney(asNum(i['amount'])),
        ),
      ),
      GoRoute(path: '/reports', builder: (_, __) => const ReportsScreen()),
      GoRoute(path: '/ai-insights', builder: (_, __) => const AiInsightsScreen()),
      GoRoute(
        path: '/staff',
        builder: (_, __) => GenericListScreen(
          route: '/staff',
          title: 'Staff',
          endpoint: '/staff',
          listKey: 'staff',
          emptyIcon: Icons.badge_outlined,
          emptyTitle: 'No staff found',
          itemTitle: (i) => (i['name'] ?? 'Staff').toString(),
          itemSubtitle: (i) => (i['email'] ?? '').toString(),
          itemBadge: (i) => (i['role'] ?? 'staff').toString(),
        ),
      ),
      GoRoute(
        path: '/whatsapp',
        builder: (_, __) => GenericListScreen(
          route: '/whatsapp',
          title: 'WhatsApp',
          endpoint: '/whatsapp/status',
          emptyIcon: Icons.chat_outlined,
          emptyTitle: 'WhatsApp status & messages',
          itemTitle: (i) => (i['phone'] ?? i['name'] ?? 'WhatsApp').toString(),
          itemSubtitle: (i) => (i['status'] ?? i['message'] ?? '').toString(),
        ),
      ),
      GoRoute(
        path: '/audit-logs',
        builder: (_, __) => GenericListScreen(
          route: '/audit-logs',
          title: 'Audit Logs',
          endpoint: '/audit-logs',
          listKey: 'logs',
          emptyIcon: Icons.history_outlined,
          emptyTitle: 'No audit events recorded',
          itemTitle: (i) => (i['action'] ?? i['event_type'] ?? 'Event').toString(),
          itemSubtitle: (i) =>
              '${i['actor_email'] ?? i['user_id'] ?? ''} • ${formatCompactDate(i['created_at']?.toString())}',
        ),
      ),
      GoRoute(path: '/settings', builder: (_, __) => const SettingsScreen()),
      GoRoute(
        path: '/support',
        builder: (_, __) => GenericListScreen(
          route: '/support',
          title: 'Support',
          endpoint: '/support/tickets',
          listKey: 'tickets',
          emptyIcon: Icons.support_agent_outlined,
          emptyTitle: 'No support tickets',
          itemTitle: (i) => (i['subject'] ?? 'Ticket').toString(),
          itemSubtitle: (i) => formatCompactDate(i['created_at']?.toString()),
          itemBadge: (i) => (i['status'] ?? 'open').toString(),
        ),
      ),
    ],
  );
});
