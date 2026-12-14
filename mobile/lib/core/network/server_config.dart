import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum ServerMode { local, cloud }

class ServerConfig {
  final ServerMode mode;
  final String localServerUrl;
  final String cloudServerUrl;
  final String cloudApiKey;

  const ServerConfig({
    this.mode = ServerMode.cloud,
    this.localServerUrl = 'http://localhost:3001',
    this.cloudServerUrl = defaultCloudUrl,
    this.cloudApiKey = defaultCloudApiKey,
  });

  static const String defaultCloudUrl = String.fromEnvironment(
    'CLOUD_API_URL',
    defaultValue: 'https://orderitup-cloud-api.narayaaana11.workers.dev',
  );

  static const String defaultCloudApiKey = String.fromEnvironment(
    'CLOUD_API_KEY',
    defaultValue: '',
  );

  static const String _envLocalUrl = String.fromEnvironment(
    'LOCAL_SERVER_URL',
    defaultValue: '',
  );

  static const String _envDefaultMode = String.fromEnvironment(
    'DEFAULT_SERVER_MODE',
    defaultValue: 'cloud',
  );

  static ServerMode get defaultMode =>
      _envDefaultMode == 'local' ? ServerMode.local : ServerMode.cloud;

  static String get defaultLocalUrl {
    if (_envLocalUrl.isNotEmpty) return _envLocalUrl;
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
    String? cloudApiKey,
  }) {
    return ServerConfig(
      mode: mode ?? this.mode,
      localServerUrl: localServerUrl ?? this.localServerUrl,
      cloudServerUrl: cloudServerUrl ?? this.cloudServerUrl,
      cloudApiKey: cloudApiKey ?? this.cloudApiKey,
    );
  }
}

class ServerConfigNotifier extends StateNotifier<ServerConfig> {
  static const _kModeKey = 'oiu_server_mode';
  static const _kLocalUrlKey = 'oiu_local_server_url';
  static const _kCloudUrlKey = 'oiu_cloud_server_url';
  static const _kCloudApiKey = 'oiu_cloud_api_key';

  ServerConfigNotifier()
      : super(ServerConfig(
          mode: ServerConfig.defaultMode,
          localServerUrl: ServerConfig.defaultLocalUrl,
        )) {
    _load();
  }

  Future<void> _load() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final modeStr = prefs.getString(_kModeKey);
      final localUrl = prefs.getString(_kLocalUrlKey);
      final cloudUrl = prefs.getString(_kCloudUrlKey);
      final cloudApiKey = prefs.getString(_kCloudApiKey);
      state = ServerConfig(
        mode: modeStr == null
            ? ServerConfig.defaultMode
            : (modeStr == 'local' ? ServerMode.local : ServerMode.cloud),
        localServerUrl: (localUrl != null && localUrl.isNotEmpty)
            ? localUrl
            : ServerConfig.defaultLocalUrl,
        cloudServerUrl: (cloudUrl != null && cloudUrl.isNotEmpty)
            ? cloudUrl
            : ServerConfig.defaultCloudUrl,
        cloudApiKey: (cloudApiKey != null && cloudApiKey.isNotEmpty)
            ? cloudApiKey
            : ServerConfig.defaultCloudApiKey,
      );
    } catch (_) {}
  }

  Future<void> update({
    ServerMode? mode,
    String? localServerUrl,
    String? cloudServerUrl,
    String? cloudApiKey,
  }) async {
    final next = state.copyWith(
      mode: mode,
      localServerUrl: localServerUrl?.trim(),
      cloudServerUrl: cloudServerUrl?.trim(),
      cloudApiKey: cloudApiKey?.trim(),
    );
    state = next;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kModeKey, next.mode == ServerMode.cloud ? 'cloud' : 'local');
      await prefs.setString(_kLocalUrlKey, next.localServerUrl);
      await prefs.setString(_kCloudUrlKey, next.cloudServerUrl);
      await prefs.setString(_kCloudApiKey, next.cloudApiKey);
    } catch (_) {}
  }
}

final serverConfigProvider =
    StateNotifierProvider<ServerConfigNotifier, ServerConfig>((ref) {
  return ServerConfigNotifier();
});
