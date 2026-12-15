import type { Env } from '../routes/pairing';

export interface RealtimeEvent {
  type: 'order.created' | 'order.updated' | 'kds.updated' | 'table.updated' | 'entitlements.updated' | 'ping';
  orgId: string;
  branchId: string;
  entityId?: string;
  payload?: Record<string, unknown>;
  timestamp: string;
}

type SqlStorageLike = {
  exec: (query: string, ...bindings: unknown[]) => { toArray?: () => Array<Record<string, unknown>> };
};

export class RealtimeHub {
  private initialized = false;

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}

  private get sql(): SqlStorageLike | null {
    const storage = this.state.storage as unknown as { sql?: SqlStorageLike };
    return storage?.sql || null;
  }

  private ensureSchema(): void {
    if (this.initialized) return;
    this.initialized = true;
    const sql = this.sql;
    if (!sql) return;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS branch_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        entity_id TEXT,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureSchema();
    const url = new URL(request.url);

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      server.send(JSON.stringify({
        type: 'connected',
        timestamp: new Date().toISOString(),
      }));
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const event = (await request.json()) as RealtimeEvent;
      const serialized = JSON.stringify(event);
      const sql = this.sql;
      if (sql) {
        sql.exec(
          'INSERT INTO branch_events (type, entity_id, payload_json, created_at) VALUES (?, ?, ?, ?)',
          event.type,
          event.entityId || null,
          serialized,
          event.timestamp,
        );
        // Keep only the latest 100 events per branch hub to bound SQLite storage.
        sql.exec(
          'DELETE FROM branch_events WHERE id NOT IN (SELECT id FROM branch_events ORDER BY id DESC LIMIT 100)',
        );
      }

      for (const ws of this.state.getWebSockets()) {
        try {
          ws.send(serialized);
        } catch {
          try {
            ws.close(1011, 'Send failed');
          } catch {
            // Ignore closed socket errors.
          }
        }
      }

      return Response.json({
        ok: true,
        delivered: this.state.getWebSockets().length,
      });
    }

    if (url.pathname === '/events' && request.method === 'GET') {
      const sql = this.sql;
      const rows = sql?.exec('SELECT id, type, entity_id, payload_json, created_at FROM branch_events ORDER BY id DESC LIMIT 25').toArray?.() || [];
      return Response.json({
        ok: true,
        connectedClients: this.state.getWebSockets().length,
        events: rows.map((row) => ({
          id: row.id,
          type: row.type,
          entity_id: row.entity_id,
          created_at: row.created_at,
          data: typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : null,
        })),
      });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      try {
        ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
      } catch {
        // Ignore closed socket errors.
      }
      return;
    }
    try {
      const parsed = JSON.parse(message) as { type?: string };
      if (parsed?.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
      } else if (parsed?.type === 'auth') {
        ws.send(JSON.stringify({ type: 'auth_success', timestamp: new Date().toISOString() }));
      }
    } catch {
      // Ignore malformed non-JSON messages.
    }
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed.
    }
  }
}

export async function broadcastBranchEvent(
  env: Env,
  event: Omit<RealtimeEvent, 'timestamp'>,
): Promise<void> {
  if (!env.REALTIME_HUB || !event.orgId || !event.branchId) return;
  try {
    const id = env.REALTIME_HUB.idFromName(`${event.orgId}:${event.branchId}`);
    const stub = env.REALTIME_HUB.get(id);
    await stub.fetch('https://realtime-hub.internal/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...event,
        timestamp: new Date().toISOString(),
      }),
    });
  } catch {
    // Real-time broadcast is best-effort; never fail core POS writes.
  }
}

export async function dispatchBranchEvent(
  env: Env,
  ctx: ExecutionContext | undefined,
  event: Omit<RealtimeEvent, 'timestamp'>,
): Promise<void> {
  const task = broadcastBranchEvent(env, event);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(task);
    return;
  }
  await task;
}
