import { getAuthToken } from './api';

type EventHandler = (payload: unknown) => void;

class NexoWebSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Set<EventHandler>>();
  private reconnectTimer: number | null = null;
  private shouldReconnect = false;
  private backoffMs = 1000;

  connect(): void {
    this.shouldReconnect = true;
    this.openSocket();
  }

  disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private openSocket(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getAuthToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const url = `${protocol}//${window.location.host}/ws${qs}`;

    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      this.backoffMs = 1000;
      this.emitLocal('ws:connected', {});
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as { event?: string; payload?: unknown };
        if (parsed.event) {
          this.emitLocal(parsed.event, parsed.payload);
        }
      } catch {
        // Ignore invalid frame
      }
    };

    socket.onclose = (ev) => {
      this.ws = null;
      this.emitLocal('ws:disconnected', { code: ev.code });
      if (ev.code === 4001) {
        this.shouldReconnect = false;
        return;
      }
      if (this.shouldReconnect) {
        const delay = Math.min(10_000, this.backoffMs);
        this.backoffMs = Math.min(10_000, this.backoffMs * 1.5);
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
      }
    };
  }

  send(event: string, payload: Record<string, unknown> = {}): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, payload }));
    }
  }

  on(event: string, handler: EventHandler): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
    return () => {
      this.listeners.get(event)?.delete(handler);
    };
  }

  private emitLocal(event: string, payload: unknown): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      fn(payload);
    }
  }
}

export const wsClient = new NexoWebSocketClient();
