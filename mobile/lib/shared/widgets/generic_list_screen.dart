import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import 'app_shell.dart';
import 'ui_primitives.dart';

class GenericListScreen extends ConsumerStatefulWidget {
  final String route;
  final String title;
  final String endpoint;
  final String? listKey;
  final IconData emptyIcon;
  final String emptyTitle;
  final String Function(Map<String, dynamic> item) itemTitle;
  final String Function(Map<String, dynamic> item) itemSubtitle;
  final String? Function(Map<String, dynamic> item)? itemTrailing;
  final String? Function(Map<String, dynamic> item)? itemBadge;

  const GenericListScreen({
    super.key,
    required this.route,
    required this.title,
    required this.endpoint,
    this.listKey,
    required this.emptyIcon,
    required this.emptyTitle,
    required this.itemTitle,
    required this.itemSubtitle,
    this.itemTrailing,
    this.itemBadge,
  });

  @override
  ConsumerState<GenericListScreen> createState() => _GenericListScreenState();
}

class _GenericListScreenState extends ConsumerState<GenericListScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _items = const [];
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).get(widget.endpoint);
      List<Map<String, dynamic>> list = const [];
      if (res is List) {
        list = res.whereType<Map<String, dynamic>>().toList();
      } else if (res is Map) {
        if (widget.listKey != null && res[widget.listKey] is List) {
          list = (res[widget.listKey] as List)
              .whereType<Map<String, dynamic>>()
              .toList();
        } else {
          for (final v in res.values) {
            if (v is List) {
              list = v.whereType<Map<String, dynamic>>().toList();
              break;
            }
          }
        }
      }
      if (mounted) setState(() => _items = list);
    } catch (_) {} finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final filtered = _items.where((item) {
      if (_search.isEmpty) return true;
      final q = _search.toLowerCase();
      return widget.itemTitle(item).toLowerCase().contains(q) ||
          widget.itemSubtitle(item).toLowerCase().contains(q);
    }).toList();

    return AppShell(
      currentRoute: widget.route,
      title: widget.title,
      actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: TextField(
              onChanged: (v) => setState(() => _search = v.trim()),
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search, size: 18),
                hintText: 'Search ${widget.title.toLowerCase()}...',
                isDense: true,
              ),
            ),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: filtered.isEmpty
                ? EmptyState(icon: widget.emptyIcon, title: widget.emptyTitle)
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, idx) {
                        final item = filtered[idx];
                        final badge = widget.itemBadge?.call(item);
                        final trailing = widget.itemTrailing?.call(item);
                        return Card(
                          child: ListTile(
                            title: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    widget.itemTitle(item),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w600,
                                        fontSize: 14),
                                  ),
                                ),
                                if (badge != null && badge.isNotEmpty) ...[
                                  const SizedBox(width: 8),
                                  OiuBadge(label: badge),
                                ],
                              ],
                            ),
                            subtitle: Text(
                              widget.itemSubtitle(item),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                  fontSize: 12, color: c.mutedForeground),
                            ),
                            trailing: trailing != null
                                ? Text(
                                    trailing,
                                    style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      color: c.brand,
                                      fontSize: 13,
                                    ),
                                  )
                                : null,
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
