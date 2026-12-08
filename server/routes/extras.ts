import crypto from 'node:crypto';
import { Router } from 'express';
import { awardBadgeByCode, db, parseJson, rowToPublicUser } from '../db';
import { type AuthenticatedRequest, recordAuditLog, requireAdmin, requireAuth } from '../security';
import { createAndPushNotification, getOnlineUserIds, getScopeMemberUserIds, sendToUsers } from '../ws';

export const extrasRouter = Router();

// --- CALLS & WEBRTC SIGNALING ---
extrasRouter.get('/calls', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db.prepare(`
    SELECT * FROM calls
    WHERE (
      initiator_id = ?
      OR (scope_type = 'conversation' AND scope_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?))
      OR (scope_type = 'channel' AND scope_id IN (SELECT c.id FROM channels c JOIN server_members sm ON sm.server_id = c.server_id WHERE sm.user_id = ?))
    )
    ORDER BY started_at DESC LIMIT 50
  `).all(req.userId!, req.userId!, req.userId!) as Array<Record<string, unknown>>;

  res.json({
    calls: rows.map((r) => ({
      id: String(r.id),
      scopeType: String(r.scope_type),
      scopeId: String(r.scope_id),
      scopeName: String(r.scope_name),
      initiatorId: String(r.initiator_id),
      callType: String(r.call_type),
      status: String(r.status),
      participants: parseJson(r.participants_json as string, []),
      startedAt: String(r.started_at),
      endedAt: r.ended_at ? String(r.ended_at) : null,
    })),
  });
});

extrasRouter.post('/calls/start', requireAuth, (req: AuthenticatedRequest, res) => {
  const { scopeType, scopeId, scopeName = 'Llamada', callType = 'voice' } = req.body as {
    scopeType?: 'channel' | 'conversation';
    scopeId?: string;
    scopeName?: string;
    callType?: 'voice' | 'video';
  };
  if (!scopeType || !scopeId) {
    res.status(400).json({ error: 'Contexto de llamada requerido.' });
    return;
  }

  const me = db.prepare('SELECT display_name, avatar_url FROM users WHERE id = ?').get(req.userId!) as {
    display_name: string;
    avatar_url: string;
  };

  const callId = `call_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const participants = [
    {
      userId: req.userId!,
      displayName: me.display_name,
      avatarUrl: me.avatar_url,
      muted: false,
      cameraOn: callType === 'video',
      screenSharing: false,
      speaking: false,
    },
  ];

  db.prepare(`
    INSERT INTO calls (id, scope_type, scope_id, scope_name, initiator_id, call_type, status, participants_json, started_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(callId, scopeType, scopeId, scopeName, req.userId!, callType, JSON.stringify(participants), now);

  const call = {
    id: callId,
    scopeType,
    scopeId,
    scopeName,
    initiatorId: req.userId!,
    callType,
    status: 'active',
    participants,
    startedAt: now,
    endedAt: null,
  };

  const members = getScopeMemberUserIds(scopeType, scopeId).filter((id) => id !== req.userId!);
  sendToUsers(members, 'call:incoming', call);
  for (const uid of members) {
    createAndPushNotification(uid, 'message', `Llamada ${callType === 'video' ? 'de video' : 'de voz'}`, `${me.display_name} inició una llamada en ${scopeName}.`, scopeType, scopeId);
  }
  res.status(201).json({ call });
});

extrasRouter.post('/calls/:id/join', requireAuth, (req: AuthenticatedRequest, res) => {
  const callId = String(req.params.id);
  const row = db.prepare('SELECT * FROM calls WHERE id = ?').get(callId) as Record<string, unknown> | undefined;
  if (!row || row.status === 'ended') {
    res.status(404).json({ error: 'La llamada ya finalizó.' });
    return;
  }
  const me = db.prepare('SELECT display_name, avatar_url FROM users WHERE id = ?').get(req.userId!) as {
    display_name: string;
    avatar_url: string;
  };
  const participants = parseJson<Array<Record<string, unknown>>>(row.participants_json as string, []);
  if (!participants.some((p) => p.userId === req.userId!)) {
    participants.push({
      userId: req.userId!,
      displayName: me.display_name,
      avatarUrl: me.avatar_url,
      muted: false,
      cameraOn: row.call_type === 'video',
      screenSharing: false,
      speaking: false,
    });
  }
  db.prepare('UPDATE calls SET participants_json = ?, status = ? WHERE id = ?').run(JSON.stringify(participants), 'active', callId);
  const updated = {
    id: callId,
    scopeType: String(row.scope_type),
    scopeId: String(row.scope_id),
    scopeName: String(row.scope_name),
    initiatorId: String(row.initiator_id),
    callType: String(row.call_type),
    status: 'active',
    participants,
    startedAt: String(row.started_at),
    endedAt: null,
  };
  sendToUsers(getScopeMemberUserIds(String(row.scope_type), String(row.scope_id)), 'call:updated', updated);
  res.json({ call: updated });
});

extrasRouter.post('/calls/:id/state', requireAuth, (req: AuthenticatedRequest, res) => {
  const callId = String(req.params.id);
  const row = db.prepare('SELECT * FROM calls WHERE id = ?').get(callId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Llamada no encontrada.' });
    return;
  }
  const { muted, cameraOn, screenSharing, speaking } = req.body as Record<string, boolean>;
  const participants = parseJson<Array<Record<string, unknown>>>(row.participants_json as string, []).map((p) => {
    if (p.userId !== req.userId!) return p;
    return {
      ...p,
      muted: muted !== undefined ? muted : p.muted,
      cameraOn: cameraOn !== undefined ? cameraOn : p.cameraOn,
      screenSharing: screenSharing !== undefined ? screenSharing : p.screenSharing,
      speaking: speaking !== undefined ? speaking : p.speaking,
    };
  });
  db.prepare('UPDATE calls SET participants_json = ? WHERE id = ?').run(JSON.stringify(participants), callId);
  const updated = {
    id: callId,
    scopeType: String(row.scope_type),
    scopeId: String(row.scope_id),
    scopeName: String(row.scope_name),
    initiatorId: String(row.initiator_id),
    callType: String(row.call_type),
    status: String(row.status),
    participants,
    startedAt: String(row.started_at),
    endedAt: row.ended_at ? String(row.ended_at) : null,
  };
  sendToUsers(getScopeMemberUserIds(String(row.scope_type), String(row.scope_id)), 'call:updated', updated);
  res.json({ call: updated });
});

extrasRouter.post('/calls/:id/end', requireAuth, (req: AuthenticatedRequest, res) => {
  const callId = String(req.params.id);
  const row = db.prepare('SELECT * FROM calls WHERE id = ?').get(callId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Llamada no encontrada.' });
    return;
  }
  const { missed = false } = req.body as { missed?: boolean };
  const status = missed ? 'missed' : 'ended';
  const endedAt = new Date().toISOString();
  db.prepare('UPDATE calls SET status = ?, ended_at = ? WHERE id = ?').run(status, endedAt, callId);
  const members = getScopeMemberUserIds(String(row.scope_type), String(row.scope_id));
  sendToUsers(members, 'call:ended', { id: callId, status, endedAt });
  if (missed) {
    for (const uid of members.filter((m) => m !== req.userId!)) {
      createAndPushNotification(uid, 'call_missed', 'Llamada perdida', `Llamada perdida en ${String(row.scope_name)}.`, String(row.scope_type), String(row.scope_id));
    }
  }
  res.json({ ok: true });
});

// --- NOTIFICATIONS ---
extrasRouter.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 80')
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json({
    notifications: rows.map((r) => ({
      id: String(r.id),
      type: String(r.type),
      title: String(r.title),
      body: String(r.body),
      linkScopeType: r.link_scope_type ? String(r.link_scope_type) : null,
      linkScopeId: r.link_scope_id ? String(r.link_scope_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    })),
  });
});

extrasRouter.post('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.userId!);
  res.json({ ok: true });
});

extrasRouter.post('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(String(req.params.id), req.userId!);
  res.json({ ok: true });
});

// --- GLOBAL SEARCH ---
extrasRouter.get('/search', requireAuth, (req: AuthenticatedRequest, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const typeFilter = String(req.query.type || 'all');
  const fromDate = String(req.query.fromDate || '');
  const toDate = String(req.query.toDate || '');
  const senderId = String(req.query.senderId || '');

  if (!q) {
    res.json({ users: [], servers: [], messages: [], files: [] });
    return;
  }

  const like = `%${q}%`;
  const onlineIds = getOnlineUserIds();

  const users =
    typeFilter === 'all' || typeFilter === 'users'
      ? (db
          .prepare('SELECT * FROM users WHERE is_suspended = 0 AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR LOWER(permanent_uid) LIKE ?) LIMIT 15')
          .all(like, like, like) as Array<Record<string, unknown>>).map((u) => rowToPublicUser(u, req.userId!, onlineIds))
      : [];

  const servers =
    typeFilter === 'all' || typeFilter === 'servers'
      ? (db
          .prepare(`
            SELECT * FROM servers
            WHERE (is_public = 1 OR id IN (SELECT server_id FROM server_members WHERE user_id = ?))
              AND (LOWER(name) LIKE ? OR LOWER(description) LIKE ?)
            LIMIT 15
          `)
          .all(req.userId!, like, like) as Array<Record<string, unknown>>).map((s) => ({
          id: String(s.id),
          name: String(s.name),
          description: String(s.description),
          customSlug: String(s.custom_slug),
        }))
      : [];

  let messages: Array<Record<string, unknown>> = [];
  if (typeFilter === 'all' || typeFilter === 'messages') {
    const rawMsgs = db.prepare(`
      SELECT m.*, u.display_name, u.username
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      WHERE m.deleted_at IS NULL AND LOWER(m.content) LIKE ?
        AND (
          (m.scope_type = 'conversation' AND m.scope_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?))
          OR (m.scope_type = 'channel' AND m.scope_id IN (SELECT c.id FROM channels c JOIN server_members sm ON sm.server_id = c.server_id WHERE sm.user_id = ?))
        )
      ORDER BY m.created_at DESC LIMIT 40
    `).all(like, req.userId!, req.userId!) as Array<Record<string, unknown>>;

    messages = rawMsgs
      .filter((m) => (!fromDate || String(m.created_at) >= fromDate))
      .filter((m) => (!toDate || String(m.created_at) <= `${toDate}T23:59:59`))
      .filter((m) => (!senderId || String(m.sender_id) === senderId))
      .map((m) => ({
        id: String(m.id),
        scopeType: String(m.scope_type),
        scopeId: String(m.scope_id),
        senderId: String(m.sender_id),
        senderName: String(m.display_name),
        content: String(m.content),
        messageType: String(m.message_type),
        createdAt: String(m.created_at),
      }));
  }

  let files: Array<Record<string, unknown>> = [];
  if (typeFilter === 'all' || typeFilter === 'files') {
    const rawFiles = db.prepare(`
      SELECT mf.*, u.display_name as uploader_name
      FROM media_files mf
      JOIN users u ON u.id = mf.uploader_id
      WHERE LOWER(mf.original_name) LIKE ?
        AND (
          mf.uploader_id = ?
          OR (mf.scope_type = 'conversation' AND mf.scope_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?))
          OR (mf.scope_type = 'channel' AND mf.scope_id IN (SELECT c.id FROM channels c JOIN server_members sm ON sm.server_id = c.server_id WHERE sm.user_id = ?))
        )
      ORDER BY mf.created_at DESC LIMIT 30
    `).all(like, req.userId!, req.userId!, req.userId!) as Array<Record<string, unknown>>;

    files = rawFiles
      .filter((f) => (!fromDate || String(f.created_at) >= fromDate))
      .filter((f) => (!toDate || String(f.created_at) <= `${toDate}T23:59:59`))
      .map((f) => ({
        id: String(f.id),
        originalName: String(f.original_name),
        url: `/uploads/${String(f.stored_name)}`,
        category: String(f.category),
        sizeBytes: Number(f.size_bytes),
        uploaderName: String(f.uploader_name),
        createdAt: String(f.created_at),
      }));
  }

  res.json({ users, servers, messages, files });
});

// --- REPORTS ---
extrasRouter.post('/reports', requireAuth, (req: AuthenticatedRequest, res) => {
  const { targetType, targetId, reason, details = '' } = req.body as {
    targetType?: 'user' | 'message' | 'server';
    targetId?: string;
    reason?: string;
    details?: string;
  };
  if (!targetType || !targetId || !reason?.trim()) {
    res.status(400).json({ error: 'Completa los datos del reporte.' });
    return;
  }
  const id = `rep_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(id, req.userId!, targetType, targetId, reason.trim().slice(0, 140), details.slice(0, 1000), now);
  res.status(201).json({ id });
});

// --- SYSTEM ADMINISTRATION PANEL ---
extrasRouter.get('/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const serversCount = (db.prepare('SELECT COUNT(*) as c FROM servers').get() as { c: number }).c;
  const messagesCount = (db.prepare('SELECT COUNT(*) as c FROM messages').get() as { c: number }).c;
  const filesCount = (db.prepare('SELECT COUNT(*) as c FROM media_files').get() as { c: number }).c;
  const openReportsCount = (db.prepare("SELECT COUNT(*) as c FROM reports WHERE status IN ('open', 'reviewing')").get() as { c: number }).c;
  res.json({
    stats: {
      usersCount,
      serversCount,
      messagesCount,
      filesCount,
      openReportsCount,
      onlineUsersCount: getOnlineUserIds().size,
    },
  });
});

extrasRouter.get('/admin/users', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 200').all() as Array<Record<string, unknown>>;
  const onlineIds = getOnlineUserIds();
  res.json({
    users: rows.map((r) => ({
      ...rowToPublicUser(r, req.userId!, onlineIds),
      email: r.email ? String(r.email) : null,
      phone: r.phone ? String(r.phone) : null,
      isSuspended: Boolean(r.is_suspended),
      suspendedReason: String(r.suspended_reason || ''),
    })),
  });
});

extrasRouter.patch('/admin/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetId = String(req.params.id);
  const { role, isVerified, isSuspended, suspendedReason = '', badgeCode } = req.body as {
    role?: string;
    isVerified?: boolean;
    isSuspended?: boolean;
    suspendedReason?: string;
    badgeCode?: string;
  };

  if (role && req.userRole !== 'superadmin' && req.userRole !== 'admin') {
    res.status(403).json({ error: 'Solo administradores superiores pueden cambiar roles del sistema.' });
    return;
  }

  if (role && ['user', 'moderator', 'admin', 'superadmin'].includes(role)) {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
    recordAuditLog(req.userId!, 'system', null, 'admin_role_updated', targetId, { role });
  }
  if (isVerified !== undefined) {
    db.prepare('UPDATE users SET is_verified = ? WHERE id = ?').run(isVerified ? 1 : 0, targetId);
    if (isVerified) awardBadgeByCode(targetId, 'verified');
    recordAuditLog(req.userId!, 'system', null, 'admin_verification_updated', targetId, { isVerified });
  }
  if (isSuspended !== undefined) {
    db.prepare('UPDATE users SET is_suspended = ?, suspended_reason = ? WHERE id = ?').run(
      isSuspended ? 1 : 0,
      suspendedReason.slice(0, 200),
      targetId
    );
    if (isSuspended) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    recordAuditLog(req.userId!, 'system', null, isSuspended ? 'admin_user_suspended' : 'admin_user_unsuspended', targetId, { suspendedReason });
  }
  if (badgeCode) {
    awardBadgeByCode(targetId, badgeCode);
    recordAuditLog(req.userId!, 'system', null, 'admin_badge_awarded', targetId, { badgeCode });
  }
  res.json({ ok: true });
});

extrasRouter.get('/admin/reports', requireAuth, requireAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT r.*, u.display_name as reporter_name
    FROM reports r
    JOIN users u ON u.id = r.reporter_id
    ORDER BY r.created_at DESC LIMIT 100
  `).all() as Array<Record<string, unknown>>;

  res.json({
    reports: rows.map((r) => ({
      id: String(r.id),
      reporterId: String(r.reporter_id),
      reporterName: String(r.reporter_name),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      reason: String(r.reason),
      details: String(r.details),
      status: String(r.status),
      resolvedBy: r.resolved_by ? String(r.resolved_by) : null,
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      createdAt: String(r.created_at),
    })),
  });
});

extrasRouter.patch('/admin/reports/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const reportId = String(req.params.id);
  const { status, resolutionNote = '' } = req.body as { status?: string; resolutionNote?: string };
  if (!status || !['open', 'reviewing', 'resolved', 'dismissed'].includes(status)) {
    res.status(400).json({ error: 'Estado de reporte inválido.' });
    return;
  }
  db.prepare('UPDATE reports SET status = ?, resolved_by = ?, resolution_note = ? WHERE id = ?').run(
    status,
    req.userId!,
    resolutionNote.slice(0, 300),
    reportId
  );
  recordAuditLog(req.userId!, 'system', null, 'admin_report_updated', reportId, { status, resolutionNote });
  res.json({ ok: true });
});

extrasRouter.get('/admin/servers', requireAuth, requireAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT s.*, u.display_name as owner_name,
      (SELECT COUNT(*) FROM server_members sm WHERE sm.server_id = s.id) as member_count
    FROM servers s
    JOIN users u ON u.id = s.owner_id
    ORDER BY s.created_at DESC
  `).all() as Array<Record<string, unknown>>;
  res.json({
    servers: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      customSlug: String(r.custom_slug),
      isPublic: Boolean(r.is_public),
      ownerName: String(r.owner_name),
      memberCount: Number(r.member_count),
      createdAt: String(r.created_at),
    })),
  });
});

extrasRouter.delete('/admin/servers/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  db.prepare('DELETE FROM servers WHERE id = ?').run(serverId);
  recordAuditLog(req.userId!, 'system', null, 'admin_server_deleted', serverId, {});
  res.json({ ok: true });
});

extrasRouter.get('/admin/audit-logs', requireAuth, requireAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT a.*, u.display_name as actor_name
    FROM audit_logs a
    JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 150
  `).all() as Array<Record<string, unknown>>;
  res.json({
    logs: rows.map((r) => ({
      id: String(r.id),
      actorId: String(r.actor_id),
      actorName: String(r.actor_name),
      scopeType: String(r.scope_type),
      scopeId: r.scope_id ? String(r.scope_id) : null,
      action: String(r.action),
      targetId: r.target_id ? String(r.target_id) : null,
      details: parseJson(r.details_json as string, {}),
      createdAt: String(r.created_at),
    })),
  });
});
