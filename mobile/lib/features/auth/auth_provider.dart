import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/auth/role_permissions.dart';
import '../../core/network/api_client.dart';

class AuthUser {
  final String id;
  final String name;
  final String email;
  final UserRole role;
  final String? branchId;

  const AuthUser({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.branchId,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? json['email']?.toString() ?? 'Staff',
      email: json['email']?.toString() ?? '',
      role: parseUserRole(json['role']?.toString()),
      branchId: json['branch_id']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'email': email,
        'role': role.name,
        'branch_id': branchId,
      };
}

class TenantInfo {
  final String id;
  final String businessName;
  final String currency;
  final String country;
  final String timezone;
  final String businessType;
  final UserRole role;

  const TenantInfo({
    required this.id,
    required this.businessName,
    this.currency = 'INR',
    this.country = 'IN',
    this.timezone = 'Asia/Kolkata',
    this.businessType = 'restaurant',
    this.role = UserRole.owner,
  });

  factory TenantInfo.fromJson(Map<String, dynamic> json) {
    return TenantInfo(
      id: json['id']?.toString() ?? 'local',
      businessName: json['business_name']?.toString() ??
          json['name']?.toString() ??
          'Order It Up',
      currency: json['currency']?.toString() ?? 'INR',
      country: json['country']?.toString() ?? 'IN',
      timezone: json['timezone']?.toString() ?? 'Asia/Kolkata',
      businessType: json['business_type']?.toString() ?? 'restaurant',
      role: parseUserRole(json['role']?.toString()),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'business_name': businessName,
        'currency': currency,
        'country': country,
        'timezone': timezone,
        'role': role.name,
      };
}

class QuickUser {
  final String id;
  final String name;
  final String email;
  final UserRole role;
  final String? branchId;
  final String? branchName;

  const QuickUser({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.branchId,
    this.branchName,
  });

  factory QuickUser.fromJson(Map<String, dynamic> json) {
    return QuickUser(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      email: json['email']?.toString() ?? '',
      role: parseUserRole(json['role']?.toString()),
      branchId: json['branch_id']?.toString(),
      branchName: json['branch_name']?.toString(),
    );
  }
}

class AuthState {
  final AuthUser? user;
  final String? token;
  final List<TenantInfo> tenants;
  final TenantInfo? currentTenant;
  final bool loading;
  final bool initialized;

  const AuthState({
    this.user,
    this.token,
    this.tenants = const [],
    this.currentTenant,
    this.loading = false,
    this.initialized = false,
  });

  bool get isAuthenticated =>
      user != null && token != null && currentTenant != null;

  AuthState copyWith({
    AuthUser? user,
    String? token,
    List<TenantInfo>? tenants,
    TenantInfo? currentTenant,
    bool? loading,
    bool? initialized,
    bool clearSession = false,
  }) {
    if (clearSession) {
      return AuthState(
        user: null,
        token: null,
        tenants: const [],
        currentTenant: null,
        loading: loading ?? false,
        initialized: initialized ?? this.initialized,
      );
    }
    return AuthState(
      user: user ?? this.user,
      token: token ?? this.token,
      tenants: tenants ?? this.tenants,
      currentTenant: currentTenant ?? this.currentTenant,
      loading: loading ?? this.loading,
      initialized: initialized ?? this.initialized,
    );
  }
}

class AuthNotifier extends StateNotifier<AuthState> {
  final ApiClient _api;
  static const _storage = FlutterSecureStorage();
  static const _kTokenKey = 'oiu_token';
  static const _kUserKey = 'oiu_user';
  static const _kTenantKey = 'oiu_tenant';

  AuthNotifier(this._api) : super(const AuthState()) {
    restoreSession();
  }

  Future<void> _writeSecret(String key, String value) async {
    try {
      await _storage.write(key: key, value: value);
    } catch (_) {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(key, value);
    }
  }

  Future<String?> _readSecret(String key) async {
    try {
      final v = await _storage.read(key: key);
      if (v != null) return v;
    } catch (_) {}
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(key);
  }

  Future<void> _deleteSecret(String key) async {
    try {
      await _storage.delete(key: key);
    } catch (_) {}
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(key);
  }

  Future<void> restoreSession() async {
    try {
      final token = await _readSecret(_kTokenKey);
      final userRaw = await _readSecret(_kUserKey);
      final tenantRaw = await _readSecret(_kTenantKey);
      if (token != null && token.isNotEmpty && userRaw != null) {
        _api.setToken(token);
        final user =
            AuthUser.fromJson(jsonDecode(userRaw) as Map<String, dynamic>);
        final tenant = tenantRaw != null
            ? TenantInfo.fromJson(jsonDecode(tenantRaw) as Map<String, dynamic>)
            : TenantInfo(
                id: 'local', businessName: 'Order It Up', role: user.role);
        state = AuthState(
          user: user,
          token: token,
          tenants: [tenant],
          currentTenant: tenant,
          initialized: true,
        );
        // Validate in background
        try {
          final me = await _api.get('/auth/me');
          if (me is Map<String, dynamic> &&
              me['user'] is Map<String, dynamic>) {
            final freshUser =
                AuthUser.fromJson(me['user'] as Map<String, dynamic>);
            await _writeSecret(_kUserKey, jsonEncode(freshUser.toJson()));
            state = state.copyWith(user: freshUser);
          }
        } on ApiException catch (e) {
          if (e.statusCode == 401) {
            final refreshed = await refreshSession();
            if (!refreshed) {
              await logout(notifyServer: false);
            }
          }
        } catch (_) {}
        return;
      }
    } catch (_) {}
    state = state.copyWith(initialized: true);
  }

  Future<bool> refreshSession() async {
    try {
      final res = await _api.post('/auth/refresh');
      if (res is Map<String, dynamic> &&
          (res['access_token'] ?? res['token']) != null &&
          res['user'] is Map<String, dynamic>) {
        await _applyAuthPayload(res);
        return true;
      }
    } catch (_) {}
    return false;
  }

  Future<void> _applyAuthPayload(Map<String, dynamic> data) async {
    final token = (data['access_token'] ?? data['token'] ?? '').toString();
    final user = AuthUser.fromJson(data['user'] as Map<String, dynamic>);
    final rawTenants = data['tenants'] as List?;
    final tenants = rawTenants != null && rawTenants.isNotEmpty
        ? rawTenants
            .whereType<Map<String, dynamic>>()
            .map(TenantInfo.fromJson)
            .toList()
        : [
            data['tenant'] is Map<String, dynamic>
                ? TenantInfo.fromJson(data['tenant'] as Map<String, dynamic>)
                : TenantInfo(
                    id: 'local', businessName: 'Order It Up', role: user.role)
          ];
    final current = tenants.length == 1
        ? tenants.first
        : (data['tenant'] is Map<String, dynamic>
            ? TenantInfo.fromJson(data['tenant'] as Map<String, dynamic>)
            : tenants.first);

    _api.setToken(token);
    await _writeSecret(_kTokenKey, token);
    await _writeSecret(_kUserKey, jsonEncode(user.toJson()));
    await _writeSecret(_kTenantKey, jsonEncode(current.toJson()));

    state = AuthState(
      user: user,
      token: token,
      tenants: tenants,
      currentTenant: current,
      loading: false,
      initialized: true,
    );
  }

  Future<void> login(String email, String password,
      {bool rememberMe = false}) async {
    state = state.copyWith(loading: true);
    try {
      final res = await _api.post('/auth/login', data: {
        'email': email.trim(),
        'password': password,
        'rememberMe': rememberMe,
      });
      await _applyAuthPayload(res as Map<String, dynamic>);
    } catch (e) {
      state = state.copyWith(loading: false);
      rethrow;
    }
  }

  Future<void> pinLogin(String pin) async {
    state = state.copyWith(loading: true);
    try {
      final res = await _api.post('/auth/pin-login', data: {'pin': pin.trim()});
      await _applyAuthPayload(res as Map<String, dynamic>);
    } catch (e) {
      state = state.copyWith(loading: false);
      rethrow;
    }
  }

  Future<void> quickLogin(String userId) async {
    state = state.copyWith(loading: true);
    try {
      final res =
          await _api.post('/auth/quick-login', data: {'userId': userId});
      await _applyAuthPayload(res as Map<String, dynamic>);
    } catch (e) {
      state = state.copyWith(loading: false);
      rethrow;
    }
  }

  Future<List<QuickUser>> fetchQuickUsers() async {
    try {
      final res = await _api.get('/auth/quick-users');
      if (res is Map<String, dynamic> && res['users'] is List) {
        return (res['users'] as List)
            .whereType<Map<String, dynamic>>()
            .map(QuickUser.fromJson)
            .toList();
      }
    } catch (_) {}
    return const [];
  }

  Future<void> selectTenant(TenantInfo tenant) async {
    await _writeSecret(_kTenantKey, jsonEncode(tenant.toJson()));
    state = state.copyWith(currentTenant: tenant);
  }

  Future<void> logout({bool notifyServer = true}) async {
    if (notifyServer) {
      try {
        await _api.post('/auth/logout');
      } catch (_) {}
    }
    _api.setToken(null);
    await _deleteSecret(_kTokenKey);
    await _deleteSecret(_kUserKey);
    await _deleteSecret(_kTenantKey);
    state = state.copyWith(clearSession: true, initialized: true);
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(ref.watch(apiClientProvider));
});
