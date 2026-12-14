import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../network/api_client.dart';
import '../network/server_config.dart';
import 'offline_db.dart';

class SyncState {
  final bool isOnline;
  final int pendingCount;
  final bool isSyncing;
  final DateTime? lastSyncedAt;

  const SyncState({
    this.isOnline = true,
    this.pendingCount = 0,
    this.isSyncing = false,
    this.lastSyncedAt,
  });

  SyncState copyWith({
    bool? isOnline,
    int? pendingCount,
    bool? isSyncing,
    DateTime? lastSyncedAt,
  }) {
    return SyncState(
      isOnline: isOnline ?? this.isOnline,
      pendingCount: pendingCount ?? this.pendingCount,
      isSyncing: isSyncing ?? this.isSyncing,
      lastSyncedAt: lastSyncedAt ?? this.lastSyncedAt,
    );
  }
}

class SyncNotifier extends StateNotifier<SyncState> {
  final ApiClient _api;
  final Ref _ref;
  StreamSubscription? _sub;
  Timer? _periodicSyncTimer;

  SyncNotifier(this._api, this._ref, {bool autoInit = true})
      : super(const SyncState()) {
    if (autoInit) _init();
  }

  Future<void> _init() async {
    await refreshPendingCount();
    if (!mounted) return;
    try {
      final results = await Connectivity().checkConnectivity();
      if (!mounted) return;
      final online = !results.contains(ConnectivityResult.none);
      state = state.copyWith(isOnline: online);
      if (online) {
        await flushQueue();
      }
      if (!mounted) return;
      _sub = Connectivity().onConnectivityChanged.listen((results) {
        if (!mounted) return;
        final nowOnline = !results.contains(ConnectivityResult.none);
        state = state.copyWith(isOnline: nowOnline);
        if (nowOnline) {
          flushQueue();
        }
      });
      // Sync local DB every 2 hours when running in Local mode.
      _periodicSyncTimer = Timer.periodic(const Duration(hours: 2), (_) {
        if (_ref.read(serverConfigProvider).mode == ServerMode.local &&
            state.isOnline) {
          flushQueue();
        }
      });
    } catch (_) {}
  }

  Future<void> refreshPendingCount() async {
    final items = await OfflineDb.getPendingMutations();
    if (!mounted) return;
    state = state.copyWith(pendingCount: items.length);
  }

  Future<void> enqueueOffline(
    String method,
    String path,
    Map<String, dynamic> payload,
  ) async {
    await OfflineDb.enqueueMutation(method, path, payload);
    await refreshPendingCount();
  }

  Future<int> flushQueue() async {
    if (state.isSyncing) return 0;
    final items = await OfflineDb.getPendingMutations();
    if (items.isEmpty) {
      state = state.copyWith(pendingCount: 0);
      return 0;
    }
    state = state.copyWith(isSyncing: true);
    int flushed = 0;
    try {
      for (final item in items) {
        try {
          if (item.method == 'POST') {
            await _api.post(item.path, data: item.payload);
          } else if (item.method == 'PUT') {
            await _api.put(item.path, data: item.payload);
          } else if (item.method == 'PATCH') {
            await _api.patch(item.path, data: item.payload);
          }
          await OfflineDb.removeMutation(item.id);
          flushed++;
        } catch (_) {
          break;
        }
      }
    } finally {
      final remaining = await OfflineDb.getPendingMutations();
      if (mounted) {
        state = state.copyWith(
          isSyncing: false,
          pendingCount: remaining.length,
          lastSyncedAt: DateTime.now(),
        );
      }
    }
    return flushed;
  }

  @override
  void dispose() {
    _sub?.cancel();
    _periodicSyncTimer?.cancel();
    super.dispose();
  }
}

final syncProvider = StateNotifierProvider<SyncNotifier, SyncState>((ref) {
  return SyncNotifier(ref.watch(apiClientProvider), ref);
});
