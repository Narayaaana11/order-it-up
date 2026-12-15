'use client';

import { useEffect, useRef, useState } from 'react';
import { cloudApi, getCloudWsUrl, isCloudApiActive } from '@/lib/api';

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
let activeBranchId: string | null = null;
let branchResolvePromise: Promise<string | null> | null = null;
let lastEventSeq = 0;
let hasConnectedOnce = false;
const seenEventIds = new Set<string>();
const eventListeners = new Set<EventListener>();
const statusListeners = new Set<StatusListener>();

function trackAndDedupeEvent(event: CloudRealtimeEvent): boolean {
  if (typeof event.seq === 'number' && event.seq > lastEventSeq) {
    lastEventSeq = event.seq;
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

async function reconcileMissedEvents(branchId: string) {
  if (!branchId || lastEventSeq <= 0 || eventListeners.size === 0) return;
  try {
    const res = await cloudApi.get('/api/realtime/events', {
      params: { branch_id: branchId, since: lastEventSeq },
    });
    const events = (res.data?.events || []) as Array<{ seq?: number; data?: CloudRealtimeEvent | null }>;
    for (const row of events) {
      const evt = row?.data;
      if (!evt) continue;
      const eventType = evt.event || evt.type;
      if (!eventType || eventType === 'ping' || eventType === 'pong' || eventType === 'connected') continue;
      const normalized: CloudRealtimeEvent = {
        ...evt,
        type: eventType,
        seq: typeof row.seq === 'number' ? row.seq : evt.seq,
      };
      if (trackAndDedupeEvent(normalized)) {
        notifyEvent(normalized);
      }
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
  try {
    const rawUser = localStorage.getItem('user');
    if (rawUser) {
      const parsedUser = JSON.parse(rawUser) as { assigned_branch_id?: string | null; branch_id?: string | null };
      if (parsedUser?.assigned_branch_id) return String(parsedUser.assigned_branch_id);
      if (parsedUser?.branch_id) return String(parsedUser.branch_id);
    }
    const rawTenant = localStorage.getItem('tenant');
    if (rawTenant) {
      const parsedTenant = JSON.parse(rawTenant) as { branch_id?: string | null };
      if (parsedTenant?.branch_id) return String(parsedTenant.branch_id);
    }
    const cachedBranch = sessionStorage.getItem('oiu_active_branch_id');
    if (cachedBranch) return cachedBranch;
  } catch {
    // Ignore storage parse failures
  }
  return null;
}

async function resolveBranchId(): Promise<string | null> {
  if (activeBranchId) return activeBranchId;
  const stored = readStoredBranchId();
  if (stored) {
    activeBranchId = stored;
    return stored;
  }
  if (!branchResolvePromise) {
    branchResolvePromise = cloudApi
      .get('/api/branches')
      .then((res) => {
        const branches = (res.data?.branches || []) as Array<{ id?: string }>;
        const firstId = branches[0]?.id ? String(branches[0].id) : null;
        if (firstId) {
          activeBranchId = firstId;
          try {
            sessionStorage.setItem('oiu_active_branch_id', firstId);
          } catch {
            // Ignore sessionStorage failures
          }
        }
        return firstId;
      })
      .catch(() => null)
      .finally(() => {
        branchResolvePromise = null;
      });
  }
  return branchResolvePromise;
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

function disconnectSharedSocket() {
  clearTimers();
  if (sharedWs) {
    sharedWs.onopen = null;
    sharedWs.onmessage = null;
    sharedWs.onclose = null;
    sharedWs.onerror = null;
    try {
      sharedWs.close();
    } catch {
      // Ignore close errors
    }
    sharedWs = null;
  }
  if (sharedConnected) {
    notifyStatus(false);
  }
}

async function ensureSharedConnection() {
  if (typeof window === 'undefined' || !isCloudApiActive()) return;
  if (eventListeners.size === 0) return;
  if (sharedWs && (sharedWs.readyState === WebSocket.OPEN || sharedWs.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const token = localStorage.getItem('cloud_token') || localStorage.getItem('token');
  if (!token) return;

  const branchId = await resolveBranchId();
  if (!branchId || eventListeners.size === 0) return;

  try {
    const wsUrl = getCloudWsUrl('pos', { token, branchId });
    const ws = new WebSocket(wsUrl);
    sharedWs = ws;

    ws.onopen = () => {
      if (ws !== sharedWs) {
        ws.close();
        return;
      }
      const isReconnect = hasConnectedOnce;
      hasConnectedOnce = true;
      reconnectAttempt = 0;
      notifyStatus(true);
      clearTimers();
      if (isReconnect) {
        void reconcileMissedEvents(branchId);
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
          if (typeof parsed.latestSeq === 'number' && lastEventSeq === 0) {
            lastEventSeq = parsed.latestSeq;
          }
          return;
        }
        const normalized: CloudRealtimeEvent = { ...parsed, type: eventType };
        if (trackAndDedupeEvent(normalized)) {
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
  types?: CloudRealtimeEventType[];
  onEvent: (event: CloudRealtimeEvent) => void;
}

/**
 * Subscribes to the shared Cloud RealtimeHub WebSocket when Cloud API is active.
 * Multiple mounted components share a single multiplexed WebSocket connection.
 */
export function useCloudRealtime({
  enabled = true,
  types,
  onEvent,
}: UseCloudRealtimeOptions): { connected: boolean } {
  const [connected, setConnected] = useState<boolean>(false);
  const onEventRef = useRef(onEvent);
  const typesRef = useRef(types);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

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

    eventListeners.add(handleEvent);
    statusListeners.add(handleStatus);
    setConnected(sharedConnected);
    void ensureSharedConnection();

    const handleVisibility = () => {
      if (!document.hidden) {
        void ensureSharedConnection();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      eventListeners.delete(handleEvent);
      statusListeners.delete(handleStatus);
      if (eventListeners.size === 0) {
        disconnectSharedSocket();
      }
    };
  }, [enabled]);

  return { connected };
}
