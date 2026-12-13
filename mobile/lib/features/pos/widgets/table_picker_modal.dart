import 'package:flutter/material.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../pos_provider.dart';

Future<void> showTablePickerModal({
  required BuildContext context,
  required List<Map<String, dynamic>> tables,
  required String? selectedTableId,
  required List<HeldOrder> heldOrders,
  required String currency,
  required void Function(String? id, String? label) onSelectTable,
  required void Function(String heldId) onRecallHeld,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 640, maxHeight: 540),
        child: _TablePickerBody(
          tables: tables,
          selectedTableId: selectedTableId,
          heldOrders: heldOrders,
          currency: currency,
          onSelectTable: (id, label) {
            onSelectTable(id, label);
            Navigator.of(ctx).pop();
          },
          onRecallHeld: (heldId) {
            onRecallHeld(heldId);
            Navigator.of(ctx).pop();
          },
        ),
      ),
    ),
  );
}

class _TablePickerBody extends StatelessWidget {
  final List<Map<String, dynamic>> tables;
  final String? selectedTableId;
  final List<HeldOrder> heldOrders;
  final String currency;
  final void Function(String? id, String? label) onSelectTable;
  final void Function(String heldId) onRecallHeld;

  const _TablePickerBody({
    required this.tables,
    required this.selectedTableId,
    required this.heldOrders,
    required this.currency,
    required this.onSelectTable,
    required this.onRecallHeld,
  });

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return DefaultTabController(
      length: heldOrders.isEmpty ? 1 : 2,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 4),
            child: Row(
              children: [
                const Text(
                  'Select Table',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                ),
                const Spacer(),
                if (selectedTableId != null)
                  TextButton(
                    onPressed: () => onSelectTable(null, null),
                    child: const Text('Clear Table'),
                  ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close, size: 20),
                ),
              ],
            ),
          ),
          if (heldOrders.isNotEmpty)
            TabBar(
              tabs: [
                Tab(text: 'Tables (${tables.length})'),
                Tab(text: 'Held Orders (${heldOrders.length})'),
              ],
            ),
          Expanded(
            child: heldOrders.isEmpty
                ? _buildTableGrid(c)
                : TabBarView(
                    children: [
                      _buildTableGrid(c),
                      _buildHeldList(c),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildTableGrid(AppColors c) {
    if (tables.isEmpty) {
      return const Center(child: Text('No dining tables configured.'));
    }
    return GridView.builder(
      padding: const EdgeInsets.all(16),
      gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
        maxCrossAxisExtent: 145,
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
        childAspectRatio: 1.15,
      ),
      itemCount: tables.length,
      itemBuilder: (_, idx) {
        final t = tables[idx];
        final id = t['id']?.toString() ?? '';
        final label =
            t['table_number']?.toString() ?? t['name']?.toString() ?? 'Table';
        final status = (t['status']?.toString() ?? 'available').toLowerCase();
        final capacity = t['capacity'] ?? 4;
        final isSelected = id == selectedTableId;
        final statusColor = status == 'occupied'
            ? c.warning
            : status == 'reserved'
                ? Colors.blue
                : c.success;

        return InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () => onSelectTable(id, label),
          child: Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: isSelected ? c.sidebarAccent : c.background,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: isSelected ? c.brand : c.border,
                width: isSelected ? 1.8 : 1,
              ),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                            fontWeight: FontWeight.w700, fontSize: 13.5),
                      ),
                    ),
                    Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: statusColor,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ],
                ),
                Text(
                  '$capacity seats',
                  style: TextStyle(fontSize: 11, color: c.mutedForeground),
                ),
                Text(
                  status.toUpperCase(),
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    color: statusColor,
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildHeldList(AppColors c) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: heldOrders.length,
      separatorBuilder: (_, __) => const SizedBox(height: 8),
      itemBuilder: (_, idx) {
        final h = heldOrders[idx];
        return Card(
          child: ListTile(
            title: Text(
              '${h.tableName} • ${h.items.length} item${h.items.length == 1 ? '' : 's'}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            subtitle: Text(
              'Total: ${formatMoney(h.total, currency: currency)} • Pax ${h.pax}',
            ),
            trailing: ElevatedButton(
              onPressed: () => onRecallHeld(h.id),
              child: const Text('Recall'),
            ),
          ),
        );
      },
    );
  }
}
