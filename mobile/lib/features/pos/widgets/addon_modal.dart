import 'package:flutter/material.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../pos_provider.dart';

Future<void> showAddonModal({
  required BuildContext context,
  required PosProduct product,
  required List<Map<String, dynamic>> groups,
  required String currency,
  List<PosAddon> initialAddons = const [],
  String initialNotes = '',
  bool isEdit = false,
  required void Function(List<PosAddon> addons, String notes) onConfirm,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _AddonSheet(
      product: product,
      groups: groups,
      currency: currency,
      initialAddons: initialAddons,
      initialNotes: initialNotes,
      isEdit: isEdit,
      onConfirm: onConfirm,
    ),
  );
}

class _AddonSheet extends StatefulWidget {
  final PosProduct product;
  final List<Map<String, dynamic>> groups;
  final String currency;
  final List<PosAddon> initialAddons;
  final String initialNotes;
  final bool isEdit;
  final void Function(List<PosAddon> addons, String notes) onConfirm;

  const _AddonSheet({
    required this.product,
    required this.groups,
    required this.currency,
    required this.initialAddons,
    required this.initialNotes,
    required this.isEdit,
    required this.onConfirm,
  });

  @override
  State<_AddonSheet> createState() => _AddonSheetState();
}

class _AddonSheetState extends State<_AddonSheet> {
  late final Map<String, PosAddon> _selected;
  late final TextEditingController _notesCtrl;

  @override
  void initState() {
    super.initState();
    _selected = {for (final a in widget.initialAddons) a.id: a};
    _notesCtrl = TextEditingController(text: widget.initialNotes);
  }

  @override
  void dispose() {
    _notesCtrl.dispose();
    super.dispose();
  }

  bool get _isValid {
    for (final g in widget.groups) {
      final required = g['is_required'] == true || g['is_required'] == 1;
      final minSel = asNum(g['min_selections']).toInt();
      final effectiveMin = required && minSel < 1 ? 1 : minSel;
      if (effectiveMin <= 0) continue;
      final addons = (g['addons'] as List? ?? []).whereType<Map<String, dynamic>>();
      final count = addons.where((a) => _selected.containsKey(a['id']?.toString())).length;
      if (count < effectiveMin) return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final totalUnit = widget.product.price +
        _selected.values.fold<num>(0, (s, a) => s + a.price);

    return Padding(
      padding: EdgeInsets.fromLTRB(
        16,
        16,
        16,
        MediaQuery.viewInsetsOf(context).bottom + 16,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.product.name,
                        style: const TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w700),
                      ),
                      Text(
                        formatMoney(totalUnit, currency: widget.currency),
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: c.brand,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            const Divider(),
            ...widget.groups.map((g) {
              final addonsRaw =
                  (g['addons'] as List? ?? []).whereType<Map<String, dynamic>>().toList();
              final isRequired =
                  g['is_required'] == true || g['is_required'] == 1;
              final maxSel = asNum(g['max_selections']).toInt();
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          g['name']?.toString() ?? 'Options',
                          style: const TextStyle(
                              fontSize: 13.5, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(width: 8),
                        if (isRequired)
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 7, vertical: 2),
                            decoration: BoxDecoration(
                              color: c.brand.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              'Required',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w600,
                                color: c.brand,
                              ),
                            ),
                          ),
                      ],
                    ),
                    ...addonsRaw.map((raw) {
                      final addon = PosAddon.fromJson(raw);
                      final checked = _selected.containsKey(addon.id);
                      return CheckboxListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        value: checked,
                        title: Text(addon.name),
                        secondary: Text(
                          addon.price > 0
                              ? '+${formatMoney(addon.price, currency: widget.currency)}'
                              : 'Free',
                          style: TextStyle(color: c.mutedForeground),
                        ),
                        onChanged: (v) {
                          setState(() {
                            if (v == true) {
                              if (maxSel == 1) {
                                for (final other in addonsRaw) {
                                  _selected.remove(other['id']?.toString());
                                }
                              } else if (maxSel > 0) {
                                final currentCount = addonsRaw
                                    .where((o) =>
                                        _selected.containsKey(o['id']?.toString()))
                                    .length;
                                if (currentCount >= maxSel) return;
                              }
                              _selected[addon.id] = addon;
                            } else {
                              _selected.remove(addon.id);
                            }
                          });
                        },
                      );
                    }),
                  ],
                ),
              );
            }),
            TextField(
              controller: _notesCtrl,
              decoration: const InputDecoration(
                labelText: 'Kitchen Notes (optional)',
                hintText: 'e.g. No onions, extra crispy',
                isDense: true,
              ),
            ),
            const SizedBox(height: 14),
            SizedBox(
              height: 46,
              child: ElevatedButton(
                onPressed: _isValid
                    ? () {
                        widget.onConfirm(
                          _selected.values.toList(),
                          _notesCtrl.text.trim(),
                        );
                        Navigator.of(context).pop();
                      }
                    : null,
                child: Text(widget.isEdit ? 'Update Item' : 'Add to Cart'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
