import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/auth/role_permissions.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/server_config.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../../auth/auth_provider.dart';
import '../pos_provider.dart';

Future<void> showCreateCustomerModal({
  required BuildContext context,
  required WidgetRef ref,
  String initialPhone = '',
  String initialName = '',
}) async {
  final nameCtrl = TextEditingController(text: initialName);
  final phoneCtrl = TextEditingController(text: initialPhone);
  final emailCtrl = TextEditingController();

  await showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('New Customer'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: nameCtrl,
            decoration: const InputDecoration(labelText: 'Customer Name *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: phoneCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Phone Number *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: emailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'Email (optional)'),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          onPressed: () async {
            if (nameCtrl.text.trim().isEmpty || phoneCtrl.text.trim().isEmpty) {
              return;
            }
            try {
              await ref.read(posProvider.notifier).createCustomer(
                    name: nameCtrl.text,
                    phone: phoneCtrl.text,
                    email: emailCtrl.text,
                  );
              if (ctx.mounted) Navigator.of(ctx).pop();
            } catch (e) {
              if (ctx.mounted) {
                ScaffoldMessenger.of(ctx)
                    .showSnackBar(SnackBar(content: Text(e.toString())));
              }
            }
          },
          child: const Text('Create & Select'),
        ),
      ],
    ),
  );
  nameCtrl.dispose();
  phoneCtrl.dispose();
  emailCtrl.dispose();
}

Future<void> showEditCustomerModal({
  required BuildContext context,
  required WidgetRef ref,
  required String customerId,
  required String initialName,
  required String initialPhone,
  String initialEmail = '',
}) async {
  final nameCtrl = TextEditingController(text: initialName);
  final phoneCtrl = TextEditingController(text: initialPhone);
  final emailCtrl = TextEditingController(text: initialEmail);

  await showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Edit Customer'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: nameCtrl,
            decoration: const InputDecoration(labelText: 'Customer Name *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: phoneCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Phone Number *'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: emailCtrl,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'Email (optional)'),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(),
          child: const Text('Cancel'),
        ),
        ElevatedButton(
          onPressed: () async {
            if (nameCtrl.text.trim().isEmpty || phoneCtrl.text.trim().isEmpty) {
              return;
            }
            try {
              await ref
                  .read(apiClientProvider)
                  .put('/customers/$customerId', data: {
                'name': nameCtrl.text.trim(),
                'phone': phoneCtrl.text.trim(),
                if (emailCtrl.text.trim().isNotEmpty)
                  'email': emailCtrl.text.trim(),
              });
              ref.read(posProvider.notifier).setCustomer(
                    customerId,
                    nameCtrl.text.trim(),
                    phone: phoneCtrl.text.trim(),
                  );
              if (ctx.mounted) Navigator.of(ctx).pop();
            } catch (e) {
              if (ctx.mounted) {
                ScaffoldMessenger.of(ctx)
                    .showSnackBar(SnackBar(content: Text(e.toString())));
              }
            }
          },
          child: const Text('Save Changes'),
        ),
      ],
    ),
  );
  nameCtrl.dispose();
  phoneCtrl.dispose();
  emailCtrl.dispose();
}

Future<void> showPinSwitchModal({
  required BuildContext context,
  required WidgetRef ref,
}) async {
  final pinCtrl = TextEditingController();
  String? error;

  await showDialog<void>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        title: const Text('Switch Operator (PIN)'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: pinCtrl,
              keyboardType: TextInputType.number,
              obscureText: true,
              maxLength: 6,
              decoration: const InputDecoration(
                labelText: 'Staff PIN',
                hintText: '4–6 digit PIN',
              ),
            ),
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(error!,
                    style:
                        TextStyle(color: ctx.colors.destructive, fontSize: 12)),
              ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () async {
              try {
                await ref.read(authProvider.notifier).pinLogin(pinCtrl.text);
                if (!ctx.mounted) return;
                final role =
                    ref.read(authProvider).user?.role ?? UserRole.cashier;
                Navigator.of(ctx).pop();
                context.go(getLandingRoute(role));
              } catch (e) {
                setState(() => error = e.toString());
              }
            },
            child: const Text('Switch'),
          ),
        ],
      ),
    ),
  );
  pinCtrl.dispose();
}

Future<void> showCashDrawerShiftModal({
  required BuildContext context,
  required WidgetRef ref,
  required String currency,
}) async {
  final api = ref.read(apiClientProvider);
  final isCloud = ref.read(serverConfigProvider).mode == ServerMode.cloud;
  final amountCtrl = TextEditingController();
  final notesCtrl = TextEditingController();
  Map<String, dynamic>? shift;
  List<Map<String, dynamic>> closures = const [];
  bool loading = true;

  await showDialog<void>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) {
        if (loading) {
          if (isCloud) {
            api.get('/cash-closures').then((res) {
              if (ctx.mounted) {
                final list = res is Map && res['closures'] is List
                    ? (res['closures'] as List)
                        .whereType<Map<String, dynamic>>()
                        .toList()
                    : <Map<String, dynamic>>[];
                setState(() {
                  closures = list;
                  loading = false;
                });
              }
            }).catchError((_) {
              if (ctx.mounted) setState(() => loading = false);
            });
          } else {
            api.get('/cash-drawer/current').then((res) {
              if (ctx.mounted) {
                setState(() {
                  shift = res is Map<String, dynamic>
                      ? (res['shift'] as Map<String, dynamic>? ?? res)
                      : null;
                  loading = false;
                });
              }
            }).catchError((_) {
              if (ctx.mounted) setState(() => loading = false);
            });
          }
        }

        if (isCloud) {
          final latest = closures.isNotEmpty ? closures.first : null;
          return AlertDialog(
            title: const Text('Cloud Shift Cash Closure'),
            content: loading
                ? const SizedBox(
                    height: 80,
                    child: Center(child: CircularProgressIndicator()),
                  )
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        latest != null
                            ? 'Last Closure (#${latest['z_number'] ?? 1}): ${formatMoney(asNum(latest['counted_cash']), currency: currency)}'
                            : 'No cash closures recorded yet.',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: amountCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        decoration: const InputDecoration(
                          labelText: 'Counted Cash Amount',
                          isDense: true,
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: notesCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Notes (optional)',
                          isDense: true,
                        ),
                      ),
                    ],
                  ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: const Text('Close'),
              ),
              if (!loading)
                ElevatedButton(
                  onPressed: () async {
                    final amt = num.tryParse(amountCtrl.text.trim());
                    if (amt == null || amt < 0) return;
                    try {
                      await api.post('/cash-closures', data: {
                        'counted_cash_cents': (amt * 100).round(),
                        if (notesCtrl.text.trim().isNotEmpty)
                          'notes': notesCtrl.text.trim(),
                      });
                      if (ctx.mounted) {
                        Navigator.of(ctx).pop();
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                              content: Text('Shift cash closure recorded.')),
                        );
                      }
                    } catch (e) {
                      if (ctx.mounted) {
                        ScaffoldMessenger.of(ctx).showSnackBar(
                            SnackBar(content: Text(e.toString())));
                      }
                    }
                  },
                  child: const Text('Submit Closure'),
                ),
            ],
          );
        }

        final isOpen = shift != null &&
            (shift!['status'] == 'open' || shift!['id'] != null);
        return AlertDialog(
          title: const Text('Cash Drawer & Shift'),
          content: loading
              ? const SizedBox(
                  height: 80,
                  child: Center(child: CircularProgressIndicator()),
                )
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isOpen
                          ? 'Active Shift • Opening: ${formatMoney(asNum(shift!['opening_balance']), currency: currency)}'
                          : 'No active cash drawer shift.',
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: amountCtrl,
                      keyboardType:
                          const TextInputType.numberWithOptions(decimal: true),
                      decoration: InputDecoration(
                        labelText: isOpen
                            ? 'Closing Cash Count'
                            : 'Opening Cash Float',
                        isDense: true,
                      ),
                    ),
                  ],
                ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Close'),
            ),
            if (!loading && isOpen) ...[
              TextButton(
                onPressed: () async {
                  final amt = num.tryParse(amountCtrl.text.trim()) ?? 0;
                  if (amt <= 0) return;
                  try {
                    await api.post('/cash-drawer/movement', data: {
                      'type': 'cash_in',
                      'amount': amt,
                      'reason': 'Cash In'
                    });
                    if (ctx.mounted) Navigator.of(ctx).pop();
                  } catch (e) {
                    if (ctx.mounted) {
                      ScaffoldMessenger.of(ctx)
                          .showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  }
                },
                child: const Text('Cash In'),
              ),
              TextButton(
                onPressed: () async {
                  final amt = num.tryParse(amountCtrl.text.trim()) ?? 0;
                  if (amt <= 0) return;
                  try {
                    await api.post('/cash-drawer/movement', data: {
                      'type': 'cash_out',
                      'amount': amt,
                      'reason': 'Cash Out'
                    });
                    if (ctx.mounted) Navigator.of(ctx).pop();
                  } catch (e) {
                    if (ctx.mounted) {
                      ScaffoldMessenger.of(ctx)
                          .showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  }
                },
                child: const Text('Cash Out'),
              ),
            ],
            if (!loading)
              ElevatedButton(
                onPressed: () async {
                  final amt = num.tryParse(amountCtrl.text.trim()) ?? 0;
                  try {
                    if (isOpen) {
                      await api.post('/cash-drawer/close',
                          data: {'closing_balance': amt});
                    } else {
                      await api.post('/cash-drawer/open',
                          data: {'opening_balance': amt});
                    }
                    if (ctx.mounted) Navigator.of(ctx).pop();
                  } catch (e) {
                    if (ctx.mounted) {
                      ScaffoldMessenger.of(ctx)
                          .showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  }
                },
                child: Text(isOpen ? 'Close Shift' : 'Open Shift'),
              ),
          ],
        );
      },
    ),
  );
  amountCtrl.dispose();
  notesCtrl.dispose();
}

Future<void> showOpenTabsModal({
  required BuildContext context,
  required WidgetRef ref,
  required String currency,
}) async {
  final held = ref.read(posProvider).heldOrders;
  final api = ref.read(apiClientProvider);

  await showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 520, maxHeight: 460),
        child: FutureBuilder<dynamic>(
          future: api.get('/orders', query: {
            'payment_status': 'unpaid',
            'limit': '25'
          }).catchError((_) => const []),
          builder: (ctx, snap) {
            final raw = snap.data;
            final orders = raw is List
                ? raw.whereType<Map<String, dynamic>>().toList()
                : (raw is Map && raw['orders'] is List
                    ? (raw['orders'] as List)
                        .whereType<Map<String, dynamic>>()
                        .toList()
                    : <Map<String, dynamic>>[]);
            return Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
                  child: Row(
                    children: [
                      const Text('Open Tabs & Held Orders',
                          style: TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w700)),
                      const Spacer(),
                      IconButton(
                        onPressed: () => Navigator.of(ctx).pop(),
                        icon: const Icon(Icons.close, size: 20),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1),
                Expanded(
                  child: (held.isEmpty && orders.isEmpty)
                      ? const Center(
                          child: Text('No open tabs or held orders.'))
                      : ListView(
                          padding: const EdgeInsets.all(14),
                          children: [
                            if (held.isNotEmpty) ...[
                              const Text('Held Orders',
                                  style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700)),
                              const SizedBox(height: 6),
                              ...held.map((h) => Card(
                                    child: ListTile(
                                      title: Text(
                                          '${h.tableName} (${h.items.length} items)'),
                                      subtitle: Text(formatMoney(h.total,
                                          currency: currency)),
                                      trailing: ElevatedButton(
                                        onPressed: () {
                                          ref
                                              .read(posProvider.notifier)
                                              .recallHeldOrder(h.id);
                                          Navigator.of(ctx).pop();
                                        },
                                        child: const Text('Recall'),
                                      ),
                                    ),
                                  )),
                              const SizedBox(height: 12),
                            ],
                            if (orders.isNotEmpty) ...[
                              const Text('Unpaid Open Orders',
                                  style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700)),
                              const SizedBox(height: 6),
                              ...orders.map((o) => Card(
                                    child: ListTile(
                                      title: Text(
                                          '#${o['order_number'] ?? o['id']} • ${o['order_type'] ?? ''}'),
                                      subtitle: Text(formatMoney(
                                          asNum(
                                              o['total_amount'] ?? o['total']),
                                          currency: currency)),
                                      trailing: TextButton(
                                        onPressed: () {
                                          Navigator.of(ctx).pop();
                                          context.go('/orders');
                                        },
                                        child: const Text('View'),
                                      ),
                                    ),
                                  )),
                            ],
                          ],
                        ),
                ),
              ],
            );
          },
        ),
      ),
    ),
  );
}
