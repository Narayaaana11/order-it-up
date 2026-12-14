import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/auth/role_permissions.dart';
import '../../core/storage/sync_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/theme/theme_provider.dart';
import '../../features/auth/auth_provider.dart';
import 'ui_primitives.dart';

class AppShell extends ConsumerStatefulWidget {
  final String currentRoute;
  final String title;
  final Widget child;
  final List<Widget>? actions;
  final bool showTopBar;

  const AppShell({
    super.key,
    required this.currentRoute,
    required this.title,
    required this.child,
    this.actions,
    this.showTopBar = true,
  });

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  bool _sidebarCollapsed = false;
  final _scaffoldKey = GlobalKey<ScaffoldState>();

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final isTablet = width >= 768;
    final auth = ref.watch(authProvider);
    final sync = ref.watch(syncProvider);
    final role = auth.user?.role ?? UserRole.cashier;
    final navItems = navForRole(role);
    final c = context.colors;

    if (isTablet) {
      return Scaffold(
        body: SafeArea(
          child: Row(
            children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                width: _sidebarCollapsed ? 68 : 208,
                decoration: BoxDecoration(
                  color: c.sidebar,
                  border: Border(right: BorderSide(color: c.border)),
                ),
                child: _SidebarContent(
                  collapsed: _sidebarCollapsed,
                  navItems: navItems,
                  currentRoute: widget.currentRoute,
                  businessName: auth.currentTenant?.businessName ?? 'Order It Up',
                  userName: auth.user?.name ?? 'Staff',
                  role: role,
                  onToggleCollapse: () =>
                      setState(() => _sidebarCollapsed = !_sidebarCollapsed),
                  onNavigate: (route) => context.go(route),
                  onToggleTheme: () =>
                      ref.read(themeModeProvider.notifier).toggle(context),
                  onLogout: () => _handleLogout(context),
                ),
              ),
              Expanded(
                child: Column(
                  children: [
                    if (widget.showTopBar)
                      Container(
                        height: 46,
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        decoration: BoxDecoration(
                          color: c.background,
                          border: Border(bottom: BorderSide(color: c.border)),
                        ),
                        child: Row(
                          children: [
                            Text(
                              widget.title,
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const Spacer(),
                            StatusPill(
                              isOnline: sync.isOnline,
                              pendingCount: sync.pendingCount,
                              onTap: () =>
                                  ref.read(syncProvider.notifier).flushQueue(),
                            ),
                            if (widget.actions != null) ...[
                              const SizedBox(width: 8),
                              ...widget.actions!,
                            ],
                          ],
                        ),
                      ),
                    Expanded(child: widget.child),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
    }

    // Phone layout (< 768px): AppBar + Drawer + Bottom Navigation Bar
    final primaryTabs = primaryMobileTabsForRole(role);
    if (primaryTabs.isEmpty && navItems.isNotEmpty) {
      primaryTabs.add(navItems.first);
    }
    final activeTabIndex =
        primaryTabs.indexWhere((d) => d.route == widget.currentRoute);

    return Scaffold(
      key: _scaffoldKey,
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.menu),
          onPressed: () => _scaffoldKey.currentState?.openDrawer(),
        ),
        title: Text(
          widget.title,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        actions: [
          if (!sync.isOnline || sync.pendingCount > 0)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: StatusPill(
                isOnline: sync.isOnline,
                pendingCount: sync.pendingCount,
                onTap: () => ref.read(syncProvider.notifier).flushQueue(),
              ),
            ),
          if (widget.actions != null) ...widget.actions!,
        ],
      ),
      drawer: Drawer(
        backgroundColor: c.sidebar,
        child: SafeArea(
          child: _SidebarContent(
            collapsed: false,
            navItems: navItems,
            currentRoute: widget.currentRoute,
            businessName: auth.currentTenant?.businessName ?? 'Order It Up',
            userName: auth.user?.name ?? 'Staff',
            role: role,
            onNavigate: (route) {
              Navigator.of(context).pop();
              context.go(route);
            },
            onToggleTheme: () =>
                ref.read(themeModeProvider.notifier).toggle(context),
            onLogout: () => _handleLogout(context),
          ),
        ),
      ),
      body: SafeArea(top: false, child: widget.child),
      bottomNavigationBar: NavigationBar(
        height: 64,
        backgroundColor: c.background,
        indicatorColor: c.sidebarAccent,
        selectedIndex: activeTabIndex >= 0 ? activeTabIndex : primaryTabs.length,
        onDestinationSelected: (idx) {
          if (idx < primaryTabs.length) {
            context.go(primaryTabs[idx].route);
          } else {
            _scaffoldKey.currentState?.openDrawer();
          }
        },
        destinations: [
          ...primaryTabs.map(
            (d) => NavigationDestination(
              icon: Icon(d.icon, size: 20),
              selectedIcon: Icon(d.icon, size: 20, color: c.brand),
              label: d.label,
            ),
          ),
          const NavigationDestination(
            icon: Icon(Icons.apps_outlined, size: 20),
            label: 'More',
          ),
        ],
      ),
    );
  }

  Future<void> _handleLogout(BuildContext context) async {
    final ok = await showConfirmDialog(
      context,
      title: 'Sign Out',
      message: 'Are you sure you want to sign out of Order It Up?',
      confirmLabel: 'Sign Out',
      destructive: true,
    );
    if (!ok) return;
    await ref.read(authProvider.notifier).logout();
    if (context.mounted) context.go('/login');
  }
}

class _SidebarContent extends StatelessWidget {
  final bool collapsed;
  final List<NavDestination> navItems;
  final String currentRoute;
  final String businessName;
  final String userName;
  final UserRole role;
  final VoidCallback? onToggleCollapse;
  final ValueChanged<String> onNavigate;
  final VoidCallback onToggleTheme;
  final VoidCallback onLogout;

  const _SidebarContent({
    required this.collapsed,
    required this.navItems,
    required this.currentRoute,
    required this.businessName,
    required this.userName,
    required this.role,
    this.onToggleCollapse,
    required this.onNavigate,
    required this.onToggleTheme,
    required this.onLogout,
  });

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 8, 10),
          child: Row(
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.asset('assets/logo.png', width: 28, height: 28),
              ),
              if (!collapsed) ...[
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    businessName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
              if (onToggleCollapse != null)
                IconButton(
                  icon: Icon(
                    collapsed ? Icons.chevron_right : Icons.chevron_left,
                    size: 16,
                  ),
                  visualDensity: VisualDensity.compact,
                  onPressed: onToggleCollapse,
                  tooltip: collapsed ? 'Expand' : 'Collapse',
                ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
            itemCount: navItems.length,
            itemBuilder: (context, index) {
              final item = navItems[index];
              final active = item.route == currentRoute;
              return Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: InkWell(
                  borderRadius: BorderRadius.circular(8),
                  onTap: () => onNavigate(item.route),
                  child: Container(
                    padding: EdgeInsets.symmetric(
                      horizontal: collapsed ? 0 : 10,
                      vertical: 9,
                    ),
                    decoration: BoxDecoration(
                      color: active ? c.sidebarAccent : Colors.transparent,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Row(
                      mainAxisAlignment: collapsed
                          ? MainAxisAlignment.center
                          : MainAxisAlignment.start,
                      children: [
                        Icon(
                          item.icon,
                          size: 19,
                          color: active ? c.brand : c.mutedForeground,
                        ),
                        if (!collapsed) ...[
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              item.label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight:
                                    active ? FontWeight.w600 : FontWeight.w500,
                                color: active
                                    ? c.sidebarAccentForeground
                                    : c.foreground,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ),
        if (!collapsed) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 4),
            child: InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: onToggleTheme,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 7),
                child: Row(
                  children: [
                    Icon(
                      Theme.of(context).brightness == Brightness.dark
                          ? Icons.dark_mode_outlined
                          : Icons.desktop_windows_outlined,
                      size: 17,
                      color: c.foreground,
                    ),
                    const SizedBox(width: 10),
                    const Expanded(
                      child: Text(
                        'Theme',
                        style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500),
                      ),
                    ),
                    Text(
                      Theme.of(context).brightness == Brightness.dark
                          ? 'Dark'
                          : 'Light',
                      style: TextStyle(fontSize: 11.5, color: c.mutedForeground),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
        Padding(
          padding: const EdgeInsets.fromLTRB(10, 4, 10, 10),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: c.sidebarAccent,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              mainAxisAlignment:
                  collapsed ? MainAxisAlignment.center : MainAxisAlignment.start,
              children: [
                Icon(Icons.account_circle_outlined, size: 18, color: c.brand),
                if (!collapsed) ...[
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      userName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                          fontSize: 12.5, fontWeight: FontWeight.w600),
                    ),
                  ),
                  Semantics(
                    label: 'Sign Out',
                    button: true,
                    child: Tooltip(
                      message: 'Sign Out',
                      child: InkWell(
                        onTap: onLogout,
                        borderRadius: BorderRadius.circular(6),
                        child: Padding(
                          padding: const EdgeInsets.all(4),
                          child: Icon(Icons.logout, size: 16, color: c.destructive),
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}
