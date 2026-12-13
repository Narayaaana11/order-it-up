import 'package:intl/intl.dart';

String formatMoney(num amount, {String currency = 'INR'}) {
  final symbol = switch (currency.toUpperCase()) {
    'INR' => '₹',
    'USD' => r'$',
    'EUR' => '€',
    'GBP' => '£',
    'AED' => 'AED ',
    'SAR' => 'SAR ',
    _ => '$currency ',
  };
  final formatted = NumberFormat('#,##0.00').format(amount);
  return '$symbol$formatted';
}

String formatCompactDate(String? iso) {
  if (iso == null || iso.isEmpty) return '-';
  try {
    final dt = DateTime.parse(iso).toLocal();
    return DateFormat('dd MMM, hh:mm a').format(dt);
  } catch (_) {
    return iso;
  }
}

num asNum(dynamic value, [num fallback = 0]) {
  if (value is num) return value;
  if (value is String) return num.tryParse(value) ?? fallback;
  return fallback;
}
