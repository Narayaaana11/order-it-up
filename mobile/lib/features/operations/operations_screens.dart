import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/server_config.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/formatters.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class WhatsAppScreen extends ConsumerStatefulWidget {
  const WhatsAppScreen({super.key});

  @override
  ConsumerState<WhatsAppScreen> createState() => _WhatsAppScreenState();
}

class _WhatsAppScreenState extends ConsumerState<WhatsAppScreen> {
  bool _loading = true;
  bool _connected = false;
  String _statusText = 'Disconnected';
  final _phoneCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (ref.read(serverConfigProvider).mode == ServerMode.cloud) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/whatsapp/status');
      if (res is Map<String, dynamic> && mounted) {
        setState(() {
          _connected = res['connected'] == true || res['status'] == 'connected';
          _statusText = res['status']?.toString() ??
              (_connected ? 'Connected' : 'Disconnected');
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _sendMessage() async {
    if (_phoneCtrl.text.trim().isEmpty || _msgCtrl.text.trim().isEmpty) return;
    try {
      await ref.read(apiClientProvider).post('/whatsapp/send', data: {
        'phone': _phoneCtrl.text.trim(),
        'message': _msgCtrl.text.trim(),
      });
      _msgCtrl.clear();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('WhatsApp message queued!')));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isCloud = ref.watch(serverConfigProvider).mode == ServerMode.cloud;
    if (isCloud) {
      return const AppShell(
        currentRoute: '/settings',
        title: 'WhatsApp',
        child: EmptyState(
          icon: Icons.chat_bubble_outline,
          title: 'WhatsApp unavailable in Cloud mode',
          subtitle:
              'WhatsApp Business Bridge is configured and executed on the local restaurant server.',
        ),
      );
    }
    return AppShell(
      currentRoute: '/settings',
      title: 'WhatsApp',
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Card(
            child: ListTile(
              leading: Icon(
                Icons.chat_outlined,
                color: _connected ? c.success : c.mutedForeground,
              ),
              title: const Text('WhatsApp Business Bridge',
                  style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text('Status: $_statusText'),
              trailing: OiuBadge(
                label: _connected ? 'Connected' : 'Offline',
                color: _connected ? c.success : c.warning,
                backgroundColor: (_connected ? c.success : c.warning)
                    .withValues(alpha: 0.14),
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Send Test / Customer Notification',
                      style:
                          TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Phone Number (with country code)',
                      hintText: '+91 9876543210',
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _msgCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Message',
                      hintText: 'Your order is ready for pickup!',
                    ),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton.icon(
                    onPressed: _sendMessage,
                    icon: const Icon(Icons.send, size: 17),
                    label: const Text('Send Message'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class AuditLogsScreen extends ConsumerStatefulWidget {
  const AuditLogsScreen({super.key});

  @override
  ConsumerState<AuditLogsScreen> createState() => _AuditLogsScreenState();
}

class _AuditLogsScreenState extends ConsumerState<AuditLogsScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _logs = const [];
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref
          .read(apiClientProvider)
          .get('/audit-logs', query: {'limit': '100'});
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['logs'] is List
              ? (res['logs'] as List).whereType<Map<String, dynamic>>().toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _logs = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final filtered = _logs.where((l) {
      if (_search.isEmpty) return true;
      final q = _search.toLowerCase();
      return (l['action'] ?? l['event_type'] ?? '')
              .toString()
              .toLowerCase()
              .contains(q) ||
          (l['actor_email'] ?? l['user_id'] ?? '')
              .toString()
              .toLowerCase()
              .contains(q);
    }).toList();

    return AppShell(
      currentRoute: '/settings',
      title: 'Audit Logs',
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: TextField(
              onChanged: (v) => setState(() => _search = v.trim()),
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search, size: 18),
                hintText: 'Filter by action or actor...',
                isDense: true,
              ),
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? const EmptyState(
                    icon: Icons.history_outlined,
                    title: 'No audit events recorded')
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final l = filtered[idx];
                        return Card(
                          child: ExpansionTile(
                            title: Text(
                              (l['action'] ?? l['event_type'] ?? 'Event')
                                  .toString(),
                              style: const TextStyle(
                                  fontWeight: FontWeight.w600, fontSize: 13.5),
                            ),
                            subtitle: Text(
                              '${l['actor_email'] ?? l['user_id'] ?? 'System'} • ${formatCompactDate(l['created_at']?.toString())}',
                              style: TextStyle(
                                  fontSize: 12, color: c.mutedForeground),
                            ),
                            children: [
                              Padding(
                                padding:
                                    const EdgeInsets.fromLTRB(16, 0, 16, 12),
                                child: Align(
                                  alignment: Alignment.centerLeft,
                                  child: Text(
                                    (l['details'] ??
                                            l['metadata'] ??
                                            l.toString())
                                        .toString(),
                                    style: TextStyle(
                                        fontSize: 11.5,
                                        color: c.mutedForeground),
                                  ),
                                ),
                              ),
                            ],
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

class SupportScreen extends ConsumerStatefulWidget {
  const SupportScreen({super.key});

  @override
  ConsumerState<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends ConsumerState<SupportScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _tickets = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (ref.read(serverConfigProvider).mode == ServerMode.cloud) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get('/support/tickets');
      final list = res is List
          ? res.whereType<Map<String, dynamic>>().toList()
          : (res is Map && res['tickets'] is List
              ? (res['tickets'] as List)
                  .whereType<Map<String, dynamic>>()
                  .toList()
              : <Map<String, dynamic>>[]);
      if (mounted) setState(() => _tickets = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createTicketDialog() async {
    final subjectCtrl = TextEditingController();
    final msgCtrl = TextEditingController();
    String priority = 'normal';

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('New Support Ticket'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: subjectCtrl,
                decoration: const InputDecoration(labelText: 'Subject *'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: priority,
                decoration:
                    const InputDecoration(labelText: 'Priority', isDense: true),
                items: const [
                  DropdownMenuItem(value: 'low', child: Text('Low')),
                  DropdownMenuItem(value: 'normal', child: Text('Normal')),
                  DropdownMenuItem(value: 'high', child: Text('High')),
                  DropdownMenuItem(value: 'urgent', child: Text('Urgent')),
                ],
                onChanged: (v) => setState(() => priority = v ?? 'normal'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: msgCtrl,
                maxLines: 3,
                decoration: const InputDecoration(labelText: 'Description *'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Submit'),
            ),
          ],
        ),
      ),
    );

    if (ok == true &&
        subjectCtrl.text.trim().isNotEmpty &&
        msgCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiClientProvider).post('/support/tickets', data: {
          'subject': subjectCtrl.text.trim(),
          'priority': priority,
          'message': msgCtrl.text.trim(),
        });
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    subjectCtrl.dispose();
    msgCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isCloud = ref.watch(serverConfigProvider).mode == ServerMode.cloud;
    if (isCloud) {
      return const AppShell(
        currentRoute: '/settings',
        title: 'Support',
        child: EmptyState(
          icon: Icons.support_agent_outlined,
          title: 'Local Support unavailable in Cloud mode',
          subtitle:
              'Desktop support diagnostics run on the local restaurant server.',
        ),
      );
    }
    return AppShell(
      currentRoute: '/settings',
      title: 'Support',
      actions: [
        IconButton(icon: const Icon(Icons.add), onPressed: _createTicketDialog),
        IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
      ],
      child: Column(
        children: [
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: _tickets.isEmpty
                ? const EmptyState(
                    icon: Icons.support_agent_outlined,
                    title: 'No support tickets',
                    subtitle: 'Tap + to submit a support request.',
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _tickets.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final t = _tickets[idx];
                        return Card(
                          child: ListTile(
                            title: Text(t['subject']?.toString() ?? 'Ticket',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600)),
                            subtitle: Text(
                              formatCompactDate(t['created_at']?.toString()),
                              style: TextStyle(
                                  fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: OiuBadge(
                              label: (t['status'] ?? 'open')
                                  .toString()
                                  .toUpperCase(),
                              color: c.brand,
                              backgroundColor: c.sidebarAccent,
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
