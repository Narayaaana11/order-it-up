import * as SQLite from "expo-sqlite";
import { Platform } from "react-native";
import type { OutboxMutation } from "../types/pos";
import { apiService } from "./api";

const WEB_CACHE_PREFIX = "oiu_cache_";
const WEB_OUTBOX_KEY = "oiu_outbox_mutations";
const webCache = new Map<string, string>();
let webOutbox: OutboxMutation[] = [];
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function readWebStorage(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Fallback to in-memory store
  }
  return null;
}

function writeWebStorage(key: string, value: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Fallback to in-memory store
  }
}

function loadWebOutbox(): OutboxMutation[] {
  const raw = readWebStorage(WEB_OUTBOX_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        webOutbox = parsed;
      }
    } catch {
      // Ignore malformed storage
    }
  }
  return webOutbox;
}

function saveWebOutbox(next: OutboxMutation[]): void {
  webOutbox = next;
  writeWebStorage(WEB_OUTBOX_KEY, JSON.stringify(next));
}

async function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("orderitup_mobile.db");
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS cache_entries (
          key TEXT PRIMARY KEY NOT NULL,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS outbox_mutations (
          id TEXT PRIMARY KEY NOT NULL,
          method TEXT NOT NULL,
          path TEXT NOT NULL,
          body_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function setCachedJson<T>(key: string, value: T): Promise<void> {
  if (Platform.OS === "web") {
    const serialized = JSON.stringify(value);
    webCache.set(key, serialized);
    writeWebStorage(`${WEB_CACHE_PREFIX}${key}`, serialized);
    return;
  }
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO cache_entries (key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), new Date().toISOString()]
  );
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  if (Platform.OS === "web") {
    const raw = webCache.get(key) ?? readWebStorage(`${WEB_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  const db = await getDb();
  const row = await db.getFirstAsync<{ value_json: string }>(
    "SELECT value_json FROM cache_entries WHERE key = ?",
    [key]
  );
  if (!row) return null;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return null;
  }
}

export async function enqueueMutation(
  method: OutboxMutation["method"],
  path: string,
  body: unknown
): Promise<string> {
  const id = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  if (Platform.OS === "web") {
    const current = loadWebOutbox();
    saveWebOutbox([
      ...current,
      {
        id,
        method,
        path,
        body_json: JSON.stringify(body ?? {}),
        created_at: new Date().toISOString(),
        attempts: 0,
      },
    ]);
    return id;
  }
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO outbox_mutations (id, method, path, body_json, created_at, attempts) VALUES (?, ?, ?, ?, ?, 0)`,
    [id, method, path, JSON.stringify(body ?? {}), new Date().toISOString()]
  );
  return id;
}

export async function getPendingOutboxCount(): Promise<number> {
  if (Platform.OS === "web") return loadWebOutbox().length;
  const db = await getDb();
  const row = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) as count FROM outbox_mutations"
  );
  return Number(row?.count ?? 0);
}

export async function listPendingOutbox(): Promise<OutboxMutation[]> {
  if (Platform.OS === "web") return [...loadWebOutbox()];
  const db = await getDb();
  return db.getAllAsync<OutboxMutation>(
    "SELECT * FROM outbox_mutations ORDER BY created_at ASC"
  );
}

export async function flushOutbox(): Promise<{ synced: number; remaining: number }> {
  if (Platform.OS === "web") {
    const current = loadWebOutbox();
    const remainingList: OutboxMutation[] = [];
    let synced = 0;
    for (const item of current) {
      try {
        const payload = JSON.parse(item.body_json);
        if (item.method === "POST") await apiService.post(item.path, payload);
        else if (item.method === "PATCH") await apiService.patch(item.path, payload);
        else if (item.method === "PUT") await apiService.put(item.path, payload);
        else if (item.method === "DELETE") await apiService.delete(item.path);
        synced += 1;
      } catch (err: any) {
        remainingList.push({ ...item, attempts: item.attempts + 1, last_error: err?.message || "Sync failed" });
      }
    }
    saveWebOutbox(remainingList);
    return { synced, remaining: remainingList.length };
  }
  const db = await getDb();
  const pending = await listPendingOutbox();
  let synced = 0;

  for (const item of pending) {
    try {
      const payload = JSON.parse(item.body_json);
      if (item.method === "POST") await apiService.post(item.path, payload);
      else if (item.method === "PATCH") await apiService.patch(item.path, payload);
      else if (item.method === "PUT") await apiService.put(item.path, payload);
      else if (item.method === "DELETE") await apiService.delete(item.path);

      await db.runAsync("DELETE FROM outbox_mutations WHERE id = ?", [item.id]);
      synced += 1;
    } catch (err: any) {
      await db.runAsync(
        "UPDATE outbox_mutations SET attempts = attempts + 1, last_error = ? WHERE id = ?",
        [err?.message || "Sync failed", item.id]
      );
    }
  }

  const remaining = await getPendingOutboxCount();
  return { synced, remaining };
}
