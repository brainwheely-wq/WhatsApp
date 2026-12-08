import crypto from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import {
  db,
  DEFAULT_APPEARANCE,
  DEFAULT_DESKTOP,
  DEFAULT_NOTIFICATIONS,
  DEFAULT_PRIVACY,
  DEFAULT_PROFILE_THEME,
  rowToPublicUser,
  rowToUserProfile,
} from '../db';
import { type AuthenticatedRequest, requireAuth } from '../security';
import { getOnlineUserIds, sendToUsers } from '../ws';
import { normalizeUsername, sanitizeSafeUrl, validateUsername } from '../../src/utils/validators';

export const usersRouter = Router();

usersRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }
  res.json({ user: rowToUserProfile(row, getOnlineUserIds()) });
});

usersRouter.patch('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
  const body = req.body as Record<string, unknown>;

  let nextUsername = String(current.username);
  if (typeof body.username === 'string' && body.username.trim() !== nextUsername) {
    const check = validateUsername(body.username);
    if (!check.valid) {
      res.status(400).json({ error: check.reason });
      return;
    }
    const clean = normalizeUsername(body.username);
    const conflict = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(clean, req.userId!);
    if (conflict) {
      res.status(409).json({ error: 'Ese nombre de usuario ya está en uso.' });
      return;
    }
    nextUsername = clean;
  }

  const displayName =
    typeof body.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 48)
      : String(current.display_name);

  const avatarUrl =
    typeof body.avatarUrl === 'string'
      ? sanitizeSafeUrl(body.avatarUrl) || String(current.avatar_url)
      : String(current.avatar_url);

  const bannerUrl =
    typeof body.bannerUrl === 'string'
      ? sanitizeSafeUrl(body.bannerUrl) || String(current.banner_url)
      : String(current.banner_url);

  const website =
    typeof body.website === 'string' ? sanitizeSafeUrl(body.website) : String(current.website || '');

  const socialLinks = Array.isArray(body.socialLinks)
    ? body.socialLinks
        .filter((s: Record<string, unknown>) => s && typeof s.platform === 'string' && typeof s.url === 'string')
        .map((s: Record<string, unknown>) => ({
          platform: String(s.platform).slice(0, 32),
          url: sanitizeSafeUrl(String(s.url)),
          label: s.label ? String(s.label).slice(0, 40) : undefined,
        }))
        .filter((s) => s.url)
    : JSON.parse(String(current.social_links_json || '[]'));

  const presence =
    typeof body.presence === 'string' && ['online', 'busy', 'away', 'dnd', 'invisible'].includes(body.presence)
      ? body.presence
      : String(current.presence);

  db.prepare(`
    UPDATE users SET
      username = ?,
      full_name = ?,
      display_name = ?,
      avatar_url = ?,
      banner_url = ?,
      description = ?,
      bio = ?,
      custom_status_text = ?,
      custom_status_emoji = ?,
      custom_status_expires_at = ?,
      custom_status_visibility = ?,
      presence = ?,
      activity_json = ?,
      birth_date = ?,
      country = ?,
      city = ?,
      languages_json = ?,
      pronouns = ?,
      website = ?,
      social_links_json = ?,
      custom_fields_json = ?,
      profile_theme_json = ?,
      privacy_json = ?,
      appearance_json = ?,
      notifications_json = ?,
      desktop_json = ?,
      e2ee_public_key = ?
    WHERE id = ?
  `).run(
    nextUsername,
    typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 80) : String(current.full_name || ''),
    displayName,
    avatarUrl,
    bannerUrl,
    typeof body.description === 'string' ? body.description.trim().slice(0, 200) : String(current.description || ''),
    typeof body.bio === 'string' ? body.bio.trim().slice(0, 1000) : String(current.bio || ''),
    typeof body.customStatusText === 'string'
      ? body.customStatusText.trim().slice(0, 100)
      : String(current.custom_status_text || ''),
    typeof body.customStatusEmoji === 'string'
      ? body.customStatusEmoji.trim().slice(0, 16)
      : String(current.custom_status_emoji || ''),
    body.customStatusExpiresAt !== undefined
      ? (body.customStatusExpiresAt ? String(body.customStatusExpiresAt) : null)
      : (current.custom_status_expires_at as string | null),
    typeof body.customStatusVisibility === 'string' && ['everyone', 'friends', 'nobody'].includes(body.customStatusVisibility)
      ? body.customStatusVisibility
      : String(current.custom_status_visibility || 'everyone'),
    presence,
    body.activity ? JSON.stringify(body.activity) : String(current.activity_json || '{}'),
    body.birthDate !== undefined ? (body.birthDate ? String(body.birthDate) : null) : (current.birth_date as string | null),
    typeof body.country === 'string' ? body.country.trim().slice(0, 64) : String(current.country || ''),
    typeof body.city === 'string' ? body.city.trim().slice(0, 64) : String(current.city || ''),
    Array.isArray(body.languages) ? JSON.stringify(body.languages.slice(0, 10)) : String(current.languages_json || '["Español"]'),
    typeof body.pronouns === 'string' ? body.pronouns.trim().slice(0, 32) : String(current.pronouns || ''),
    website,
    JSON.stringify(socialLinks),
    Array.isArray(body.customFields) ? JSON.stringify(body.customFields.slice(0, 10)) : String(current.custom_fields_json || '[]'),
    body.profileTheme ? JSON.stringify({ ...DEFAULT_PROFILE_THEME, ...(body.profileTheme as object) }) : String(current.profile_theme_json || '{}'),
    body.privacy ? JSON.stringify({ ...DEFAULT_PRIVACY, ...(body.privacy as object) }) : String(current.privacy_json || '{}'),
    body.appearance ? JSON.stringify({ ...DEFAULT_APPEARANCE, ...(body.appearance as object) }) : String(current.appearance_json || '{}'),
    body.notifications ? JSON.stringify({ ...DEFAULT_NOTIFICATIONS, ...(body.notifications as object) }) : String(current.notifications_json || '{}'),
    body.desktop ? JSON.stringify({ ...DEFAULT_DESKTOP, ...(body.desktop as object) }) : String(current.desktop_json || '{}'),
    typeof body.e2eePublicKey === 'string' ? body.e2eePublicKey : (current.e2ee_public_key as string | null),
    req.userId!
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
  const onlineIds = getOnlineUserIds();
  const profile = rowToUserProfile(updated, onlineIds);

  // Notify friends and co-members of updated status/presence
  const peers = db.prepare(`
    SELECT user_a as uid FROM friendships WHERE user_b = ? AND status = 'accepted'
    UNION
    SELECT user_b as uid FROM friendships WHERE user_a = ? AND status = 'accepted'
  `).all(req.userId!, req.userId!) as Array<{ uid: string }>;
  sendToUsers(
    [req.userId!, ...peers.map((p) => p.uid)],
    'presence:update',
    {
      userId: req.userId!,
      presence: profile.effectivePresence,
      customStatusText: profile.customStatusText,
      customStatusEmoji: profile.customStatusEmoji,
      activity: profile.activity,
    }
  );

  res.json({ user: profile });
});

usersRouter.get('/search', requireAuth, (req: AuthenticatedRequest, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) {
    res.json({ users: [] });
    return;
  }
  const like = `%${q}%`;
  const rows = db.prepare(`
    SELECT * FROM users
    WHERE is_suspended = 0
      AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ? OR LOWER(permanent_uid) LIKE ? OR phone LIKE ?)
    LIMIT 25
  `).all(like, like, like, like) as Array<Record<string, unknown>>;

  const onlineIds = getOnlineUserIds();
  res.json({ users: rows.map((r) => rowToPublicUser(r, req.userId!, onlineIds)) });
});

usersRouter.get('/themes/catalog', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM downloadable_themes ORDER BY downloads DESC, name ASC').all() as Array<Record<string, unknown>>;
  res.json({
    themes: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      author: String(r.author),
      description: String(r.description),
      themeMode: String(r.theme_mode),
      primaryColor: String(r.primary_color),
      secondaryColor: String(r.secondary_color),
      surfaceTransparency: Number(r.surface_transparency),
      downloads: Number(r.downloads),
    })),
  });
});

usersRouter.post('/themes/:id/apply', requireAuth, (req: AuthenticatedRequest, res) => {
  const theme = db.prepare('SELECT * FROM downloadable_themes WHERE id = ?').get(String(req.params.id)) as Record<string, unknown> | undefined;
  if (!theme) {
    res.status(404).json({ error: 'Tema no encontrado.' });
    return;
  }
  db.prepare('UPDATE downloadable_themes SET downloads = downloads + 1 WHERE id = ?').run(String(theme.id));
  const userRow = db.prepare('SELECT appearance_json FROM users WHERE id = ?').get(req.userId!) as { appearance_json: string };
  const currentApp = { ...DEFAULT_APPEARANCE, ...JSON.parse(userRow.appearance_json || '{}') };
  const nextApp = {
    ...currentApp,
    themeMode: String(theme.theme_mode),
    primaryColor: String(theme.primary_color),
    secondaryColor: String(theme.secondary_color),
    surfaceTransparency: Number(theme.surface_transparency),
    activeThemeId: String(theme.id),
  };
  db.prepare('UPDATE users SET appearance_json = ? WHERE id = ?').run(JSON.stringify(nextApp), req.userId!);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
  res.json({ user: rowToUserProfile(updated, getOnlineUserIds()) });
});

usersRouter.get('/me/notes', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM personal_notes WHERE user_id = ? ORDER BY completed ASC, created_at DESC')
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json({
    notes: rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      content: String(r.content),
      reminderAt: r.reminder_at ? String(r.reminder_at) : null,
      completed: Boolean(r.completed),
      createdAt: String(r.created_at),
    })),
  });
});

usersRouter.post('/me/notes', requireAuth, (req: AuthenticatedRequest, res) => {
  const { title, content = '', reminderAt = null } = req.body as Record<string, string | null>;
  if (!title || !String(title).trim()) {
    res.status(400).json({ error: 'El título de la nota es obligatorio.' });
    return;
  }
  const id = `note_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO personal_notes (id, user_id, title, content, reminder_at, completed, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
    id,
    req.userId!,
    String(title).trim().slice(0, 120),
    String(content || '').slice(0, 2000),
    reminderAt ? String(reminderAt) : null,
    now
  );
  res.status(201).json({
    note: { id, title: String(title).trim(), content: String(content || ''), reminderAt, completed: false, createdAt: now },
  });
});

usersRouter.patch('/me/notes/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const { completed, title, content } = req.body as { completed?: boolean; title?: string; content?: string };
  const existing = db.prepare('SELECT * FROM personal_notes WHERE id = ? AND user_id = ?').get(String(req.params.id), req.userId!) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Nota no encontrada.' });
    return;
  }
  db.prepare('UPDATE personal_notes SET completed = ?, title = ?, content = ? WHERE id = ?').run(
    completed !== undefined ? (completed ? 1 : 0) : Number(existing.completed),
    title !== undefined ? title.trim().slice(0, 120) : String(existing.title),
    content !== undefined ? content.slice(0, 2000) : String(existing.content),
    String(existing.id)
  );
  res.json({ ok: true });
});

usersRouter.delete('/me/notes/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('DELETE FROM personal_notes WHERE id = ? AND user_id = ?').run(String(req.params.id), req.userId!);
  res.json({ ok: true });
});

usersRouter.get('/me/auto-replies', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db.prepare('SELECT * FROM auto_replies WHERE user_id = ? ORDER BY created_at DESC').all(req.userId!) as Array<Record<string, unknown>>;
  res.json({
    rules: rows.map((r) => ({
      id: String(r.id),
      triggerKeyword: String(r.trigger_keyword),
      responseText: String(r.response_text),
      enabled: Boolean(r.enabled),
      createdAt: String(r.created_at),
    })),
  });
});

usersRouter.post('/me/auto-replies', requireAuth, (req: AuthenticatedRequest, res) => {
  const { triggerKeyword, responseText } = req.body as { triggerKeyword?: string; responseText?: string };
  if (!triggerKeyword?.trim() || !responseText?.trim()) {
    res.status(400).json({ error: 'Palabra clave y respuesta requeridas.' });
    return;
  }
  const id = `ar_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO auto_replies (id, user_id, trigger_keyword, response_text, enabled, created_at) VALUES (?, ?, ?, ?, 1, ?)').run(
    id,
    req.userId!,
    triggerKeyword.trim().slice(0, 60),
    responseText.trim().slice(0, 400),
    now
  );
  res.status(201).json({ rule: { id, triggerKeyword: triggerKeyword.trim(), responseText: responseText.trim(), enabled: true, createdAt: now } });
});

usersRouter.delete('/me/auto-replies/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('DELETE FROM auto_replies WHERE id = ? AND user_id = ?').run(String(req.params.id), req.userId!);
  res.json({ ok: true });
});

usersRouter.get('/me/stickers', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db.prepare('SELECT * FROM custom_stickers WHERE user_id = ? ORDER BY created_at DESC').all(req.userId!) as Array<Record<string, unknown>>;
  res.json({
    stickers: rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      imageUrl: String(r.image_url),
      createdAt: String(r.created_at),
    })),
  });
});

usersRouter.post('/me/stickers', requireAuth, (req: AuthenticatedRequest, res) => {
  const { name, imageUrl } = req.body as { name?: string; imageUrl?: string };
  const safeUrl = sanitizeSafeUrl(String(imageUrl || ''));
  if (!name?.trim() || !safeUrl) {
    res.status(400).json({ error: 'Nombre e imagen válida requeridos.' });
    return;
  }
  const id = `stk_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO custom_stickers (id, user_id, name, image_url, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    req.userId!,
    name.trim().slice(0, 40),
    safeUrl,
    now
  );
  res.status(201).json({ sticker: { id, name: name.trim(), imageUrl: safeUrl, createdAt: now } });
});

usersRouter.delete('/me/stickers/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare('DELETE FROM custom_stickers WHERE id = ? AND user_id = ?').run(String(req.params.id), req.userId!);
  res.json({ ok: true });
});

usersRouter.get('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
  const param = String(req.params.id);
  const row = db
    .prepare('SELECT * FROM users WHERE id = ? OR LOWER(username) = ? OR permanent_uid = ?')
    .get(param, param.toLowerCase(), param) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }
  const profile = rowToPublicUser(row, req.userId!, getOnlineUserIds());
  const shareUrl = `${req.protocol}://${req.get('host')}/?profile=${encodeURIComponent(profile.username)}`;
  const qrDataUrl = await QRCode.toDataURL(shareUrl, { width: 200, margin: 1 });
  res.json({ profile, shareUrl, qrDataUrl });
});
