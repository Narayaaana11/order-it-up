import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class StaffScreen extends ConsumerStatefulWidget {
  const StaffScreen({super.key});

  @override
  ConsumerState<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends ConsumerState<StaffScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _staff = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/staff');
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['staff'] is List
              ? (res['staff'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _staff = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openStaffDialog([Map<String, dynamic>? existing]) async {
    final nameCtrl = TextEditingController(text: existing?['name']?.toString() ?? '');
    final emailCtrl = TextEditingController(text: existing?['email']?.toString() ?? '');
    final pinCtrl = TextEditingController();
    final passCtrl = TextEditingController();
    String role = (existing?['role']?.toString() ?? 'cashier').toLowerCase();

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: Text(existing == null ? 'Add Staff Member' : 'Edit Staff Member'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'Full Name *'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Email *'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: ['owner', 'manager', 'cashier', 'server', 'chef'].contains(role)
                      ? role
                      : 'cashier',
                  decoration: const InputDecoration(labelText: 'Role', isDense: true),
                  items: const [
                    DropdownMenuItem(value: 'owner', child: Text('Owner')),
                    DropdownMenuItem(value: 'manager', child: Text('Manager')),
                    DropdownMenuItem(value: 'cashier', child: Text('Cashier')),
                    DropdownMenuItem(value: 'server', child: Text('Server / Waiter')),
                    DropdownMenuItem(value: 'chef', child: Text('Chef (KDS)')),
                  ],
                  onChanged: (v) => setState(() => role = v ?? 'cashier'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: pinCtrl,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: InputDecoration(
                    labelText: existing == null ? '4–6 Digit PIN' : 'New PIN (leave blank to keep)',
                  ),
                ),
                if (existing == null)
                  TextField(
                    controller: passCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'Password *'),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );

    if (ok == true && nameCtrl.text.trim().isNotEmpty && emailCtrl.text.trim().isNotEmpty) {
      final payload = {
        'name': nameCtrl.text.trim(),
        'email': emailCtrl.text.trim(),
        'role': role,
        if (pinCtrl.text.trim().isNotEmpty) 'pin': pinCtrl.text.trim(),
        if (existing == null && passCtrl.text.isNotEmpty) 'password': passCtrl.text,
      };
      try {
        final api = ref.read(apiClientProvider);
        if (existing == null) {
          await api.post('/staff', data: payload);
        } else {
          await api.put('/staff/${existing['id']}', data: payload);
        }
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    nameCtrl.dispose();
    emailCtrl.dispose();
    pinCtrl.dispose();
    passCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return AppShell(
      currentRoute: '/settings',
      title: 'Staff',
      actions: [
        IconButton(icon: const Icon(Icons.add), onPressed: () => _openStaffDialog()),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: _staff.isEmpty
                ? const EmptyState(icon: Icons.badge_outlined, title: 'No staff found')
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _staff.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final s = _staff[idx];
                        return Card(
                          child: ListTile(
                            leading: CircleAvatar(
                              backgroundColor: c.sidebarAccent,
                              child: Text(
                                (s['name']?.toString() ?? 'S')[0].toUpperCase(),
                                style: TextStyle(color: c.brand, fontWeight: FontWeight.w700),
                              ),
                            ),
                            title: Text(s['name']?.toString() ?? 'Staff',
                                style: const TextStyle(fontWeight: FontWeight.w600)),
                            subtitle: Text(s['email']?.toString() ?? '',
                                style: TextStyle(fontSize: 12, color: c.mutedForeground)),
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                OiuBadge(
                                  label: (s['role'] ?? 'staff').toString().toUpperCase(),
                                  color: c.brand,
                                  backgroundColor: c.sidebarAccent,
                                ),
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18),
                                  onPressed: () => _openStaffDialog(s),
                                ),
                              ],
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
