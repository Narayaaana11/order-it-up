import 'dart:async';
import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import 'server_config.dart';

class KdsWebSocketService {
  final String wsUrl;
  WebSocketChannel? _channel;
  StreamSubscription? _sub;
  Timer? _reconnectTimer;
  bool _disposed = false;
  final _eventsController = StreamController<Map<String, dynamic>>.broadcast();
  final _connectedController = StreamController<bool>.broadcast();

  KdsWebSocketService(this.wsUrl);

  Stream<Map<String, dynamic>> get events => _eventsController.stream;
  Stream<bool> get connectionStatus => _connectedController.stream;

  void connect() {
    if (_disposed) return;
    _disconnectChannel();
    try {
      final uri = Uri.parse(wsUrl);
      _channel = WebSocketChannel.connect(uri);
      _connectedController.add(true);
      _sub = _channel!.stream.listen(
        (raw) {
          if (raw is String) {
            try {
              final decoded = jsonDecode(raw);
              if (decoded is Map<String, dynamic>) {
                _eventsController.add(decoded);
              }
            } catch (_) {}
          }
        },
        onError: (_) => _scheduleReconnect(),
        onDone: () => _scheduleReconnect(),
      );
    } catch (_) {
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    if (_disposed) return;
    _connectedController.add(false);
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(const Duration(seconds: 4), connect);
  }

  void _disconnectChannel() {
    _sub?.cancel();
    _sub = null;
    _channel?.sink.close();
    _channel = null;
  }

  void dispose() {
    _disposed = true;
    _reconnectTimer?.cancel();
    _disconnectChannel();
    _eventsController.close();
    _connectedController.close();
  }
}

final kdsWsProvider = Provider.autoDispose<KdsWebSocketService>((ref) {
  final config = ref.watch(serverConfigProvider);
  final service = KdsWebSocketService(config.kdsWsUrl);
  service.connect();
  ref.onDispose(service.dispose);
  return service;
});
