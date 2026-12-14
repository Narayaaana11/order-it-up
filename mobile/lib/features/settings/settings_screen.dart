import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/auth/role_permissions.dart';
import '../../core/network/server_config.dart';
import '../../core/storage/sync_service.dart';
import '../../core/theme/theme_provider.dart';
import '../../features/auth/auth_provider.dart';
import '../../shared/widgets/app_shell.dart';

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  late TextEditingController _localUrlCtrl;
  late TextEditingController _cloudUrlCtrl;

  @override
  void initState() {
    super.initState();
    final cfg = ref.read(serverConfigProvider);
    _localUrlCtrl = TextEditingController(text: cfg.localServerUrl);
    _cloudUrlCtrl = TextEditingController(text: cfg.cloudServerUrl);
  }

  @override
  void dispose() {
    _localUrlCtrl.dispose();
    _cloudUrlCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cfg = ref.watch(serverConfigProvider);
    final themeMode = ref.watch(themeModeProvider);
    final sync = ref.watch(syncProvider);
    final role = ref.watch(authProvider).user?.role ?? UserRole.cashier;

    final subLinks = [
      (route: '/staff', label: 'Staff', subtitle: 'Team & PIN access', icon: Icons.badge_outlined, roles: ownerManager),
      (route: '/customers', label: 'Customers', subtitle: 'Directory & loyalty', icon: Icons.people_outline, roles: ownerManagerCashier),
      (route: '/expenses', label: 'Expenses', subtitle: 'Store expenses & bills', icon: Icons.payments_outlined, roles: ownerManager),
      (route: '/whatsapp', label: 'WhatsApp', subtitle: 'Order & bill alerts', icon: Icons.chat_outlined, roles: ownerManagerCashier),
      (route: '/audit-logs', label: 'Audit Logs', subtitle: 'Activity & security log', icon: Icons.history_outlined, roles: ownerManager),
      (route: '/support', label: 'Support', subtitle: 'Help & diagnostics', icon: Icons.support_agent_outlined, roles: allRoles),
    ].where((l) => l.roles.contains(role)).toList();

    return AppShell(
      currentRoute: '/settings',
      title: 'Settings',
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Server & Sync',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  SegmentedButton<ServerMode>(
                    segments: const [
                      ButtonSegment(value: ServerMode.local, label: Text('Local POS (:3001)')),
                      ButtonSegment(value: ServerMode.cloud, label: Text('Cloud API')),
                    ],
                    selected: {cfg.mode},
                    onSelectionChanged: (s) =>
                        ref.read(serverConfigProvider.notifier).update(mode: s.first),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _localUrlCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Local Desktop POS URL',
                      hintText: 'http://192.168.1.10:3001',
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _cloudUrlCtrl,
                    decoration: const InputDecoration(labelText: 'Cloud API URL'),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      ElevatedButton(
                        onPressed: () async {
                          await ref.read(serverConfigProvider.notifier).update(
                                localServerUrl: _localUrlCtrl.text,
                                cloudServerUrl: _cloudUrlCtrl.text,
                              );
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Server settings saved')),
                            );
                          }
                        },
                        child: const Text('Save Server Config'),
                      ),
                      const SizedBox(width: 10),
                      OutlinedButton(
                        onPressed: () =>
                            ref.read(syncProvider.notifier).flushQueue(),
                        child: Text('Sync Queue (${sync.pendingCount})'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Appearance',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  SegmentedButton<ThemeMode>(
                    segments: const [
                      ButtonSegment(value: ThemeMode.system, label: Text('System')),
                      ButtonSegment(value: ThemeMode.light, label: Text('Light')),
                      ButtonSegment(value: ThemeMode.dark, label: Text('Dark')),
                    ],
                    selected: {themeMode},
                    onSelectionChanged: (s) =>
                        ref.read(themeModeProvider.notifier).setMode(s.first),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.fromLTRB(16, 16, 16, 8),
                  child: Text('Store & Operations',
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                ),
                const Divider(height: 1),
                ...subLinks.map((link) => ListTile(
                      leading: Icon(link.icon, size: 20),
                      title: Text(link.label,
                          style: const TextStyle(
                              fontSize: 14, fontWeight: FontWeight.w600)),
                      subtitle: Text(link.subtitle,
                          style: const TextStyle(fontSize: 12)),
                      trailing: const Icon(Icons.chevron_right, size: 18),
                      onTap: () => context.go(link.route),
                    )),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
