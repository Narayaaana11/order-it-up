import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum ServerMode { local, cloud }

class ServerConfig {
  final ServerMode mode;
  final String localServerUrl;
  final String cloudServerUrl;

  const ServerConfig({
    this.mode = ServerMode.cloud,
    this.localServerUrl = 'http://localhost:3001',
    this.cloudServerUrl = defaultCloudUrl,
  });

  static const String defaultCloudUrl =
      'https://orderitup-cloud-api.narayaaana11.workers.dev';

  static String get defaultLocalUrl {
    if (kIsWeb) return 'http://localhost:3001';
    if (defaultTargetPlatform == TargetPlatform.android) {
      // Android emulator maps 10.0.2.2 to host machine; physical devices can set LAN IP or oiu.local
      return 'http://10.0.2.2:3001';
    }
    return 'http://localhost:3001';
  }

  String get activeBaseUrl {
    final raw = mode == ServerMode.cloud ? cloudServerUrl : localServerUrl;
    return raw.replaceAll(RegExp(r'/+$'), '');
  }

  String get apiBaseUrl => '$activeBaseUrl/api';

  String get kdsWsUrl {
    final uri = Uri.parse(activeBaseUrl);
    final wsScheme = uri.scheme == 'https' ? 'wss' : 'ws';
    final path = mode == ServerMode.cloud ? '/ws/kds' : '/kds';
    return uri.replace(scheme: wsScheme, path: path).toString();
  }

  ServerConfig copyWith({
    ServerMode? mode,
    String? localServerUrl,
    String? cloudServerUrl,
  }) {
    return ServerConfig(
      mode: mode ?? this.mode,
      localServerUrl: localServerUrl ?? this.localServerUrl,
      cloudServerUrl: cloudServerUrl ?? this.cloudServerUrl,
    );
  }
}

class ServerConfigNotifier extends StateNotifier<ServerConfig> {
  static const _kModeKey = 'oiu_server_mode';
  static const _kLocalUrlKey = 'oiu_local_server_url';
  static const _kCloudUrlKey = 'oiu_cloud_server_url';

  ServerConfigNotifier() : super(ServerConfig(mode: ServerMode.cloud, localServerUrl: ServerConfig.defaultLocalUrl)) {
    _load();
  }

  Future<void> _load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final modeStr = prefs.getString(_kModeKey);
      final localUrl = prefs.getString(_kLocalUrlKey);
      final cloudUrl = prefs.getString(_kCloudUrlKey);
      state = ServerConfig(
        mode: modeStr == 'local' ? ServerMode.local : ServerMode.cloud,
        localServerUrl: (localUrl != null && localUrl.isNotEmpty)
            ? localUrl
            : ServerConfig.defaultLocalUrl,
        cloudServerUrl: (cloudUrl != null && cloudUrl.isNotEmpty)
            ? cloudUrl
            : ServerConfig.defaultCloudUrl,
      );
    } catch (_) {}
  }

  Future<void> update({
    ServerMode? mode,
    String? localServerUrl,
    String? cloudServerUrl,
  }) async {
    final next = state.copyWith(
      mode: mode,
      localServerUrl: localServerUrl?.trim(),
      cloudServerUrl: cloudServerUrl?.trim(),
    );
    state = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kModeKey, next.mode == ServerMode.cloud ? 'cloud' : 'local');
      await prefs.setString(_kLocalUrlKey, next.localServerUrl);
      await prefs.setString(_kCloudUrlKey, next.cloudServerUrl);
    } catch (_) {}
  }
}

final serverConfigProvider =
    StateNotifierProvider<ServerConfigNotifier, ServerConfig>((ref) {
  return ServerConfigNotifier();
});
