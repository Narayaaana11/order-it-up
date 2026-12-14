import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'server_config.dart';

class ApiException implements Exception {
  final int? statusCode;
  final String message;
  final Map<String, dynamic>? data;

  ApiException(this.message, {this.statusCode, this.data});

  @override
  String toString() => message;
}

class ApiClient {
  final Dio _dio;
  String? _token;
  String _cloudApiKey;
  bool _isCloudMode;

  ApiClient(
    String baseUrl, {
    String cloudApiKey = '',
    bool isCloudMode = true,
  })  : _cloudApiKey = cloudApiKey,
        _isCloudMode = isCloudMode,
        _dio = Dio(BaseOptions(
          baseUrl: baseUrl,
          connectTimeout: const Duration(seconds: 8),
          receiveTimeout: const Duration(seconds: 15),
          headers: {'Content-Type': 'application/json'},
        )) {
    _dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) {
        if (_token != null && _token!.isNotEmpty) {
          options.headers['Authorization'] = 'Bearer $_token';
        }
        if (_isCloudMode && _cloudApiKey.isNotEmpty) {
          options.headers['X-API-Key'] = _cloudApiKey;
        }
        handler.next(options);
      },
    ));
  }

  void updateConfig(ServerConfig config) {
    _dio.options.baseUrl = config.apiBaseUrl;
    _cloudApiKey = config.cloudApiKey;
    _isCloudMode = config.mode == ServerMode.cloud;
  }

  void updateBaseUrl(String baseUrl) {
    _dio.options.baseUrl = baseUrl;
  }

  void setToken(String? token) {
    _token = token;
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    try {
      final res = await _dio.get(path, queryParameters: query);
      return res.data;
    } on DioException catch (e) {
      throw _toApiException(e);
    }
  }

  Future<dynamic> post(String path, {dynamic data}) async {
    try {
      final res = await _dio.post(path, data: data);
      return res.data;
    } on DioException catch (e) {
      throw _toApiException(e);
    }
  }

  Future<dynamic> put(String path, {dynamic data}) async {
    try {
      final res = await _dio.put(path, data: data);
      return res.data;
    } on DioException catch (e) {
      throw _toApiException(e);
    }
  }

  Future<dynamic> patch(String path, {dynamic data}) async {
    try {
      final res = await _dio.patch(path, data: data);
      return res.data;
    } on DioException catch (e) {
      throw _toApiException(e);
    }
  }

  Future<dynamic> delete(String path) async {
    try {
      final res = await _dio.delete(path);
      return res.data;
    } on DioException catch (e) {
      throw _toApiException(e);
    }
  }

  ApiException _toApiException(DioException e) {
    final status = e.response?.statusCode;
    final body = e.response?.data;
    if (body is Map<String, dynamic>) {
      final msg = body['error']?.toString() ??
          body['message']?.toString() ??
          e.message ??
          'Request failed';
      return ApiException(msg, statusCode: status, data: body);
    }
    return ApiException(
      e.message ?? 'Network connection failed',
      statusCode: status,
    );
  }
}

final apiClientProvider = Provider<ApiClient>((ref) {
  final initialConfig = ref.read(serverConfigProvider);
  final client = ApiClient(
    initialConfig.apiBaseUrl,
    cloudApiKey: initialConfig.cloudApiKey,
    isCloudMode: initialConfig.mode == ServerMode.cloud,
  );
  ref.listen<ServerConfig>(serverConfigProvider, (_, next) {
    client.updateConfig(next);
  });
  return client;
});
