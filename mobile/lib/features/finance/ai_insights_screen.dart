import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/server_config.dart';
import '../../core/theme/app_theme.dart';
import '../../shared/widgets/app_shell.dart';
import '../../shared/widgets/ui_primitives.dart';

class AiInsightsScreen extends ConsumerStatefulWidget {
  const AiInsightsScreen({super.key});

  @override
  ConsumerState<AiInsightsScreen> createState() => _AiInsightsScreenState();
}

class _AiInsightsScreenState extends ConsumerState<AiInsightsScreen> {
  final _promptCtrl = TextEditingController();
  bool _loading = false;
  String? _answer;

  @override
  void dispose() {
    _promptCtrl.dispose();
    super.dispose();
  }

  Future<void> _ask() async {
    final q = _promptCtrl.text.trim();
    if (q.isEmpty) return;
    setState(() => _loading = true);
    try {
      final res = await ref
          .read(apiClientProvider)
          .post('/ai/copilot', data: {'prompt': q});
      setState(() {
        _answer = (res is Map
                ? (res['reply'] ?? res['answer'] ?? res.toString())
                : res.toString())
            .toString();
      });
    } catch (e) {
      setState(() => _answer = 'Copilot unavailable: $e');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isCloud = ref.watch(serverConfigProvider).mode == ServerMode.cloud;
    if (isCloud) {
      return const AppShell(
        currentRoute: '/ai-insights',
        title: 'AI Insights',
        child: EmptyState(
          icon: Icons.auto_awesome_outlined,
          title: 'AI Copilot unavailable in Cloud mode',
          subtitle:
              'Desktop/local AI assistant runs on the local restaurant server; Cloud has no model service.',
        ),
      );
    }
    return AppShell(
      currentRoute: '/ai-insights',
      title: 'AI Insights',
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(Icons.auto_awesome, color: c.brand, size: 20),
                      const SizedBox(width: 8),
                      const Text('Order It Up AI Copilot',
                          style: TextStyle(
                              fontSize: 15, fontWeight: FontWeight.w700)),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _promptCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      hintText:
                          'Ask about top-selling items, peak hours, or stock alerts...',
                    ),
                  ),
                  const SizedBox(height: 10),
                  ElevatedButton.icon(
                    onPressed: _loading ? null : _ask,
                    icon: const Icon(Icons.send, size: 16),
                    label: Text(_loading ? 'Thinking...' : 'Ask Copilot'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          if (_answer != null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(_answer!,
                    style: const TextStyle(fontSize: 14, height: 1.45)),
              ),
            )
          else
            const EmptyState(
              icon: Icons.auto_awesome_outlined,
              title: 'Ask a business question',
              subtitle:
                  'Analyze sales trends, menu performance, and operations.',
            ),
        ],
      ),
    );
  }
}
