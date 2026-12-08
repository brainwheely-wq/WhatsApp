import type http from 'node:http';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { db, rowToPublicUser } from './db';
import { authenticateToken, extractCookieToken } from './security';

interface ClientSocket {
  ws: WebSocket;
  userId: string;
  sessionId: string;
}

const clientsByUser = new Map<string, Set<ClientSocket>>();
const socketsBySession = new Map<string, ClientSocket>();

export function getOnlineUserIds(): Set<string> {
  return new Set(clientsByUser.keys());
}

export function sendToUser(userId: string, event: string, payload: unknown): void {
  const set = clientsByUser.get(userId);
  if (!set) return;
  const serialized = JSON.stringify({ event, payload });
  for (const client of set) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

export function sendToUsers(userIds: Iterable<string>, event: string, payload: unknown): void {
  const unique = new Set(userIds);
  for (const uid of unique) {
    sendToUser(uid, event, payload);
  }
}

export function revokeSessionSocket(sessionId: string): void {
  const client = socketsBySession.get(sessionId);
  if (!client) return;
  if (client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify({ event: 'session:revoked', payload: { sessionId } }));
    client.ws.close(4001, 'Sesión cerrada remotamente');
  }
}

export function getScopeMemberUserIds(scopeType: string, scopeId: string): string[] {
  if (scopeType === 'conversation') {
    const rows = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(scopeId) as Array<{ user_id: string }>;
    return rows.map((r) => r.user_id);
  }
  if (scopeType === 'channel') {
    const ch = db.prepare('SELECT server_id FROM channels WHERE id = ?').get(scopeId) as { server_id: string } | undefined;
    if (!ch) return [];
    const rows = db.prepare('SELECT user_id FROM server_members WHERE server_id = ?').all(ch.server_id) as Array<{ user_id: string }>;
    return rows.map((r) => r.user_id);
  }
  return [];
}

export function createAndPushNotification(
  userId: string,
  type: string,
  title: string,
  body: string,
  linkScopeType: string | null = null,
  linkScopeId: string | null = null
): void {
  const id = `notif_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO notifications (id, user_id, type, title, body, link_scope_type, link_scope_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, userId, type, title, body, linkScopeType, linkScopeId, now);

  sendToUser(userId, 'notification:new', {
    id,
    type,
    title,
    body,
    linkScopeType,
    linkScopeId,
    isRead: false,
    createdAt: now,
  });
}

function broadcastPresence(userId: string): void {
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!userRow) return;
  const onlineIds = getOnlineUserIds();

  // Notify friends and co-members in servers/conversations
  const targetIds = new Set<string>();
  const friends = db.prepare("SELECT user_a, user_b FROM friendships WHERE (user_a = ? OR user_b = ?) AND status = 'accepted'").all(userId, userId) as Array<{ user_a: string; user_b: string }>;
  for (const f of friends) {
    targetIds.add(f.user_a === userId ? f.user_b : f.user_a);
  }
  const convPeers = db.prepare(`
    SELECT DISTINCT cm2.user_id
    FROM conversation_members cm1
    JOIN conversation_members cm2 ON cm1.conversation_id = cm2.conversation_id
    WHERE cm1.user_id = ?
  `).all(userId) as Array<{ user_id: string }>;
  for (const p of convPeers) targetIds.add(p.user_id);

  const serverPeers = db.prepare(`
    SELECT DISTINCT sm2.user_id
    FROM server_members sm1
    JOIN server_members sm2 ON sm1.server_id = sm2.server_id
    WHERE sm1.user_id = ?
  `).all(userId) as Array<{ user_id: string }>;
  for (const p of serverPeers) targetIds.add(p.user_id);

  targetIds.add(userId);
  for (const viewerId of targetIds) {
    const projected = rowToPublicUser(userRow, viewerId, onlineIds);
    sendToUser(viewerId, 'presence:update', {
      userId,
      presence: projected.presence,
      customStatusText: projected.customStatusText,
      customStatusEmoji: projected.customStatusEmoji,
      activity: projected.activity,
    });
  }
}

export function attachWebSocketServer(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token') || extractCookieToken(req.headers.cookie);
    if (!token) {
      ws.close(4001, 'Autenticación requerida');
      return;
    }
    const auth = authenticateToken(token);
    if (!auth) {
      ws.close(4001, 'Token inválido');
      return;
    }

    const client: ClientSocket = { ws, userId: auth.userId, sessionId: auth.sessionId };
    if (!clientsByUser.has(auth.userId)) {
      clientsByUser.set(auth.userId, new Set());
    }
    clientsByUser.get(auth.userId)!.add(client);
    socketsBySession.set(auth.sessionId, client);

    broadcastPresence(auth.userId);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; payload?: Record<string, unknown> };
        if (!msg.event) return;
        const payload = msg.payload || {};

        if (msg.event === 'typing:start' || msg.event === 'typing:stop') {
          const scopeType = String(payload.scopeType || '');
          const scopeId = String(payload.scopeId || '');
          const members = getScopeMemberUserIds(scopeType, scopeId).filter((id) => id !== auth.userId);
          sendToUsers(members, msg.event, {
            scopeType,
            scopeId,
            userId: auth.userId,
          });
        } else if (msg.event === 'call:signal') {
          const targetUserId = String(payload.targetUserId || '');
          if (targetUserId) {
            sendToUser(targetUserId, 'call:signal', {
              ...payload,
              fromUserId: auth.userId,
            });
          }
        } else if (msg.event === 'ping') {
          ws.send(JSON.stringify({ event: 'pong', payload: { ts: Date.now() } }));
        }
      } catch {
        // Ignore malformed JSON frames
      }
    });

    ws.on('close', () => {
      socketsBySession.delete(auth.sessionId);
      const set = clientsByUser.get(auth.userId);
      if (set) {
        set.delete(client);
        if (set.size === 0) {
          clientsByUser.delete(auth.userId);
        }
      }
      broadcastPresence(auth.userId);
    });
  });
}
