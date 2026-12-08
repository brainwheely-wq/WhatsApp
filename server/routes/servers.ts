import crypto from 'node:crypto';
import { Router } from 'express';
import {
  ADMIN_PERMISSIONS,
  awardBadgeByCode,
  db,
  DEFAULT_PERMISSIONS,
  parseJson,
  rowToPublicUser,
} from '../db';
import { type AuthenticatedRequest, recordAuditLog, requireAuth } from '../security';
import { createAndPushNotification, getOnlineUserIds, sendToUsers } from '../ws';
import type { ChannelType, ServerPermissions } from '../../src/shared/types';
import { sanitizeSafeUrl } from '../../src/utils/validators';

export const serversRouter = Router();

export function getMemberPermissions(serverId: string, userId: string): { isMember: boolean; isOwner: boolean; permissions: ServerPermissions; mutedUntil: string | null } {
  const srv = db.prepare('SELECT owner_id FROM servers WHERE id = ?').get(serverId) as { owner_id: string } | undefined;
  if (!srv) return { isMember: false, isOwner: false, permissions: DEFAULT_PERMISSIONS, mutedUntil: null };

  const member = db.prepare('SELECT role_ids_json, muted_until FROM server_members WHERE server_id = ? AND user_id = ?').get(serverId, userId) as
    | { role_ids_json: string; muted_until: string | null }
    | undefined;
  if (!member) return { isMember: false, isOwner: false, permissions: DEFAULT_PERMISSIONS, mutedUntil: null };

  if (srv.owner_id === userId) {
    return { isMember: true, isOwner: true, permissions: ADMIN_PERMISSIONS, mutedUntil: member.muted_until };
  }

  const roleIds = parseJson<string[]>(member.role_ids_json, []);
  const combined: ServerPermissions = { ...DEFAULT_PERMISSIONS };
  for (const rId of roleIds) {
    const roleRow = db.prepare('SELECT permissions_json FROM server_roles WHERE id = ? AND server_id = ?').get(rId, serverId) as
      | { permissions_json: string }
      | undefined;
    if (!roleRow) continue;
    const p = parseJson<ServerPermissions>(roleRow.permissions_json, DEFAULT_PERMISSIONS);
    (Object.keys(combined) as Array<keyof ServerPermissions>).forEach((k) => {
      if (p[k]) combined[k] = true;
    });
  }
  return { isMember: true, isOwner: false, permissions: combined, mutedUntil: member.muted_until };
}

function hydrateServer(serverRow: Record<string, unknown>, viewerId: string) {
  const serverId = String(serverRow.id);
  const onlineIds = new Set(getOnlineUserIds());
  onlineIds.add(viewerId);

  const roles = (
    db.prepare('SELECT * FROM server_roles WHERE server_id = ? ORDER BY position DESC').all(serverId) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    serverId,
    name: String(r.name),
    color: String(r.color),
    position: Number(r.position),
    permissions: parseJson<ServerPermissions>(r.permissions_json as string, DEFAULT_PERMISSIONS),
  }));

  const viewerPerm = getMemberPermissions(serverId, viewerId);
  const viewerMemberRow = db.prepare('SELECT role_ids_json FROM server_members WHERE server_id = ? AND user_id = ?').get(serverId, viewerId) as
    | { role_ids_json: string }
    | undefined;
  const viewerRoleIds = new Set(viewerMemberRow ? parseJson<string[]>(viewerMemberRow.role_ids_json, []) : []);

  const channels = (
    db.prepare('SELECT * FROM channels WHERE server_id = ? ORDER BY position ASC, created_at ASC').all(serverId) as Array<Record<string, unknown>>
  )
    .map((c) => ({
      id: String(c.id),
      serverId,
      category: String(c.category),
      name: String(c.name),
      topic: String(c.topic || ''),
      type: String(c.type) as ChannelType,
      position: Number(c.position),
      allowedRoleIds: parseJson<string[]>(c.allowed_role_ids_json as string, []),
      isE2ee: Boolean(c.is_e2ee),
      createdAt: String(c.created_at),
    }))
    .filter((c) => {
      if (c.type !== 'private' || viewerPerm.isOwner || viewerPerm.permissions.manageChannels) return true;
      if (c.allowedRoleIds.length === 0) return true;
      return c.allowedRoleIds.some((rid) => viewerRoleIds.has(rid));
    });

  const memberRows = db.prepare(`
    SELECT sm.role_ids_json, sm.muted_until, sm.joined_at, u.*
    FROM server_members sm
    JOIN users u ON u.id = sm.user_id
    WHERE sm.server_id = ?
  `).all(serverId) as Array<Record<string, unknown>>;

  const members = memberRows.map((m) => ({
    user: rowToPublicUser(m, viewerId, onlineIds),
    roleIds: parseJson<string[]>(m.role_ids_json as string, []),
    mutedUntil: m.muted_until ? String(m.muted_until) : null,
    joinedAt: String(m.joined_at),
  }));

  const invites = (
    db.prepare('SELECT * FROM server_invites WHERE server_id = ? ORDER BY created_at DESC').all(serverId) as Array<Record<string, unknown>>
  ).map((i) => ({
    id: String(i.id),
    serverId,
    code: String(i.code),
    createdBy: String(i.created_by),
    maxUses: i.max_uses !== null ? Number(i.max_uses) : null,
    uses: Number(i.uses),
    expiresAt: i.expires_at ? String(i.expires_at) : null,
    createdAt: String(i.created_at),
  }));

  return {
    id: serverId,
    name: String(serverRow.name),
    description: String(serverRow.description || ''),
    iconUrl: String(serverRow.icon_url || ''),
    bannerUrl: String(serverRow.banner_url || ''),
    isPublic: Boolean(serverRow.is_public),
    customSlug: String(serverRow.custom_slug),
    ownerId: String(serverRow.owner_id),
    antiSpamEnabled: Boolean(serverRow.anti_spam_enabled),
    maxMessagesPer10s: Number(serverRow.max_messages_per_10s),
    channels,
    roles,
    members,
    invites,
    createdAt: String(serverRow.created_at),
  };
}

serversRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const myRows = db.prepare(`
    SELECT s.* FROM servers s
    JOIN server_members sm ON sm.server_id = s.id
    WHERE sm.user_id = ?
    ORDER BY s.created_at ASC
  `).all(req.userId!) as Array<Record<string, unknown>>;

  const publicRows = db.prepare(`
    SELECT s.* FROM servers s
    WHERE s.is_public = 1
      AND s.id NOT IN (SELECT server_id FROM server_members WHERE user_id = ?)
      AND s.id NOT IN (SELECT server_id FROM server_bans WHERE user_id = ?)
    ORDER BY s.created_at DESC
  `).all(req.userId!, req.userId!) as Array<Record<string, unknown>>;

  res.json({
    myServers: myRows.map((s) => hydrateServer(s, req.userId!)),
    discoverServers: publicRows.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      description: String(s.description || ''),
      iconUrl: String(s.icon_url || ''),
      bannerUrl: String(s.banner_url || ''),
      customSlug: String(s.custom_slug),
      memberCount: (db.prepare('SELECT COUNT(*) as c FROM server_members WHERE server_id = ?').get(String(s.id)) as { c: number }).c,
    })),
  });
});

serversRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const { name, description = '', isPublic = true, customSlug, iconUrl = '', bannerUrl } = req.body as Record<string, unknown>;
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    res.status(400).json({ error: 'El nombre de la comunidad debe tener entre 2 y 60 caracteres.' });
    return;
  }

  const baseSlug = String(customSlug || cleanName)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '') || 'comunidad';
  let slug = baseSlug;
  if (db.prepare('SELECT id FROM servers WHERE custom_slug = ?').get(slug)) {
    slug = `${baseSlug}-${crypto.randomInt(100, 999)}`;
  }

  const serverId = `srv_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const safeBanner = sanitizeSafeUrl(String(bannerUrl || '')) || '/src/assets/images/banner_community_dev_1796740171979.jpg';
  const safeIcon = sanitizeSafeUrl(String(iconUrl || ''));

  db.prepare(`
    INSERT INTO servers (id, name, description, icon_url, banner_url, is_public, custom_slug, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(serverId, cleanName, String(description || '').slice(0, 400), safeIcon, safeBanner, isPublic ? 1 : 0, slug, req.userId!, now);

  // Default roles: Administrador, Moderador, Miembro
  const adminRoleId = `role_${crypto.randomUUID()}`;
  const modRoleId = `role_${crypto.randomUUID()}`;
  const memberRoleId = `role_${crypto.randomUUID()}`;

  db.prepare('INSERT INTO server_roles (id, server_id, name, color, position, permissions_json) VALUES (?, ?, ?, ?, ?, ?)').run(
    adminRoleId,
    serverId,
    'Administrador',
    '#10b981',
    100,
    JSON.stringify(ADMIN_PERMISSIONS)
  );
  db.prepare('INSERT INTO server_roles (id, server_id, name, color, position, permissions_json) VALUES (?, ?, ?, ?, ?, ?)').run(
    modRoleId,
    serverId,
    'Moderador',
    '#0ea5e9',
    50,
    JSON.stringify({ ...DEFAULT_PERMISSIONS, muteMembers: true, kickMembers: true, deleteMessages: true, pinMessages: true })
  );
  db.prepare('INSERT INTO server_roles (id, server_id, name, color, position, permissions_json) VALUES (?, ?, ?, ?, ?, ?)').run(
    memberRoleId,
    serverId,
    'Miembro',
    '#94a3b8',
    1,
    JSON.stringify(DEFAULT_PERMISSIONS)
  );

  db.prepare('INSERT INTO server_members (id, server_id, user_id, role_ids_json, joined_at) VALUES (?, ?, ?, ?, ?)').run(
    `sm_${crypto.randomUUID()}`,
    serverId,
    req.userId!,
    JSON.stringify([adminRoleId]),
    now
  );

  // Default multi-type channels
  const defaultChannels: Array<{ category: string; name: string; type: ChannelType; topic: string }> = [
    { category: 'Información', name: 'bienvenida', type: 'welcome', topic: 'Normas y recepción de nuevos miembros.' },
    { category: 'Información', name: 'anuncios', type: 'announcements', topic: 'Comunicados oficiales de la comunidad.' },
    { category: 'Conversación', name: 'general', type: 'text', topic: 'Charla general de la comunidad.' },
    { category: 'Conversación', name: 'multimedia-y-archivos', type: 'media', topic: 'Imágenes, videos y documentos compartidos.' },
    { category: 'Voz y Eventos', name: 'sala-de-voz', type: 'voice', topic: 'Canal de voz y videollamada grupal.' },
  ];

  defaultChannels.forEach((ch, idx) => {
    db.prepare(`
      INSERT INTO channels (id, server_id, category, name, topic, type, position, allowed_role_ids_json, is_e2ee, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 0, ?)
    `).run(`ch_${crypto.randomUUID()}`, serverId, ch.category, ch.name, ch.topic, ch.type, idx, now);
  });

  // Default invite
  db.prepare('INSERT INTO server_invites (id, server_id, code, created_by, max_uses, uses, expires_at, created_at) VALUES (?, ?, ?, ?, NULL, 0, NULL, ?)').run(
    `inv_${crypto.randomUUID()}`,
    serverId,
    slug,
    req.userId!,
    now
  );

  awardBadgeByCode(req.userId!, 'community_builder');
  recordAuditLog(req.userId!, 'server', serverId, 'server_created', serverId, { name: cleanName });

  const srvRow = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.status(201).json({ server: hydrateServer(srvRow, req.userId!) });
});

serversRouter.patch('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.manageServer) {
    res.status(403).json({ error: 'No tienes permisos para editar esta comunidad.' });
    return;
  }
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  const body = req.body as Record<string, unknown>;

  db.prepare(`
    UPDATE servers SET
      name = ?,
      description = ?,
      icon_url = ?,
      banner_url = ?,
      is_public = ?,
      anti_spam_enabled = ?,
      max_messages_per_10s = ?
    WHERE id = ?
  `).run(
    typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : String(srv.name),
    typeof body.description === 'string' ? body.description.slice(0, 400) : String(srv.description),
    typeof body.iconUrl === 'string' ? sanitizeSafeUrl(body.iconUrl) : String(srv.icon_url),
    typeof body.bannerUrl === 'string' ? sanitizeSafeUrl(body.bannerUrl) || String(srv.banner_url) : String(srv.banner_url),
    body.isPublic !== undefined ? (body.isPublic ? 1 : 0) : Number(srv.is_public),
    body.antiSpamEnabled !== undefined ? (body.antiSpamEnabled ? 1 : 0) : Number(srv.anti_spam_enabled),
    typeof body.maxMessagesPer10s === 'number' ? Math.max(2, Math.min(30, body.maxMessagesPer10s)) : Number(srv.max_messages_per_10s),
    serverId
  );

  recordAuditLog(req.userId!, 'server', serverId, 'server_updated', serverId, {});
  const updated = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  const hydrated = hydrateServer(updated, req.userId!);
  sendToUsers(hydrated.members.map((m) => m.user.id), 'server:updated', { serverId });
  res.json({ server: hydrated });
});

serversRouter.post('/:id/channels', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.manageChannels) {
    res.status(403).json({ error: 'No tienes permisos para crear canales.' });
    return;
  }
  const { name, category = 'General', topic = '', type = 'text', allowedRoleIds = [], isE2ee = false } = req.body as Record<string, unknown>;
  const cleanName = String(name || '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 48);
  if (!cleanName) {
    res.status(400).json({ error: 'El nombre del canal es obligatorio.' });
    return;
  }
  const chId = `ch_${crypto.randomUUID()}`;
  const posRow = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 as pos FROM channels WHERE server_id = ?').get(serverId) as { pos: number };
  db.prepare(`
    INSERT INTO channels (id, server_id, category, name, topic, type, position, allowed_role_ids_json, is_e2ee, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    chId,
    serverId,
    String(category || 'General').trim().slice(0, 40),
    cleanName,
    String(topic || '').slice(0, 200),
    String(type),
    posRow.pos,
    JSON.stringify(Array.isArray(allowedRoleIds) ? allowedRoleIds : []),
    isE2ee ? 1 : 0,
    new Date().toISOString()
  );

  recordAuditLog(req.userId!, 'server', serverId, 'channel_created', chId, { name: cleanName, type });
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  const hydrated = hydrateServer(srv, req.userId!);
  sendToUsers(hydrated.members.map((m) => m.user.id), 'server:updated', { serverId });
  res.status(201).json({ server: hydrated });
});

serversRouter.delete('/:id/channels/:channelId', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const channelId = String(req.params.channelId);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.manageChannels) {
    res.status(403).json({ error: 'Sin permisos.' });
    return;
  }
  db.prepare('DELETE FROM channels WHERE id = ? AND server_id = ?').run(channelId, serverId);
  recordAuditLog(req.userId!, 'server', serverId, 'channel_deleted', channelId, {});
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  const hydrated = hydrateServer(srv, req.userId!);
  sendToUsers(hydrated.members.map((m) => m.user.id), 'server:updated', { serverId });
  res.json({ server: hydrated });
});

serversRouter.post('/:id/roles', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.manageRoles) {
    res.status(403).json({ error: 'Sin permisos para administrar roles.' });
    return;
  }
  const { name, color = '#0ea5e9', permissions } = req.body as { name?: string; color?: string; permissions?: Partial<ServerPermissions> };
  if (!name?.trim()) {
    res.status(400).json({ error: 'Nombre de rol requerido.' });
    return;
  }
  const roleId = `role_${crypto.randomUUID()}`;
  db.prepare('INSERT INTO server_roles (id, server_id, name, color, position, permissions_json) VALUES (?, ?, ?, ?, ?, ?)').run(
    roleId,
    serverId,
    name.trim().slice(0, 40),
    String(color),
    10,
    JSON.stringify({ ...DEFAULT_PERMISSIONS, ...(permissions || {}) })
  );
  recordAuditLog(req.userId!, 'server', serverId, 'role_created', roleId, { name });
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.status(201).json({ server: hydrateServer(srv, req.userId!) });
});

serversRouter.post('/:id/members/:userId/roles', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.manageRoles) {
    res.status(403).json({ error: 'Sin permisos para asignar roles.' });
    return;
  }
  const { roleIds } = req.body as { roleIds?: string[] };
  db.prepare('UPDATE server_members SET role_ids_json = ? WHERE server_id = ? AND user_id = ?').run(
    JSON.stringify(Array.isArray(roleIds) ? roleIds : []),
    serverId,
    targetUserId
  );
  recordAuditLog(req.userId!, 'server', serverId, 'member_roles_updated', targetUserId, { roleIds });
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.json({ server: hydrateServer(srv, req.userId!) });
});

serversRouter.post('/:id/members/:userId/mute', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.muteMembers) {
    res.status(403).json({ error: 'Sin permisos para silenciar miembros.' });
    return;
  }
  const { minutes = 10 } = req.body as { minutes?: number };
  const mutedUntil = minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
  db.prepare('UPDATE server_members SET muted_until = ? WHERE server_id = ? AND user_id = ?').run(mutedUntil, serverId, targetUserId);
  recordAuditLog(req.userId!, 'server', serverId, minutes > 0 ? 'member_muted' : 'member_unmuted', targetUserId, { minutes });
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.json({ server: hydrateServer(srv, req.userId!) });
});

serversRouter.post('/:id/members/:userId/kick', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.kickMembers) {
    res.status(403).json({ error: 'Sin permisos para expulsar.' });
    return;
  }
  db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);
  recordAuditLog(req.userId!, 'server', serverId, 'member_kicked', targetUserId, {});
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.json({ server: hydrateServer(srv, req.userId!) });
});

serversRouter.post('/:id/members/:userId/ban', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.banMembers) {
    res.status(403).json({ error: 'Sin permisos para bloquear miembros.' });
    return;
  }
  const { reason = '' } = req.body as { reason?: string };
  db.prepare('DELETE FROM server_members WHERE server_id = ? AND user_id = ?').run(serverId, targetUserId);
  db.prepare('INSERT OR REPLACE INTO server_bans (id, server_id, user_id, banned_by, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    `ban_${crypto.randomUUID()}`,
    serverId,
    targetUserId,
    req.userId!,
    reason.slice(0, 200),
    new Date().toISOString()
  );
  recordAuditLog(req.userId!, 'server', serverId, 'member_banned', targetUserId, { reason });
  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.json({ server: hydrateServer(srv, req.userId!) });
});

serversRouter.post('/:id/invites', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || !perm.permissions.createInvites) {
    res.status(403).json({ error: 'Sin permisos para crear invitaciones.' });
    return;
  }
  const { maxUses = null, expiresHours = 72, targetUserId } = req.body as { maxUses?: number | null; expiresHours?: number | null; targetUserId?: string };
  const code = crypto.randomBytes(4).toString('hex');
  const expiresAt = expiresHours ? new Date(Date.now() + expiresHours * 3600_000).toISOString() : null;
  db.prepare(`
    INSERT INTO server_invites (id, server_id, code, created_by, max_uses, uses, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(`inv_${crypto.randomUUID()}`, serverId, code, req.userId!, maxUses, expiresAt, new Date().toISOString());

  if (targetUserId) {
    const srv = db.prepare('SELECT name FROM servers WHERE id = ?').get(serverId) as { name: string };
    createAndPushNotification(
      targetUserId,
      'invite',
      `Invitación a ${srv.name}`,
      `Te invitaron a unirte a la comunidad ${srv.name}. Código: ${code}`,
      'invite',
      code
    );
  }

  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.status(201).json({ code, server: hydrateServer(srv, req.userId!) });
});

serversRouter.post('/join/:codeOrId', requireAuth, (req: AuthenticatedRequest, res) => {
  const param = String(req.params.codeOrId).trim();
  const inv = db.prepare('SELECT * FROM server_invites WHERE code = ?').get(param) as Record<string, unknown> | undefined;

  let serverId: string | null = inv ? String(inv.server_id) : null;
  if (!serverId) {
    const pub = db.prepare('SELECT id FROM servers WHERE (id = ? OR custom_slug = ?) AND is_public = 1').get(param, param) as
      | { id: string }
      | undefined;
    if (pub) serverId = pub.id;
  }

  if (!serverId) {
    res.status(404).json({ error: 'Invitación o comunidad no válida.' });
    return;
  }

  if (inv) {
    if (inv.expires_at && Date.parse(String(inv.expires_at)) < Date.now()) {
      res.status(410).json({ error: 'La invitación ha expirado.' });
      return;
    }
    if (inv.max_uses !== null && Number(inv.uses) >= Number(inv.max_uses)) {
      res.status(410).json({ error: 'La invitación alcanzó el límite de usos.' });
      return;
    }
  }

  const banned = db.prepare('SELECT id FROM server_bans WHERE server_id = ? AND user_id = ?').get(serverId, req.userId!);
  if (banned) {
    res.status(403).json({ error: 'Fuiste bloqueado de esta comunidad.' });
    return;
  }

  const already = db.prepare('SELECT id FROM server_members WHERE server_id = ? AND user_id = ?').get(serverId, req.userId!);
  if (!already) {
    const defaultRole = db.prepare("SELECT id FROM server_roles WHERE server_id = ? ORDER BY position ASC LIMIT 1").get(serverId) as
      | { id: string }
      | undefined;
    db.prepare('INSERT INTO server_members (id, server_id, user_id, role_ids_json, joined_at) VALUES (?, ?, ?, ?, ?)').run(
      `sm_${crypto.randomUUID()}`,
      serverId,
      req.userId!,
      JSON.stringify(defaultRole ? [defaultRole.id] : []),
      new Date().toISOString()
    );
    if (inv) {
      db.prepare('UPDATE server_invites SET uses = uses + 1 WHERE id = ?').run(String(inv.id));
    }
  }

  const srv = db.prepare('SELECT * FROM servers WHERE id = ?').get(serverId) as Record<string, unknown>;
  res.json({ server: hydrateServer(srv, req.userId!) });
});

serversRouter.get('/:id/audit-logs', requireAuth, (req: AuthenticatedRequest, res) => {
  const serverId = String(req.params.id);
  const perm = getMemberPermissions(serverId, req.userId!);
  if (!perm.isMember || (!perm.permissions.manageServer && !perm.permissions.kickMembers)) {
    res.status(403).json({ error: 'Sin permisos para consultar el registro.' });
    return;
  }
  const rows = db.prepare(`
    SELECT a.*, u.display_name as actor_name
    FROM audit_logs a
    JOIN users u ON u.id = a.actor_id
    WHERE a.scope_type = 'server' AND a.scope_id = ?
    ORDER BY a.created_at DESC LIMIT 100
  `).all(serverId) as Array<Record<string, unknown>>;

  res.json({
    logs: rows.map((r) => ({
      id: String(r.id),
      actorId: String(r.actor_id),
      actorName: String(r.actor_name),
      scopeType: 'server',
      scopeId: serverId,
      action: String(r.action),
      targetId: r.target_id ? String(r.target_id) : null,
      details: parseJson(r.details_json as string, {}),
      createdAt: String(r.created_at),
    })),
  });
});
