import { DEFAULT_CLOUD_WS_URL } from "./api";

export type RealtimeListener = (event: { type: string; payload?: unknown }) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<RealtimeListener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private activeToken: string | null = null;
  private activeBranchId: string | null = null;
  private wsBaseUrl = DEFAULT_CLOUD_WS_URL;
  private consecutiveFailures = 0;
  private manuallyClosed = false;

  connect(params: { wsBaseUrl?: string; token: string | null; branchId?: string | null }) {
    this.wsBaseUrl = (params.wsBaseUrl || DEFAULT_CLOUD_WS_URL).replace(/\/+$/, "");
    this.activeToken = params.token;
    this.activeBranchId = params.branchId || null;
    this.manuallyClosed = false;

    if (!this.activeToken || !this.activeBranchId) return;
    this.clearSocketOnly();

    try {
      const qs = new URLSearchParams();
      if (this.activeBranchId) qs.set("branch_id", this.activeBranchId);
      qs.set("token", this.activeToken);
      const url = `${this.wsBaseUrl}/api/realtime/ws?${qs.toString()}`;
      let opened = false;
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        opened = true;
        this.consecutiveFailures = 0;
      };

      this.ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data));
          for (const listener of this.listeners) {
            listener(parsed);
          }
        } catch {
          // Ignore malformed heartbeat frames
        }
      };

      this.ws.onclose = () => {
        this.ws = null;
        if (this.manuallyClosed || !this.activeToken) return;
        if (!opened) {
          this.consecutiveFailures += 1;
        }
        if (this.consecutiveFailures >= 3) {
          // Stop retrying if the WebSocket endpoint repeatedly fails to open
          return;
        }
        const delayMs = 5000 * Math.pow(2, this.consecutiveFailures);
        this.reconnectTimer = setTimeout(() => {
          this.connect({
            wsBaseUrl: this.wsBaseUrl,
            token: this.activeToken,
            branchId: this.activeBranchId,
          });
        }, delayMs);
      };
    } catch {
      // Fail gracefully when offline
    }
  }

  private clearSocketOnly() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  disconnect() {
    this.manuallyClosed = true;
    this.consecutiveFailures = 0;
    this.clearSocketOnly();
  }

  subscribe(listener: RealtimeListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const realtimeClient = new RealtimeClient();
