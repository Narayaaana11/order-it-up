import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_theme.dart';
import '../../auth/auth_provider.dart';

Future<void> showPosLockModal({
  required BuildContext context,
  required WidgetRef ref,
  required String staffName,
}) {
  return showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) => _PosLockDialog(ref: ref, staffName: staffName),
  );
}

class _PosLockDialog extends StatefulWidget {
  final WidgetRef ref;
  final String staffName;

  const _PosLockDialog({required this.ref, required this.staffName});

  @override
  State<_PosLockDialog> createState() => _PosLockDialogState();
}

class _PosLockDialogState extends State<_PosLockDialog> {
  String _pin = '';
  String? _error;
  bool _loading = false;

  void _appendDigit(String d) {
    if (_pin.length >= 6) return;
    setState(() {
      _pin += d;
      _error = null;
    });
  }

  void _backspace() {
    if (_pin.isEmpty) return;
    setState(() {
      _pin = _pin.substring(0, _pin.length - 1);
      _error = null;
    });
  }

  Future<void> _unlock() async {
    if (_pin.length < 4) {
      setState(() => _error = 'Enter 4–6 digit staff PIN');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.ref.read(authProvider.notifier).pinLogin(_pin);
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString().replaceFirst('Exception: ', '');
          _pin = '';
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 340),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: c.sidebarAccent,
                  shape: BoxShape.circle,
                ),
                child: Icon(Icons.lock_outline, color: c.brand, size: 28),
              ),
              const SizedBox(height: 12),
              const Text(
                'POS Terminal Locked',
                style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 4),
              Text(
                'Signed in as ${widget.staffName}',
                style: TextStyle(fontSize: 12.5, color: c.mutedForeground),
              ),
              const SizedBox(height: 16),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: List.generate(
                  6,
                  (i) => Container(
                    margin: const EdgeInsets.symmetric(horizontal: 5),
                    width: 14,
                    height: 14,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: i < _pin.length ? c.brand : c.muted,
                      border: Border.all(color: c.border),
                    ),
                  ),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(
                  _error!,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: c.destructive),
                ),
              ],
              const SizedBox(height: 16),
              GridView.count(
                shrinkWrap: true,
                crossAxisCount: 3,
                mainAxisSpacing: 8,
                crossAxisSpacing: 8,
                childAspectRatio: 1.5,
                physics: const NeverScrollableScrollPhysics(),
                children: [
                  for (final d in ['1', '2', '3', '4', '5', '6', '7', '8', '9'])
                    OutlinedButton(
                      onPressed: _loading ? null : () => _appendDigit(d),
                      child: Text(d,
                          style: const TextStyle(
                              fontSize: 18, fontWeight: FontWeight.w700)),
                    ),
                  OutlinedButton(
                    onPressed: _loading ? null : _backspace,
                    child: const Icon(Icons.backspace_outlined, size: 18),
                  ),
                  OutlinedButton(
                    onPressed: _loading ? null : () => _appendDigit('0'),
                    child: const Text('0',
                        style: TextStyle(
                            fontSize: 18, fontWeight: FontWeight.w700)),
                  ),
                  ElevatedButton(
                    onPressed: _loading ? null : _unlock,
                    child: _loading
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                                strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.check, size: 18),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
