import 'package:flutter/material.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/formatters.dart';
import '../pos_provider.dart';

class PaymentResult {
  final String method;
  final String paymentStatus;
  final num discountAmount;
  final List<Map<String, dynamic>>? splitPayments;

  const PaymentResult({
    required this.method,
    required this.paymentStatus,
    required this.discountAmount,
    this.splitPayments,
  });
}

Future<PaymentResult?> showPaymentModal({
  required BuildContext context,
  required num subtotal,
  required num taxTotal,
  required num initialDiscount,
  required String initialMethod,
  required String orderType,
  required String currency,
  PaymentCapabilities capabilities = const PaymentCapabilities.all(),
}) {
  return showDialog<PaymentResult>(
    context: context,
    builder: (ctx) => Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 500),
        child: _PaymentDialogBody(
          subtotal: subtotal,
          taxTotal: taxTotal,
          initialDiscount: initialDiscount,
          initialMethod: initialMethod,
          orderType: orderType,
          currency: currency,
          capabilities: capabilities,
        ),
      ),
    ),
  );
}

class _PaymentDialogBody extends StatefulWidget {
  final num subtotal;
  final num taxTotal;
  final num initialDiscount;
  final String initialMethod;
  final String orderType;
  final String currency;
  final PaymentCapabilities capabilities;

  const _PaymentDialogBody({
    required this.subtotal,
    required this.taxTotal,
    required this.initialDiscount,
    required this.initialMethod,
    required this.orderType,
    required this.currency,
    required this.capabilities,
  });

  @override
  State<_PaymentDialogBody> createState() => _PaymentDialogBodyState();
}

class _PaymentDialogBodyState extends State<_PaymentDialogBody> {
  late String _method;
  late final TextEditingController _discountCtrl;
  late final TextEditingController _tenderedCtrl;
  late final TextEditingController _cashSplitCtrl;
  late final TextEditingController _cardSplitCtrl;
  bool _percentDiscount = false;

  @override
  void initState() {
    super.initState();
    _method = widget.capabilities.allows(widget.initialMethod)
        ? widget.initialMethod
        : 'cash';
    _discountCtrl = TextEditingController(
      text: widget.initialDiscount > 0 ? '${widget.initialDiscount}' : '',
    );
    _tenderedCtrl = TextEditingController();
    _cashSplitCtrl = TextEditingController();
    _cardSplitCtrl = TextEditingController();
  }

  @override
  void dispose() {
    _discountCtrl.dispose();
    _tenderedCtrl.dispose();
    _cashSplitCtrl.dispose();
    _cardSplitCtrl.dispose();
    super.dispose();
  }

  num get _discountAmount {
    final raw = num.tryParse(_discountCtrl.text.trim()) ?? 0;
    if (raw <= 0) return 0;
    if (_percentDiscount) {
      final pct = raw > 100 ? 100 : raw;
      return (widget.subtotal + widget.taxTotal) * (pct / 100);
    }
    return raw;
  }

  num get _grandTotal {
    final t = widget.subtotal + widget.taxTotal - _discountAmount;
    return t < 0 ? 0 : t;
  }

  num get _tendered => num.tryParse(_tenderedCtrl.text.trim()) ?? _grandTotal;
  num get _changeDue {
    final d = _tendered - _grandTotal;
    return d > 0 ? d : 0;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    const methods = [
      ('cash', 'Cash', Icons.payments_outlined),
      ('card', 'Card', Icons.credit_card_outlined),
      ('upi', 'UPI', Icons.qr_code_2),
      ('split', 'Split', Icons.call_split),
    ];

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Text(
                'Checkout & Payment',
                style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
              ),
              const Spacer(),
              IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close, size: 20),
              ),
            ],
          ),
          const Divider(),
          const SizedBox(height: 6),
          Row(
            children: methods.map((m) {
              final allowed = widget.capabilities.allows(m.$1);
              final active = _method == m.$1;
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: Opacity(
                    opacity: allowed ? 1.0 : 0.45,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(10),
                      onTap:
                          allowed ? () => setState(() => _method = m.$1) : null,
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        decoration: BoxDecoration(
                          color: active ? c.brand : c.muted,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(
                          children: [
                            Icon(m.$3,
                                size: 18,
                                color: active ? Colors.white : c.foreground),
                            const SizedBox(height: 4),
                            Text(
                              m.$2,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: active ? Colors.white : c.foreground,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
          if (!widget.capabilities.card || !widget.capabilities.upi) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: c.warning.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: c.warning.withValues(alpha: 0.35)),
              ),
              child: Row(
                children: [
                  Icon(Icons.info_outline, size: 16, color: c.warning),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      widget.capabilities.reason ??
                          'Card/UPI unavailable; only cash can be recorded.',
                      style: TextStyle(fontSize: 12, color: c.foreground),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _discountCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    labelText: _percentDiscount ? 'Discount (%)' : 'Discount',
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              ToggleButtons(
                isSelected: [!_percentDiscount, _percentDiscount],
                onPressed: (i) => setState(() => _percentDiscount = i == 1),
                borderRadius: BorderRadius.circular(8),
                constraints: const BoxConstraints(minHeight: 38, minWidth: 42),
                children: [
                  Text(widget.currency == 'INR' ? '₹' : '\$'),
                  const Text('%'),
                ],
              ),
            ],
          ),
          if (_method == 'cash') ...[
            const SizedBox(height: 12),
            TextField(
              controller: _tenderedCtrl,
              keyboardType:
                  const TextInputType.numberWithOptions(decimal: true),
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                labelText: 'Cash Tendered',
                hintText: formatMoney(_grandTotal, currency: widget.currency),
                isDense: true,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                ActionChip(
                  label: const Text('Exact'),
                  onPressed: () {
                    _tenderedCtrl.text = _grandTotal.toStringAsFixed(2);
                    setState(() {});
                  },
                ),
                for (final amt in [50, 100, 200, 500])
                  ActionChip(
                    label: Text('+$amt'),
                    onPressed: () {
                      final next =
                          (_tendered == _grandTotal ? 0 : _tendered) + amt;
                      _tenderedCtrl.text = next.toStringAsFixed(2);
                      setState(() {});
                    },
                  ),
              ],
            ),
            const SizedBox(height: 8),
            // TouchNumberPad matching Desktop POS
            GridView.count(
              shrinkWrap: true,
              crossAxisCount: 3,
              mainAxisSpacing: 6,
              crossAxisSpacing: 6,
              childAspectRatio: 2.5,
              physics: const NeverScrollableScrollPhysics(),
              children: [
                for (final key in [
                  '1',
                  '2',
                  '3',
                  '4',
                  '5',
                  '6',
                  '7',
                  '8',
                  '9',
                  '.',
                  '0',
                  '⌫'
                ])
                  OutlinedButton(
                    onPressed: () {
                      final cur = _tenderedCtrl.text;
                      if (key == '⌫') {
                        _tenderedCtrl.text =
                            cur.isEmpty ? '' : cur.substring(0, cur.length - 1);
                      } else if (key == '.' && cur.contains('.')) {
                        return;
                      } else {
                        _tenderedCtrl.text = '$cur$key';
                      }
                      setState(() {});
                    },
                    child: Text(key,
                        style: const TextStyle(
                            fontSize: 15, fontWeight: FontWeight.w700)),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('Change Due',
                    style: TextStyle(color: c.mutedForeground, fontSize: 13)),
                Text(
                  formatMoney(_changeDue, currency: widget.currency),
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: c.success,
                  ),
                ),
              ],
            ),
          ],
          if (_method == 'split') ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _cashSplitCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(
                      labelText: 'Cash Portion',
                      isDense: true,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _cardSplitCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(
                      labelText: 'Card/UPI Portion',
                      isDense: true,
                    ),
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: c.muted.withValues(alpha: 0.5),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Column(
              children: [
                _summaryRow('Subtotal',
                    formatMoney(widget.subtotal, currency: widget.currency)),
                const SizedBox(height: 4),
                _summaryRow('Tax',
                    formatMoney(widget.taxTotal, currency: widget.currency)),
                if (_discountAmount > 0) ...[
                  const SizedBox(height: 4),
                  _summaryRow('Discount',
                      '-${formatMoney(_discountAmount, currency: widget.currency)}'),
                ],
                const Divider(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Total Due',
                        style: TextStyle(
                            fontSize: 15, fontWeight: FontWeight.w800)),
                    Text(
                      formatMoney(_grandTotal, currency: widget.currency),
                      style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: c.brand),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              if (widget.orderType == 'dine_in') ...[
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.of(context).pop(
                      PaymentResult(
                        method: _method,
                        paymentStatus: 'unpaid',
                        discountAmount: _discountAmount,
                      ),
                    ),
                    child: const Text('Pay Later (KOT)'),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              Expanded(
                flex: 2,
                child: SizedBox(
                  height: 46,
                  child: ElevatedButton(
                    onPressed: () {
                      List<Map<String, dynamic>>? splits;
                      if (_method == 'split') {
                        final cash =
                            num.tryParse(_cashSplitCtrl.text.trim()) ?? 0;
                        final card = num.tryParse(_cardSplitCtrl.text.trim()) ??
                            (_grandTotal - cash);
                        splits = [
                          {'method': 'cash', 'amount': cash},
                          {'method': 'card', 'amount': card < 0 ? 0 : card},
                        ];
                      }
                      Navigator.of(context).pop(
                        PaymentResult(
                          method: _method,
                          paymentStatus: 'paid',
                          discountAmount: _discountAmount,
                          splitPayments: splits,
                        ),
                      );
                    },
                    child: Text(
                        'Pay ${formatMoney(_grandTotal, currency: widget.currency)}'),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _summaryRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(fontSize: 12.5)),
        Text(value,
            style:
                const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
      ],
    );
  }
}
