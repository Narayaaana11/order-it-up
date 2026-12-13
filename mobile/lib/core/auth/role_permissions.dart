import 'package:flutter/material.dart';

enum UserRole { owner, manager, cashier, server, chef }

UserRole parseUserRole(String? raw) {
  switch (raw?.toLowerCase()) {
    case 'owner':
      return UserRole.owner;
    case 'manager':
      return UserRole.manager;
    case 'cashier':
      return UserRole.cashier;
    case 'server':
    case 'waiter':
      return UserRole.server;
    case 'chef':
      return UserRole.chef;
    default:
      return UserRole.cashier;
  }
}

String roleDisplayName(UserRole role) {
  switch (role) {
    case UserRole.owner:
      return 'Owner';
    case UserRole.manager:
      return 'Manager';
    case UserRole.cashier:
      return 'Cashier';
    case UserRole.server:
      return 'Server';
    case UserRole.chef:
      return 'Chef';
  }
}

String getLandingRoute(UserRole role) {
  switch (role) {
    case UserRole.owner:
      return '/dashboard';
    case UserRole.manager:
    case UserRole.cashier:
      return '/pos';
    case UserRole.server:
      return '/tables';
    case UserRole.chef:
      return '/kds';
  }
}

class NavDestination {
  final String route;
  final String label;
  final IconData icon;
  final Set<UserRole> roles;
  final bool primaryMobileTab;

  const NavDestination({
    required this.route,
    required this.label,
    required this.icon,
    required this.roles,
    this.primaryMobileTab = false,
  });
}

const allRoles = {
  UserRole.owner,
  UserRole.manager,
  UserRole.cashier,
  UserRole.server,
  UserRole.chef,
};
const ownerOnly = {UserRole.owner};
const ownerManager = {UserRole.owner, UserRole.manager};
const ownerManagerCashier = {UserRole.owner, UserRole.manager, UserRole.cashier};
const posOrderRoles = {
  UserRole.owner,
  UserRole.manager,
  UserRole.cashier,
  UserRole.server,
};
const kdsRoles = {UserRole.owner, UserRole.manager, UserRole.chef};

const List<NavDestination> kNavDestinations = [
  NavDestination(
    route: '/pos',
    label: 'POS',
    icon: Icons.shopping_cart_outlined,
    roles: posOrderRoles,
    primaryMobileTab: true,
  ),
  NavDestination(
    route: '/dashboard',
    label: 'Dashboard',
    icon: Icons.grid_view_outlined,
    roles: ownerOnly,
    primaryMobileTab: true,
  ),
  NavDestination(
    route: '/ai-insights',
    label: 'AI Copilot',
    icon: Icons.auto_awesome_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/orders',
    label: 'Orders',
    icon: Icons.receipt_long_outlined,
    roles: posOrderRoles,
    primaryMobileTab: true,
  ),
  NavDestination(
    route: '/online-orders',
    label: 'Online Orders',
    icon: Icons.delivery_dining_outlined,
    roles: ownerManagerCashier,
  ),
  NavDestination(
    route: '/reports',
    label: 'Reports',
    icon: Icons.bar_chart_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/reservations',
    label: 'Reservations',
    icon: Icons.event_available_outlined,
    roles: ownerManagerCashier,
  ),
  NavDestination(
    route: '/inventory',
    label: 'Inventory',
    icon: Icons.warehouse_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/expenses',
    label: 'Expenses',
    icon: Icons.attach_money_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/products',
    label: 'Products',
    icon: Icons.inventory_2_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/tables',
    label: 'Tables',
    icon: Icons.table_chart_outlined,
    roles: posOrderRoles,
    primaryMobileTab: true,
  ),
  NavDestination(
    route: '/kds',
    label: 'KDS',
    icon: Icons.soup_kitchen_outlined,
    roles: kdsRoles,
    primaryMobileTab: true,
  ),
  NavDestination(
    route: '/customers',
    label: 'Customers',
    icon: Icons.people_outline,
    roles: ownerManagerCashier,
  ),
  NavDestination(
    route: '/staff',
    label: 'Staff',
    icon: Icons.person_outline,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/settings',
    label: 'Settings',
    icon: Icons.settings_outlined,
    roles: allRoles,
  ),
  NavDestination(
    route: '/addon-groups',
    label: 'Addon Groups',
    icon: Icons.tune_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/whatsapp',
    label: 'WhatsApp',
    icon: Icons.chat_outlined,
    roles: ownerManagerCashier,
  ),
  NavDestination(
    route: '/audit-logs',
    label: 'Audit Logs',
    icon: Icons.history_outlined,
    roles: ownerManager,
  ),
  NavDestination(
    route: '/support',
    label: 'Support',
    icon: Icons.support_agent_outlined,
    roles: allRoles,
  ),
];

List<NavDestination> navForRole(UserRole role) =>
    kNavDestinations.where((d) => d.roles.contains(role)).toList();
