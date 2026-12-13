import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class PendingMutation {
  final int id;
  final String method;
  final String path;
  final String payloadJson;
  final String createdAt;

  PendingMutation({
    required this.id,
    required this.method,
    required this.path,
    required this.payloadJson,
    required this.createdAt,
  });

  Map<String, dynamic> get payload =>
      jsonDecode(payloadJson) as Map<String, dynamic>;
}

class OfflineDb {
  static Database? _db;
  static final Map<String, String> _webCacheFallback = {};
  static final List<PendingMutation> _webQueueFallback = [];
  static int _webSeq = 1;

  static Future<Database?> _database() async {
    if (kIsWeb) return null;
    if (_db != null) return _db!;
    try {
      final dbPath = p.join(await getDatabasesPath(), 'oiu_mobile_cache.db');
      _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE kv_cache (
            cache_key TEXT PRIMARY KEY,
            json_value TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE pending_mutations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            method TEXT NOT NULL,
            path TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          )
        ''');
      },
      );
      return _db!;
    } catch (_) {
      return null;
    }
  }

  static Future<void> setCache(String key, dynamic value) async {
    final encoded = jsonEncode(value);
    final db = await _database();
    if (db == null) {
      _webCacheFallback[key] = encoded;
      return;
    }
    await db.insert(
      'kv_cache',
      {
        'cache_key': key,
        'json_value': encoded,
        'updated_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  static Future<dynamic> getCache(String key) async {
    final db = await _database();
    if (db == null) {
      final raw = _webCacheFallback[key];
      return raw != null ? jsonDecode(raw) : null;
    }
    final rows = await db.query(
      'kv_cache',
      where: 'cache_key = ?',
      whereArgs: [key],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return jsonDecode(rows.first['json_value'] as String);
  }

  static Future<int> enqueueMutation(
    String method,
    String path,
    Map<String, dynamic> payload,
  ) async {
    final encoded = jsonEncode(payload);
    final now = DateTime.now().toIso8601String();
    final db = await _database();
    if (db == null) {
      final id = _webSeq++;
      _webQueueFallback.add(PendingMutation(
        id: id,
        method: method,
        path: path,
        payloadJson: encoded,
        createdAt: now,
      ));
      return id;
    }
    return db.insert('pending_mutations', {
      'method': method,
      'path': path,
      'payload_json': encoded,
      'created_at': now,
    });
  }

  static Future<List<PendingMutation>> getPendingMutations() async {
    final db = await _database();
    if (db == null) return List.of(_webQueueFallback);
    final rows = await db.query('pending_mutations', orderBy: 'id ASC');
    return rows
        .map((r) => PendingMutation(
              id: r['id'] as int,
              method: r['method'] as String,
              path: r['path'] as String,
              payloadJson: r['payload_json'] as String,
              createdAt: r['created_at'] as String,
            ))
        .toList();
  }

  static Future<void> removeMutation(int id) async {
    final db = await _database();
    if (db == null) {
      _webQueueFallback.removeWhere((m) => m.id == id);
      return;
    }
    await db.delete('pending_mutations', where: 'id = ?', whereArgs: [id]);
  }
}
