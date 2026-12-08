import crypto from 'node:crypto';
import { Router } from 'express';
import { db, DEFAULT_PRIVACY, parseJson, rowToPublicUser } from '../db';
import { type AuthenticatedRequest, requireAuth } from '../security';
import { getOnlineUserIds, sendToUsers } from '../ws';
import type { PrivacySettings } from '../../src/shared/types';
import { sanitizeSafeUrl } from '../../src/utils/validators';

export const conversationsRouter = Router();

export function hydrateConversation(convRow: Record<string, unknown>, viewerId: string) {
  const convId = String(convRow.id);
  const onlineIds = getOnlineUserIds();
  const memberRows = db.prepare(`
    SELECT cm.role, cm.can_pin, cm.can_invite, cm.can_remove, cm.last_read_message_id, cm.joined_at, u.*
    FROM conversation_members cm
    JOIN users u ON u.id = cm.user_id
    WHERE cm.conversation_id = ?
  `).all(convId) as Array<Record<string, unknown>>;

  const members = memberRows.map((m) => ({
    user: rowToPublicUser(m, viewerId, onlineIds),
    role: String(m.role) as 'owner' | 'admin' | 'moderator' | 'member',
    canPin: Boolean(m.can_pin),
    canInvite: Boolean(m.can_invite),
    canRemove: Boolean(m.can_remove),
    lastReadMessageId: m.last_read_message_id ? String(m.last_read_message_id) : null,
    joinedAt: String(m.joined_at),
  }));

  const lastMsgRow = db.prepare(`
    SELECT m.*, u.display_name, u.username, u.avatar_url
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.scope_type = 'conversation' AND m.scope_id = ? AND m.deleted_at IS NULL AND m.status != 'scheduled'
    ORDER BY m.created_at DESC LIMIT 1
  `).get(convId) as Record<string, unknown> | undefined;

  const myMember = members.find((m) => m.user.id === viewerId);
  let unreadCount = 0;
  if (myMember) {
    if (myMember.lastReadMessageId) {
      const readRow = db.prepare('SELECT created_at FROM messages WHERE id = ?').get(myMember.lastReadMessageId) as { created_at: string } | undefined;
      if (readRow) {
        const cnt = db.prepare(`
          SELECT COUNT(*) as c FROM messages
          WHERE scope_type = 'conversation' AND scope_id = ? AND created_at > ? AND sender_id != ? AND deleted_at IS NULL AND status != 'scheduled'
        `).get(convId, readRow.created_at, viewerId) as { c: number };
        unreadCount = cnt.c;
      }
    } else {
      const cnt = db.prepare(`
        SELECT COUNT(*) as c FROM messages
        WHERE scope_type = 'conversation' AND scope_id = ? AND sender_id != ? AND deleted_at IS NULL AND status != 'scheduled'
      `).get(convId, viewerId) as { c: number };
      unreadCount = cnt.c;
    }
  }

  return {
    id: convId,
    type: String(convRow.type) as 'dm' | 'group',
    name: String(convRow.name || ''),
    description: String(convRow.description || ''),
    iconUrl: String(convRow.icon_url || ''),
    bannerUrl: String(convRow.banner_url || ''),
    ownerId: convRow.owner_id ? String(convRow.owner_id) : null,
    isE2ee: Boolean(convRow.is_e2ee),
    ephemeralSeconds: convRow.ephemeral_seconds !== null ? Number(convRow.ephemeral_seconds) : null,
    members,
    lastMessage: lastMsgRow
      ? {
          id: String(lastMsgRow.id),
          scopeType: 'conversation' as const,
          scopeId: convId,
          senderId: String(lastMsgRow.sender_id),
          content: String(lastMsgRow.content),
          messageType: String(lastMsgRow.message_type),
          metadata: parseJson(lastMsgRow.metadata_json as string, {}),
          createdAt: String(lastMsgRow.created_at),
        }
      : null,
    unreadCount,
    createdAt: String(convRow.created_at),
  };
}

conversationsRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db.prepare(`
    SELECT c.* FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE cm.user_id = ?
    ORDER BY c.created_at DESC
  `).all(req.userId!) as Array<Record<string, unknown>>;

  res.json({
    conversations: rows.map((r) => hydrateConversation(r, req.userId!)),
  });
});

conversationsRouter.post('/dm', requireAuth, (req: AuthenticatedRequest, res) => {
  const { targetUserId, isE2ee = false } = req.body as { targetUserId?: string; isE2ee?: boolean };
  if (!targetUserId || targetUserId === req.userId!) {
    res.status(400).json({ error: 'Usuario destino inválido.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as Record<string, unknown> | undefined;
  if (!target) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }

  const [ua, ub] = [req.userId!, targetUserId].sort();
  const friendship = db.prepare('SELECT status FROM friendships WHERE user_a = ? AND user_b = ?').get(ua, ub) as
    | { status: string }
    | undefined;
  if (friendship?.status === 'blocked') {
    res.status(403).json({ error: 'No puedes enviar mensajes porque existe un bloqueo.' });
    return;
  }

  const targetPrivacy = parseJson<PrivacySettings>(target.privacy_json as string, DEFAULT_PRIVACY);
  if (targetPrivacy.whoCanMessage === 'nobody') {
    res.status(403).json({ error: 'Este usuario restringió los mensajes privados.' });
    return;
  }
  if (targetPrivacy.whoCanMessage === 'friends' && friendship?.status !== 'accepted') {
    res.status(403).json({ error: 'Este usuario solo recibe mensajes de sus amigos.' });
    return;
  }

  // Check if DM already exists between these two users
  const existing = db.prepare(`
    SELECT c.* FROM conversations c
    JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
    JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
    WHERE c.type = 'dm'
    LIMIT 1
  `).get(req.userId!, targetUserId) as Record<string, unknown> | undefined;

  if (existing) {
    res.json({ conversation: hydrateConversation(existing, req.userId!) });
    return;
  }

  const convId = `conv_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO conversations (id, type, name, description, icon_url, banner_url, owner_id, is_e2ee, created_at)
    VALUES (?, 'dm', '', '', '', '', NULL, ?, ?)
  `).run(convId, isE2ee ? 1 : 0, now);

  db.prepare('INSERT INTO conversation_members (id, conversation_id, user_id, role, can_pin, joined_at) VALUES (?, ?, ?, ?, 1, ?)').run(
    `cm_${crypto.randomUUID()}`,
    convId,
    req.userId!,
    'member',
    now
  );
  db.prepare('INSERT INTO conversation_members (id, conversation_id, user_id, role, can_pin, joined_at) VALUES (?, ?, ?, ?, 1, ?)').run(
    `cm_${crypto.randomUUID()}`,
    convId,
    targetUserId,
    'member',
    now
  );

  const created = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  sendToUsers([req.userId!, targetUserId], 'conversation:updated', { conversationId: convId });
  res.status(201).json({ conversation: hydrateConversation(created, req.userId!) });
});

conversationsRouter.post('/group', requireAuth, (req: AuthenticatedRequest, res) => {
  const { name, description = '', iconUrl = '', bannerUrl = '', memberIds = [], isE2ee = false } = req.body as {
    name?: string;
    description?: string;
    iconUrl?: string;
    bannerUrl?: string;
    memberIds?: string[];
    isE2ee?: boolean;
  };
  if (!name?.trim()) {
    res.status(400).json({ error: 'El nombre del grupo es obligatorio.' });
    return;
  }
  const convId = `conv_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO conversations (id, type, name, description, icon_url, banner_url, owner_id, is_e2ee, created_at)
    VALUES (?, 'group', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    convId,
    name.trim().slice(0, 64),
    String(description || '').slice(0, 300),
    sanitizeSafeUrl(String(iconUrl || '')),
    sanitizeSafeUrl(String(bannerUrl || '')) || '/src/assets/images/banner_workspace_default_1796740172097.jpg',
    req.userId!,
    isE2ee ? 1 : 0,
    now
  );

  const allIds = Array.from(new Set([req.userId!, ...(Array.isArray(memberIds) ? memberIds : [])]));
  for (const uid of allIds) {
    const isOwner = uid === req.userId!;
    db.prepare(`
      INSERT INTO conversation_members (id, conversation_id, user_id, role, can_pin, can_invite, can_remove, joined_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(`cm_${crypto.randomUUID()}`, convId, uid, isOwner ? 'owner' : 'member', isOwner ? 1 : 0, isOwner ? 1 : 0, isOwner ? 1 : 0, now);
  }

  const created = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  sendToUsers(allIds, 'conversation:updated', { conversationId: convId });
  res.status(201).json({ conversation: hydrateConversation(created, req.userId!) });
});

conversationsRouter.patch('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = String(req.params.id);
  const member = db.prepare('SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, req.userId!) as
    | { role: string }
    | undefined;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown> | undefined;
  if (!member || !conv) {
    res.status(404).json({ error: 'Conversación no encontrada.' });
    return;
  }
  if (conv.type === 'group' && !['owner', 'admin'].includes(member.role)) {
    res.status(403).json({ error: 'Solo administradores pueden editar la configuración del grupo.' });
    return;
  }

  const body = req.body as Record<string, unknown>;
  db.prepare(`
    UPDATE conversations SET
      name = ?,
      description = ?,
      icon_url = ?,
      banner_url = ?,
      is_e2ee = ?,
      ephemeral_seconds = ?
    WHERE id = ?
  `).run(
    typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 64) : String(conv.name),
    typeof body.description === 'string' ? body.description.slice(0, 300) : String(conv.description),
    typeof body.iconUrl === 'string' ? sanitizeSafeUrl(body.iconUrl) : String(conv.icon_url),
    typeof body.bannerUrl === 'string' ? sanitizeSafeUrl(body.bannerUrl) : String(conv.banner_url),
    body.isE2ee !== undefined ? (body.isE2ee ? 1 : 0) : Number(conv.is_e2ee),
    body.ephemeralSeconds !== undefined ? (body.ephemeralSeconds ? Number(body.ephemeralSeconds) : null) : (conv.ephemeral_seconds as number | null),
    convId
  );

  const updated = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  const hydrated = hydrateConversation(updated, req.userId!);
  sendToUsers(hydrated.members.map((m) => m.user.id), 'conversation:updated', { conversationId: convId });
  res.json({ conversation: hydrated });
});

conversationsRouter.post('/:id/members', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = String(req.params.id);
  const me = db.prepare('SELECT role, can_invite FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, req.userId!) as
    | { role: string; can_invite: number }
    | undefined;
  if (!me || (!['owner', 'admin', 'moderator'].includes(me.role) && !me.can_invite)) {
    res.status(403).json({ error: 'No tienes permiso para agregar participantes.' });
    return;
  }
  const { userId } = req.body as { userId?: string };
  if (!userId) {
    res.status(400).json({ error: 'Usuario requerido.' });
    return;
  }
  db.prepare(`
    INSERT OR IGNORE INTO conversation_members (id, conversation_id, user_id, role, joined_at)
    VALUES (?, ?, ?, 'member', ?)
  `).run(`cm_${crypto.randomUUID()}`, convId, userId, new Date().toISOString());

  const updated = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  const hydrated = hydrateConversation(updated, req.userId!);
  sendToUsers(hydrated.members.map((m) => m.user.id), 'conversation:updated', { conversationId: convId });
  res.json({ conversation: hydrated });
});

conversationsRouter.patch('/:id/members/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const me = db.prepare('SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, req.userId!) as
    | { role: string }
    | undefined;
  if (!me || !['owner', 'admin'].includes(me.role)) {
    res.status(403).json({ error: 'Solo administradores pueden gestionar roles del grupo.' });
    return;
  }
  const { role, canPin, canInvite, canRemove } = req.body as { role?: string; canPin?: boolean; canInvite?: boolean; canRemove?: boolean };
  db.prepare(`
    UPDATE conversation_members SET
      role = COALESCE(?, role),
      can_pin = COALESCE(?, can_pin),
      can_invite = COALESCE(?, can_invite),
      can_remove = COALESCE(?, can_remove)
    WHERE conversation_id = ? AND user_id = ?
  `).run(
    role && ['admin', 'moderator', 'member'].includes(role) ? role : null,
    canPin !== undefined ? (canPin ? 1 : 0) : null,
    canInvite !== undefined ? (canInvite ? 1 : 0) : null,
    canRemove !== undefined ? (canRemove ? 1 : 0) : null,
    convId,
    targetUserId
  );

  const updated = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  res.json({ conversation: hydrateConversation(updated, req.userId!) });
});

conversationsRouter.delete('/:id/members/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
  const convId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const me = db.prepare('SELECT role, can_remove FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, req.userId!) as
    | { role: string; can_remove: number }
    | undefined;
  if (!me || (targetUserId !== req.userId! && !['owner', 'admin', 'moderator'].includes(me.role) && !me.can_remove)) {
    res.status(403).json({ error: 'Sin permisos para expulsar participantes.' });
    return;
  }
  db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(convId, targetUserId);
  const updated = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  res.json({ conversation: hydrateConversation(updated, req.userId!) });
});
