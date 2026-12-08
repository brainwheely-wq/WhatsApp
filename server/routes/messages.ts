import crypto from 'node:crypto';
import { Router } from 'express';
import { awardBadgeByCode, db, parseJson, rowToPublicUser } from '../db';
import { type AuthenticatedRequest, recordAuditLog, requireAuth } from '../security';
import { createAndPushNotification, getOnlineUserIds, getScopeMemberUserIds, sendToUsers } from '../ws';
import { getMemberPermissions } from './servers';
import { evaluateAntiSpam } from '../../src/utils/validators';
import type { MessageMetadata, MessageType } from '../../src/shared/types';

export const messagesRouter = Router();

const spamWindowByUser = new Map<string, Array<{ ts: number; content: string }>>();

function canAccessScope(scopeType: string, scopeId: string, userId: string): boolean {
  if (scopeType === 'conversation') {
    return Boolean(db.prepare('SELECT id FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(scopeId, userId));
  }
  if (scopeType === 'channel') {
    const ch = db.prepare('SELECT server_id FROM channels WHERE id = ?').get(scopeId) as { server_id: string } | undefined;
    if (!ch) return false;
    return getMemberPermissions(ch.server_id, userId).isMember;
  }
  return false;
}

export function hydrateMessage(row: Record<string, unknown>, viewerId: string) {
  const msgId = String(row.id);
  const onlineIds = getOnlineUserIds();
  const senderRow = db.prepare('SELECT * FROM users WHERE id = ?').get(String(row.sender_id)) as Record<string, unknown> | undefined;

  const reactionRows = db.prepare('SELECT emoji, user_id FROM message_reactions WHERE message_id = ?').all(msgId) as Array<{
    emoji: string;
    user_id: string;
  }>;
  const reactionsMap = new Map<string, string[]>();
  for (const r of reactionRows) {
    if (!reactionsMap.has(r.emoji)) reactionsMap.set(r.emoji, []);
    reactionsMap.get(r.emoji)!.push(r.user_id);
  }

  let replyPreview = null;
  if (row.reply_to_id) {
    const parent = db.prepare(`
      SELECT m.id, m.content, m.message_type, u.display_name
      FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.id = ?
    `).get(String(row.reply_to_id)) as Record<string, unknown> | undefined;
    if (parent) {
      replyPreview = {
        id: String(parent.id),
        senderName: String(parent.display_name),
        content: String(parent.content),
        messageType: String(parent.message_type) as MessageType,
      };
    }
  }

  const isSaved = Boolean(db.prepare('SELECT id FROM saved_messages WHERE user_id = ? AND message_id = ?').get(viewerId, msgId));

  return {
    id: msgId,
    scopeType: String(row.scope_type) as 'channel' | 'conversation',
    scopeId: String(row.scope_id),
    senderId: String(row.sender_id),
    sender: senderRow ? rowToPublicUser(senderRow, viewerId, onlineIds) : undefined,
    content: row.deleted_at ? 'Mensaje eliminado' : String(row.content),
    messageType: String(row.message_type) as MessageType,
    metadata: row.deleted_at ? {} : parseJson<MessageMetadata>(row.metadata_json as string, {}),
    replyToId: row.reply_to_id ? String(row.reply_to_id) : null,
    replyPreview,
    isPinned: Boolean(row.is_pinned),
    isSavedByMe: isSaved,
    reactions: Array.from(reactionsMap.entries()).map(([emoji, userIds]) => ({ emoji, userIds })),
    editedAt: row.edited_at ? String(row.edited_at) : null,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
    status: String(row.status) as 'sent' | 'delivered' | 'read' | 'scheduled',
    createdAt: String(row.created_at),
  };
}

messagesRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const scopeType = String(req.query.scopeType || '');
  const scopeId = String(req.query.scopeId || '');
  const q = String(req.query.q || '').trim().toLowerCase();

  if (!canAccessScope(scopeType, scopeId, req.userId!)) {
    res.status(403).json({ error: 'No tienes acceso a esta conversación o canal.' });
    return;
  }

  let rows: Array<Record<string, unknown>>;
  if (q) {
    rows = db.prepare(`
      SELECT * FROM messages
      WHERE scope_type = ? AND scope_id = ? AND deleted_at IS NULL
        AND (status != 'scheduled' OR sender_id = ?)
        AND LOWER(content) LIKE ?
      ORDER BY created_at ASC LIMIT 200
    `).all(scopeType, scopeId, req.userId!, `%${q}%`) as Array<Record<string, unknown>>;
  } else {
    rows = db.prepare(`
      SELECT * FROM messages
      WHERE scope_type = ? AND scope_id = ?
        AND (status != 'scheduled' OR sender_id = ?)
      ORDER BY created_at ASC LIMIT 200
    `).all(scopeType, scopeId, req.userId!) as Array<Record<string, unknown>>;
  }

  res.json({ messages: rows.map((r) => hydrateMessage(r, req.userId!)) });
});

messagesRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const {
    scopeType,
    scopeId,
    content = '',
    messageType = 'text',
    metadata = {},
    replyToId = null,
    scheduledFor = null,
    ephemeralSeconds = null,
  } = req.body as {
    scopeType?: 'channel' | 'conversation';
    scopeId?: string;
    content?: string;
    messageType?: MessageType;
    metadata?: MessageMetadata;
    replyToId?: string | null;
    scheduledFor?: string | null;
    ephemeralSeconds?: number | null;
  };

  if (!scopeType || !scopeId || !canAccessScope(scopeType, scopeId, req.userId!)) {
    res.status(403).json({ error: 'Sin acceso para enviar mensajes aquí.' });
    return;
  }

  if (scopeType === 'channel') {
    const ch = db.prepare('SELECT server_id FROM channels WHERE id = ?').get(scopeId) as { server_id: string };
    const perm = getMemberPermissions(ch.server_id, req.userId!);
    if (!perm.permissions.sendMessages) {
      res.status(403).json({ error: 'Tu rol no tiene permiso para escribir en este canal.' });
      return;
    }
    if (perm.mutedUntil && Date.parse(perm.mutedUntil) > Date.now()) {
      res.status(403).json({ error: 'Estás silenciado temporalmente en esta comunidad.' });
      return;
    }
    const srv = db.prepare('SELECT anti_spam_enabled, max_messages_per_10s FROM servers WHERE id = ?').get(ch.server_id) as {
      anti_spam_enabled: number;
      max_messages_per_10s: number;
    };
    if (srv.anti_spam_enabled) {
      const history = spamWindowByUser.get(req.userId!) || [];
      const check = evaluateAntiSpam(
        history.map((h) => h.ts),
        history.map((h) => h.content),
        String(content),
        Date.now(),
        srv.max_messages_per_10s
      );
      if (!check.allowed) {
        res.status(429).json({ error: check.reason });
        return;
      }
    }
  }

  const nowMs = Date.now();
  const prevHistory = spamWindowByUser.get(req.userId!) || [];
  spamWindowByUser.set(req.userId!, [...prevHistory.filter((h) => h.ts > nowMs - 20_000), { ts: nowMs, content: String(content) }]);

  // Check conversation ephemeral default
  let ttl = ephemeralSeconds ? Number(ephemeralSeconds) : null;
  if (!ttl && scopeType === 'conversation') {
    const conv = db.prepare('SELECT ephemeral_seconds FROM conversations WHERE id = ?').get(scopeId) as { ephemeral_seconds: number | null };
    ttl = conv?.ephemeral_seconds || null;
  }
  const expiresAt = ttl && ttl > 0 ? new Date(nowMs + ttl * 1000).toISOString() : null;

  const isScheduled = scheduledFor && Date.parse(scheduledFor) > nowMs;
  const status = isScheduled ? 'scheduled' : 'delivered';
  const msgId = `msg_${crypto.randomUUID()}`;
  const nowIso = new Date(nowMs).toISOString();

  db.prepare(`
    INSERT INTO messages (
      id, scope_type, scope_id, sender_id, content, message_type, metadata_json,
      reply_to_id, is_pinned, expires_at, scheduled_for, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).run(
    msgId,
    scopeType,
    scopeId,
    req.userId!,
    String(content).slice(0, 4000),
    messageType,
    JSON.stringify(metadata || {}),
    replyToId,
    expiresAt,
    isScheduled ? scheduledFor : null,
    status,
    nowIso
  );

  if (metadata?.fileId) {
    db.prepare('UPDATE media_files SET message_id = ? WHERE id = ? AND uploader_id = ?').run(msgId, metadata.fileId, req.userId!);
  }

  awardBadgeByCode(req.userId!, 'first_message');
  if (messageType === 'event') {
    awardBadgeByCode(req.userId!, 'event_participant');
  }

  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown>;
  const hydrated = hydrateMessage(row, req.userId!);

  if (!isScheduled) {
    const memberIds = getScopeMemberUserIds(scopeType, scopeId);
    sendToUsers(memberIds, 'message:new', hydrated);

    // Mentions notification (@username)
    const mentionMatches = String(content).match(/@([a-z0-9_.-]+)/gi) || [];
    for (const m of mentionMatches) {
      const uname = m.slice(1).toLowerCase();
      const targetUser = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(uname) as { id: string } | undefined;
      if (targetUser && targetUser.id !== req.userId! && memberIds.includes(targetUser.id)) {
        createAndPushNotification(
          targetUser.id,
          'mention',
          `${hydrated.sender?.displayName || 'Usuario'} te mencionó`,
          String(content).slice(0, 120),
          scopeType,
          scopeId
        );
      }
    }

    // Real Auto-Reply rules for DMs
    if (scopeType === 'conversation' && messageType === 'text') {
      const peers = memberIds.filter((id) => id !== req.userId!);
      for (const peerId of peers) {
        const rules = db.prepare('SELECT * FROM auto_replies WHERE user_id = ? AND enabled = 1').all(peerId) as Array<Record<string, unknown>>;
        const lowerContent = String(content).toLowerCase();
        const match = rules.find((r) => lowerContent.includes(String(r.trigger_keyword).toLowerCase()));
        if (match) {
          const arId = `msg_${crypto.randomUUID()}`;
          const arTime = new Date().toISOString();
          db.prepare(`
            INSERT INTO messages (id, scope_type, scope_id, sender_id, content, message_type, metadata_json, status, created_at)
            VALUES (?, 'conversation', ?, ?, ?, 'text', '{"autoReply":true}', 'delivered', ?)
          `).run(arId, scopeId, peerId, String(match.response_text), arTime);
          const arRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(arId) as Record<string, unknown>;
          sendToUsers(memberIds, 'message:new', hydrateMessage(arRow, peerId));
        }
      }
    }
  }

  res.status(201).json({ message: hydrated });
});

messagesRouter.patch('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!existing || String(existing.sender_id) !== req.userId!) {
    res.status(403).json({ error: 'Solo el autor puede editar este mensaje.' });
    return;
  }
  const { content } = req.body as { content?: string };
  if (!content?.trim()) {
    res.status(400).json({ error: 'El mensaje no puede quedar vacío.' });
    return;
  }
  const editedAt = new Date().toISOString();
  db.prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?').run(content.trim().slice(0, 4000), editedAt, msgId);
  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown>;
  const hydrated = hydrateMessage(updated, req.userId!);
  sendToUsers(getScopeMemberUserIds(String(existing.scope_type), String(existing.scope_id)), 'message:updated', hydrated);
  res.json({ message: hydrated });
});

messagesRouter.delete('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Mensaje no encontrado.' });
    return;
  }
  let allowed = String(existing.sender_id) === req.userId!;
  if (!allowed && existing.scope_type === 'channel') {
    const ch = db.prepare('SELECT server_id FROM channels WHERE id = ?').get(String(existing.scope_id)) as { server_id: string } | undefined;
    if (ch && getMemberPermissions(ch.server_id, req.userId!).permissions.deleteMessages) {
      allowed = true;
      recordAuditLog(req.userId!, 'server', ch.server_id, 'message_deleted_by_mod', msgId, { authorId: existing.sender_id });
    }
  }
  if (!allowed) {
    res.status(403).json({ error: 'No tienes permiso para eliminar este mensaje.' });
    return;
  }
  db.prepare('UPDATE messages SET deleted_at = ?, content = ? WHERE id = ?').run(new Date().toISOString(), '', msgId);
  sendToUsers(getScopeMemberUserIds(String(existing.scope_type), String(existing.scope_id)), 'message:deleted', {
    id: msgId,
    scopeType: existing.scope_type,
    scopeId: existing.scope_id,
  });
  res.json({ ok: true });
});

messagesRouter.post('/:id/pin', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!existing || !canAccessScope(String(existing.scope_type), String(existing.scope_id), req.userId!)) {
    res.status(403).json({ error: 'Sin acceso.' });
    return;
  }
  const next = Boolean(existing.is_pinned) ? 0 : 1;
  db.prepare('UPDATE messages SET is_pinned = ? WHERE id = ?').run(next, msgId);
  sendToUsers(getScopeMemberUserIds(String(existing.scope_type), String(existing.scope_id)), 'message:pinned', {
    id: msgId,
    isPinned: Boolean(next),
  });
  res.json({ isPinned: Boolean(next) });
});

messagesRouter.post('/:id/react', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const { emoji } = req.body as { emoji?: string };
  if (!emoji) {
    res.status(400).json({ error: 'Emoji requerido.' });
    return;
  }
  const existing = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!existing || !canAccessScope(String(existing.scope_type), String(existing.scope_id), req.userId!)) {
    res.status(403).json({ error: 'Sin acceso.' });
    return;
  }
  const already = db.prepare('SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(msgId, req.userId!, emoji) as
    | { id: string }
    | undefined;
  if (already) {
    db.prepare('DELETE FROM message_reactions WHERE id = ?').run(already.id);
  } else {
    db.prepare('INSERT INTO message_reactions (id, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)').run(
      `rx_${crypto.randomUUID()}`,
      msgId,
      req.userId!,
      emoji.slice(0, 16),
      new Date().toISOString()
    );
  }
  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown>;
  const hydrated = hydrateMessage(updated, req.userId!);
  sendToUsers(getScopeMemberUserIds(String(existing.scope_type), String(existing.scope_id)), 'message:reaction', {
    id: msgId,
    reactions: hydrated.reactions,
  });
  res.json({ reactions: hydrated.reactions });
});

messagesRouter.post('/:id/save', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const existing = db.prepare('SELECT id FROM saved_messages WHERE user_id = ? AND message_id = ?').get(req.userId!, msgId) as
    | { id: string }
    | undefined;
  if (existing) {
    db.prepare('DELETE FROM saved_messages WHERE id = ?').run(existing.id);
    res.json({ saved: false });
    return;
  }
  db.prepare('INSERT INTO saved_messages (id, user_id, message_id, note, created_at) VALUES (?, ?, ?, ?, ?)').run(
    `sav_${crypto.randomUUID()}`,
    req.userId!,
    msgId,
    '',
    new Date().toISOString()
  );
  res.json({ saved: true });
});

messagesRouter.get('/saved/list', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db.prepare(`
    SELECT m.* FROM saved_messages sm
    JOIN messages m ON m.id = sm.message_id
    WHERE sm.user_id = ? AND m.deleted_at IS NULL
    ORDER BY sm.created_at DESC
  `).all(req.userId!) as Array<Record<string, unknown>>;
  res.json({ messages: rows.map((r) => hydrateMessage(r, req.userId!)) });
});

messagesRouter.post('/:id/poll-vote', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const { optionId } = req.body as { optionId?: string };
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!row || !canAccessScope(String(row.scope_type), String(row.scope_id), req.userId!)) {
    res.status(403).json({ error: 'Sin acceso.' });
    return;
  }
  const meta = parseJson<MessageMetadata>(row.metadata_json as string, {});
  if (!meta.poll) {
    res.status(400).json({ error: 'Este mensaje no contiene una encuesta.' });
    return;
  }
  meta.poll.options = meta.poll.options.map((opt) => {
    let voters = opt.voterIds.filter((id) => id !== req.userId!);
    if (opt.id === optionId && !opt.voterIds.includes(req.userId!)) {
      voters = [...voters, req.userId!];
    } else if (!meta.poll!.allowMultiple && opt.id !== optionId) {
      voters = opt.voterIds.filter((id) => id !== req.userId!);
    }
    return { ...opt, voterIds: voters };
  });
  db.prepare('UPDATE messages SET metadata_json = ? WHERE id = ?').run(JSON.stringify(meta), msgId);
  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown>;
  const hydrated = hydrateMessage(updated, req.userId!);
  sendToUsers(getScopeMemberUserIds(String(row.scope_type), String(row.scope_id)), 'message:updated', hydrated);
  res.json({ message: hydrated });
});

messagesRouter.post('/:id/event-rsvp', requireAuth, (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!row || !canAccessScope(String(row.scope_type), String(row.scope_id), req.userId!)) {
    res.status(403).json({ error: 'Sin acceso.' });
    return;
  }
  const meta = parseJson<MessageMetadata>(row.metadata_json as string, {});
  if (!meta.event) {
    res.status(400).json({ error: 'Este mensaje no contiene un evento.' });
    return;
  }
  const exists = meta.event.rsvpIds.includes(req.userId!);
  meta.event.rsvpIds = exists
    ? meta.event.rsvpIds.filter((id) => id !== req.userId!)
    : [...meta.event.rsvpIds, req.userId!];
  db.prepare('UPDATE messages SET metadata_json = ? WHERE id = ?').run(JSON.stringify(meta), msgId);
  if (!exists) awardBadgeByCode(req.userId!, 'event_participant');
  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown>;
  const hydrated = hydrateMessage(updated, req.userId!);
  sendToUsers(getScopeMemberUserIds(String(row.scope_type), String(row.scope_id)), 'message:updated', hydrated);
  res.json({ message: hydrated });
});

messagesRouter.post('/:id/translate', requireAuth, async (req: AuthenticatedRequest, res) => {
  const msgId = String(req.params.id);
  const { targetLang = 'Español' } = req.body as { targetLang?: string };
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, unknown> | undefined;
  if (!row || !canAccessScope(String(row.scope_type), String(row.scope_id), req.userId!)) {
    res.status(403).json({ error: 'Sin acceso.' });
    return;
  }
  const meta = parseJson<MessageMetadata>(row.metadata_json as string, {});
  if (meta.isEncrypted) {
    res.status(400).json({ error: 'Los mensajes cifrados de extremo a extremo no pueden enviarse a traducción externa.' });
    return;
  }

  let translated = '';
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey });
      const result = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Translate the following chat message naturally into ${targetLang}. Return ONLY the translated text without quotes or commentary:\n\n${String(row.content)}`,
      });
      translated = (result.text || '').trim();
    } catch {
      translated = '';
    }
  }
  if (!translated) {
    res.status(400).json({ error: 'Configura GEMINI_API_KEY en el servidor para habilitar la traducción automática en tiempo real.' });
    return;
  }

  meta.translations = { ...(meta.translations || {}), [targetLang]: translated };
  db.prepare('UPDATE messages SET metadata_json = ? WHERE id = ?').run(JSON.stringify(meta), msgId);
  res.json({ translated, targetLang });
});

messagesRouter.post('/read', requireAuth, (req: AuthenticatedRequest, res) => {
  const { scopeType, scopeId, messageId } = req.body as { scopeType?: string; scopeId?: string; messageId?: string };
  if (scopeType === 'conversation' && scopeId && messageId) {
    db.prepare('UPDATE conversation_members SET last_read_message_id = ? WHERE conversation_id = ? AND user_id = ?').run(
      messageId,
      scopeId,
      req.userId!
    );
    db.prepare("UPDATE messages SET status = 'read' WHERE id = ? AND sender_id != ?").run(messageId, req.userId!);
    sendToUsers(getScopeMemberUserIds('conversation', scopeId), 'message:read', {
      scopeId,
      userId: req.userId!,
      messageId,
    });
  }
  res.json({ ok: true });
});

messagesRouter.get('/export', requireAuth, (req: AuthenticatedRequest, res) => {
  const scopeType = String(req.query.scopeType || '');
  const scopeId = String(req.query.scopeId || '');
  const format = String(req.query.format || 'txt');
  if (!canAccessScope(scopeType, scopeId, req.userId!)) {
    res.status(403).json({ error: 'Sin acceso.' });
    return;
  }
  const rows = db.prepare(`
    SELECT m.*, u.display_name, u.username
    FROM messages m JOIN users u ON u.id = m.sender_id
    WHERE m.scope_type = ? AND m.scope_id = ? AND m.deleted_at IS NULL
    ORDER BY m.created_at ASC
  `).all(scopeType, scopeId) as Array<Record<string, unknown>>;

  if (format === 'json') {
    res.setHeader('Content-Disposition', `attachment; filename="nexo-export-${scopeId}.json"`);
    res.json({ scopeType, scopeId, exportedAt: new Date().toISOString(), messages: rows });
    return;
  }
  const lines = rows.map((r) => `[${String(r.created_at)}] ${String(r.display_name)} (@${String(r.username)}): ${String(r.content)}`);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nexo-export-${scopeId}.txt"`);
  res.send(lines.join('\n'));
});
