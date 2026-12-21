'use client';

import { useEffect, useRef, useState } from 'react';
import { cloudApi, getCloudWsUrl, isCloudApiActive } from '@/lib/api';
import { useBranchStore } from '@/store/branch';

export type CloudRealtimeEventType =
  | 'order.created'
  | 'order.updated'
  | 'order.cancelled'
  | 'payment.updated'
  | 'kds.ticket.created'
  | 'kds.updated'
  | 'table.updated'
  | 'dashboard.metrics.updated'
  | 'inventory.updated'
  | 'inventory.low_stock'
  | 'entitlements.updated'
  | 'ping'
  | 'pong'
  | 'connected'
  | 'auth_success';

export interface CloudRealtimeEvent {
  type: CloudRealtimeEventType;
  event?: CloudRealtimeEventType;
  eventId?: string;
  seq?: number;
  version?: number;
  orgId?: string;
  restaurantId?: string;
  branchId?: string;
  entityId?: string;
  payload?: Record<string, unknown>;
  data?: Record<string, unknown>;
  latestSeq?: number;
  timestamp?: string;
}

type EventListener = (event: CloudRealtimeEvent) => void;
type StatusListener = (connected: boolean) => void;

let sharedWs: WebSocket | null = null;
let sharedConnected = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let reconnectAttempt = 0;
let activeConnectionKey: string | null = null;
const branchSeqCursors = new Map<string, number>();
const branchConnectedOnce = new Set<string>();
const seenEventIds = new Set<string>();
const eventListeners = new Set<EventListener>();
const statusListeners = new Set<StatusListener>();
const resyncListeners = new Set<() => void>();

function notifyResync() {
  for (const listener of resyncListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

function getConnectionKey(orgId: string | null, branchId: string): string {
  return `${orgId || 'default'}:${branchId}`;
}

function readStoredOrgId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawUser = localStorage.getItem('user');
    if (rawUser) {
      const parsedUser = JSON.parse(rawUser) as { organization_id?: string | null };
      if (parsedUser?.organization_id) return String(parsedUser.organization_id);
    }
    const rawTenant = localStorage.getItem('tenant');
    if (rawTenant) {
      const parsedTenant = JSON.parse(rawTenant) as { organization_id?: string | null; id?: string | null };
      if (parsedTenant?.organization_id) return String(parsedTenant.organization_id);
      if (parsedTenant?.id) return String(parsedTenant.id);
    }
  } catch {
    // Ignore storage parse failures
  }
  return null;
}

function trackAndDedupeEvent(connectionKey: string, event: CloudRealtimeEvent): boolean {
  if (typeof event.seq === 'number') {
    const current = branchSeqCursors.get(connectionKey) ?? 0;
    if (event.seq > current) {
      branchSeqCursors.set(connectionKey, event.seq);
    }
  }
  if (event.eventId) {
    if (seenEventIds.has(event.eventId)) {
      return false;
    }
    seenEventIds.add(event.eventId);
    if (seenEventIds.size > 250) {
      const oldest = seenEventIds.values().next().value;
      if (oldest) seenEventIds.delete(oldest);
    }
  }
  return true;
}

async function reconcileMissedEvents(connectionKey: string, branchId: string) {
  const initialCursor = branchSeqCursors.get(connectionKey) ?? 0;
  let cursor = initialCursor;
  if (!branchId || cursor <= 0 || eventListeners.size === 0) return;
  try {
    let gapDetected = false;
    let replayExhausted = false;
    for (let page = 0; page < 5; page += 1) {
      const res = await cloudApi.get('/api/realtime/events', {
        params: { branch_id: branchId, since: cursor },
      });
      const events = (res.data?.events || []) as Array<{ seq?: number; data?: CloudRealtimeEvent | null }>;
      if (events.length === 0) break;
      if (page === 0 && typeof events[0]?.seq === 'number' && events[0].seq > initialCursor + 1) {
        gapDetected = true;
      }
      for (const row of events) {
        const evt = row?.data;
        if (!evt) continue;
        const eventType = evt.event || evt.type;
        if (!eventType || eventType === 'ping' || eventType === 'pong' || eventType === 'connected') continue;
        const seq = typeof row.seq === 'number' ? row.seq : evt.seq;
        const normalized: CloudRealtimeEvent = {
          ...evt,
          type: eventType,
          seq,
        };
        if (typeof seq === 'number' && seq > cursor) {
          cursor = seq;
        }
        if (trackAndDedupeEvent(connectionKey, normalized)) {
          notifyEvent(normalized);
        }
      }
      if (!res.data?.hasMore && events.length < 100) {
        break;
      }
      if (page === 4) {
        replayExhausted = true;
        if (typeof res.data?.latestSeq === 'number' && res.data.latestSeq > cursor) {
          branchSeqCursors.set(connectionKey, res.data.latestSeq);
        }
      }
    }
    if (gapDetected || replayExhausted) {
      notifyResync();
    }
  } catch {
    // Reconciliation is best-effort; fallback polling handles recovery if offline.
  }
}

function notifyStatus(connected: boolean) {
  sharedConnected = connected;
  for (const listener of statusListeners) {
    try {
      listener(connected);
    } catch {
      // Ignore listener errors
    }
  }
}

function notifyEvent(event: CloudRealtimeEvent) {
  for (const listener of eventListeners) {
    try {
      listener(event);
    } catch {
      // Ignore listener errors
    }
  }
}

function readStoredBranchId(): string | null {
  if (typeof window === 'undefined') return null;
  const branchState = useBranchStore.getState();
  const orgId = readStoredOrgId();
  if (branchState.resolved && (!orgId || branchState.orgId === orgId)) {
    const effective = branchState.getEffectiveBranchId();
    if (effective) return effective;
  }
  try {
    const rawUser = localStorage.getItem('user');
    if (rawUser) {
      const parsedUser = JSON.parse(rawUser) as { assigned_branch_id?: string | null; branch_id?: string | null };
      if (parsedUser?.assigned_branch_id) return String(parsedUser.assigned_branch_id);
      if (parsedUser?.branch_id) return String(parsedUser.branch_id);
    }
  } catch {
    // Ignore storage parse failures
  }
  return null;
}

async function resolveBranchId(preferredBranchId?: string | null): Promise<string | null> {
  const orgId = readStoredOrgId();
  const branchState = useBranchStore.getState();
  if (orgId && (!branchState.resolved || branchState.orgId !== orgId)) {
    let role: string | null = null;
    let assignedBranchId: string | null = null;
    try {
      const rawUser = localStorage.getItem('user');
      if (rawUser) {
        const parsed = JSON.parse(rawUser) as { role?: string; assigned_branch_id?: string | null };
        role = parsed.role || null;
        assignedBranchId = parsed.assigned_branch_id || null;
      }
    } catch {}
    await branchState.loadBranches(orgId, role, assignedBranchId);
  }
  const latest = useBranchStore.getState();
  if (preferredBranchId && preferredBranchId.trim() && preferredBranchId.trim() !== 'all') {
    const trimmed = preferredBranchId.trim();
    if (!latest.resolved || latest.branches.some((b) => b.id === trimmed)) {
      return trimmed;
    }
  }
  const effective = latest.getEffectiveBranchId();
  if (effective) return effective;
  return readStoredBranchId();
}

function clearTimers() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

let disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;

function disconnectSharedSocket() {
  clearTimers();
  if (sharedWs) {
    const wsToClose = sharedWs;
    sharedWs = null;
    wsToClose.onmessage = null;
    wsToClose.onclose = null;
    wsToClose.onerror = null;
    if (wsToClose.readyState === WebSocket.CONNECTING) {
      wsToClose.onopen = () => {
        try {
          wsToClose.close();
        } catch {
          // Ignore close errors
        }
      };
    } else {
      wsToClose.onopen = null;
      try {
        wsToClose.close();
      } catch {
        // Ignore close errors
      }
    }
  }
  if (sharedConnected) {
    notifyStatus(false);
  }
}

async function ensureSharedConnection(preferredBranchId?: string | null) {
  if (typeof window === 'undefined' || !isCloudApiActive()) return;
  if (eventListeners.size === 0) return;

  const token = localStorage.getItem('cloud_token') || localStorage.getItem('token');
  if (!token) return;

  const branchId = await resolveBranchId(preferredBranchId);
  if (!branchId || eventListeners.size === 0) return;

  const orgId = readStoredOrgId();
  const connectionKey = getConnectionKey(orgId, branchId);
  const branchChanged = activeConnectionKey !== null && activeConnectionKey !== connectionKey;

  if (branchChanged) {
    disconnectSharedSocket();
    reconnectAttempt = 0;
    notifyResync();
  }

  activeConnectionKey = connectionKey;

  if (sharedWs && (sharedWs.readyState === WebSocket.OPEN || sharedWs.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    const wsUrl = getCloudWsUrl('pos', { token, branchId });
    const ws = new WebSocket(wsUrl);
    sharedWs = ws;

    ws.onopen = () => {
      if (ws !== sharedWs) {
        ws.close();
        return;
      }
      const isReconnect = branchConnectedOnce.has(connectionKey);
      branchConnectedOnce.add(connectionKey);
      reconnectAttempt = 0;
      notifyStatus(true);
      clearTimers();
      if (isReconnect) {
        void reconcileMissedEvents(connectionKey, branchId);
      }
      heartbeatTimer = setInterval(() => {
        if (sharedWs?.readyState === WebSocket.OPEN) {
          try {
            sharedWs.send('ping');
          } catch {
            // Ignore send failure; onclose will reconnect
          }
        }
      }, 30000);
    };

    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as CloudRealtimeEvent;
        const eventType = parsed?.event || parsed?.type;
        if (!parsed || !eventType || eventType === 'pong' || eventType === 'ping') return;
        if (eventType === 'connected') {
          if (typeof parsed.latestSeq === 'number') {
            const currentCursor = branchSeqCursors.get(connectionKey) ?? 0;
            if (currentCursor === 0) {
              branchSeqCursors.set(connectionKey, parsed.latestSeq);
            } else if (parsed.latestSeq > currentCursor) {
              void reconcileMissedEvents(connectionKey, branchId);
            }
          }
          return;
        }
        const normalized: CloudRealtimeEvent = { ...parsed, type: eventType };
        if (trackAndDedupeEvent(connectionKey, normalized)) {
          notifyEvent(normalized);
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      if (sharedWs !== ws) return;
      sharedWs = null;
      clearTimers();
      notifyStatus(false);
      if (eventListeners.size > 0 && isCloudApiActive()) {
        const jitter = Math.floor(Math.random() * 400);
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempt++), 30000) + jitter;
        reconnectTimer = setTimeout(() => {
          void ensureSharedConnection();
        }, delay);
      }
    };

    ws.onerror = () => {
      if (sharedWs === ws) {
        try {
          ws.close();
        } catch {
          // Ignore close errors
        }
      }
    };
  } catch {
    // WebSocket construction failed; fallback polling remains active
  }
}

export interface UseCloudRealtimeOptions {
  enabled?: boolean;
  branchId?: string | null;
  types?: CloudRealtimeEventType[];
  onEvent: (event: CloudRealtimeEvent) => void;
  onResync?: () => void;
}

/**
 * Subscribes to the shared Cloud RealtimeHub WebSocket when Cloud API is active.
 * Multiple mounted components share a single multiplexed WebSocket connection.
 */
export function useCloudRealtime({
  enabled = true,
  branchId,
  types,
  onEvent,
  onResync,
}: UseCloudRealtimeOptions): { connected: boolean } {
  const [connected, setConnected] = useState<boolean>(false);
  const onEventRef = useRef(onEvent);
  const onResyncRef = useRef(onResync);
  const typesRef = useRef(types);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onResyncRef.current = onResync;
  }, [onResync]);

  useEffect(() => {
    typesRef.current = types;
  }, [types]);

  useEffect(() => {
    if (!enabled || !isCloudApiActive()) {
      return;
    }

    const handleEvent: EventListener = (event) => {
      const allowed = typesRef.current;
      const eventType = event.event || event.type;
      if (allowed && allowed.length > 0 && !allowed.includes(eventType)) {
        return;
      }
      onEventRef.current(event);
    };

    const handleStatus: StatusListener = (isConnected) => {
      setConnected(isConnected);
    };

    const handleResync = () => {
      if (onResyncRef.current) {
        onResyncRef.current();
      } else {
        onEventRef.current({ type: 'order.updated', event: 'order.updated' });
      }
    };

    if (disconnectGraceTimer) {
      clearTimeout(disconnectGraceTimer);
      disconnectGraceTimer = null;
    }
    eventListeners.add(handleEvent);
    statusListeners.add(handleStatus);
    resyncListeners.add(handleResync);
    setConnected(sharedConnected);
    void ensureSharedConnection(branchId);

    const handleVisibility = () => {
      if (!document.hidden) {
        void ensureSharedConnection(branchId);
      }
    };
    const handleBranchChange = () => {
      void ensureSharedConnection(branchId);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('selected_branch_changed', handleBranchChange);
    window.addEventListener('storage', handleBranchChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('selected_branch_changed', handleBranchChange);
      window.removeEventListener('storage', handleBranchChange);
      eventListeners.delete(handleEvent);
      statusListeners.delete(handleStatus);
      resyncListeners.delete(handleResync);
      if (eventListeners.size === 0) {
        disconnectGraceTimer = setTimeout(() => {
          disconnectGraceTimer = null;
          if (eventListeners.size === 0) {
            disconnectSharedSocket();
          }
        }, 150);
      }
    };
  }, [enabled, branchId]);

  return { connected };
}
