import crypto from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import { awardBadgeByCode, db, rowToUserProfile } from '../db';
import {
  type AuthenticatedRequest,
  authenticateToken,
  clearSessionCookie,
  generatePermanentUid,
  hashPassword,
  hashToken,
  parseDeviceInfo,
  recordAuditLog,
  requireAuth,
  resolveTokenFromRequest,
  setSessionCookie,
  verifyPassword,
} from '../security';
import { createAndPushNotification, getOnlineUserIds, revokeSessionSocket } from '../ws';
import {
  isValidEmail,
  isValidPhone,
  normalizeUsername,
  validatePasswordStrength,
  validateUsername,
} from '../../src/utils/validators';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from '../../src/utils/totp';

export const authRouter = Router();

function createSessionForUser(userId: string, req: AuthenticatedRequest, res: import('express').Response) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const sessionId = `ses_${crypto.randomUUID()}`;
  const ua = String(req.headers['user-agent'] || 'Nexo Desktop');
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1').split(',')[0].trim();
  const { deviceName, osInfo } = parseDeviceInfo(ua);
  const now = new Date().toISOString();

  // Check if this OS/IP was never seen before for this user -> suspicious login alert
  const prevSessions = db.prepare('SELECT os_info, ip_address FROM sessions WHERE user_id = ?').all(userId) as Array<{
    os_info: string;
    ip_address: string;
  }>;
  const isSuspicious =
    prevSessions.length > 0 && !prevSessions.some((s) => s.os_info === osInfo && s.ip_address === ip) ? 1 : 0;

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_name, os_info, ip_address, user_agent, is_suspicious, last_active_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, userId, tokenHash, deviceName, osInfo, ip, ua, isSuspicious, now, now);

  if (isSuspicious) {
    createAndPushNotification(
      userId,
      'security',
      'Nuevo inicio de sesión detectado',
      `Se inició sesión desde ${deviceName} (${ip}). Si no fuiste tú, cierra esa sesión en Ajustes.`,
      'settings',
      'security'
    );
  }

  setSessionCookie(req, res, token);
  return { token, sessionId };
}

authRouter.get('/bootstrap-status', (_req, res) => {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  res.json({ hasUsers: row.cnt > 0 });
});

authRouter.get('/session', (req, res) => {
  const token = resolveTokenFromRequest(req);
  if (!token) {
    res.json({ user: null });
    return;
  }
  const auth = authenticateToken(token);
  if (!auth) {
    res.json({ user: null });
    return;
  }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(auth.userId) as Record<string, unknown> | undefined;
  res.json({ user: row ? rowToUserProfile(row, getOnlineUserIds()) : null });
});

authRouter.post('/register', (req, res) => {
  const {
    method = 'email',
    email,
    phone,
    googleEmail,
    username,
    displayName,
    fullName = '',
    password,
  } = req.body as Record<string, string>;

  const uCheck = validateUsername(String(username || ''));
  if (!uCheck.valid) {
    res.status(400).json({ error: uCheck.reason });
    return;
  }
  const cleanUsername = normalizeUsername(String(username));

  const pCheck = validatePasswordStrength(String(password || ''));
  if (!pCheck.valid) {
    res.status(400).json({ error: pCheck.reason });
    return;
  }

  let cleanEmail: string | null = null;
  let cleanPhone: string | null = null;
  let googleSub: string | null = null;
  let emailVerified = 0;

  if (method === 'email') {
    if (!email || !isValidEmail(email)) {
      res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
      return;
    }
    cleanEmail = email.trim().toLowerCase();
  } else if (method === 'phone') {
    if (!phone || !isValidPhone(phone)) {
      res.status(400).json({ error: 'Ingresa un número telefónico válido con código de país (ej. +525512345678).' });
      return;
    }
    cleanPhone = phone.replace(/[\s()-]/g, '');
  } else if (method === 'google') {
    if (!googleEmail || !isValidEmail(googleEmail)) {
      res.status(400).json({ error: 'Ingresa tu correo de Google válido.' });
      return;
    }
    cleanEmail = googleEmail.trim().toLowerCase();
    googleSub = `google_${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 16)}`;
    emailVerified = 1;
  } else {
    res.status(400).json({ error: 'Método de registro no compatible.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?) OR (phone IS NOT NULL AND phone = ?)')
    .get(cleanUsername, cleanEmail, cleanPhone);
  if (existing) {
    res.status(409).json({ error: 'Ya existe una cuenta con ese usuario, correo o teléfono.' });
    return;
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  const isFirstUser = countRow.cnt === 0;

  const userId = `usr_${crypto.randomUUID()}`;
  let permanentUid = generatePermanentUid();
  while (db.prepare('SELECT id FROM users WHERE permanent_uid = ?').get(permanentUid)) {
    permanentUid = generatePermanentUid();
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(String(password));
  const cleanDisplayName = String(displayName || cleanUsername).trim().slice(0, 48) || cleanUsername;

  db.prepare(`
    INSERT INTO users (
      id, permanent_uid, username, email, phone, google_sub, password_hash,
      full_name, display_name, email_verified, role, is_verified, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    permanentUid,
    cleanUsername,
    cleanEmail,
    cleanPhone,
    googleSub,
    passwordHash,
    String(fullName || '').trim().slice(0, 80),
    cleanDisplayName,
    emailVerified,
    isFirstUser ? 'superadmin' : 'user',
    isFirstUser ? 1 : 0,
    now
  );

  if (isFirstUser) {
    awardBadgeByCode(userId, 'founder');
    awardBadgeByCode(userId, 'admin');
    awardBadgeByCode(userId, 'verified');
    recordAuditLog(userId, 'system', null, 'bootstrap_superadmin', userId, { username: cleanUsername });
  }

  const { token, sessionId } = createSessionForUser(userId, req as AuthenticatedRequest, res);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  res.status(201).json({
    token,
    sessionId,
    user: rowToUserProfile(row, getOnlineUserIds()),
  });
});

authRouter.post('/login', (req, res) => {
  const { identifier, password, totpCode } = req.body as Record<string, string>;
  const ident = String(identifier || '').trim().toLowerCase();
  if (!ident || !password) {
    res.status(400).json({ error: 'Ingresa tu usuario/correo/teléfono y contraseña.' });
    return;
  }

  const cleanedPhone = ident.replace(/[\s()-]/g, '');
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? OR phone = ?')
    .get(ident, ident, cleanedPhone) as Record<string, unknown> | undefined;

  if (!row || !verifyPassword(String(password), String(row.password_hash))) {
    res.status(401).json({ error: 'Credenciales incorrectas.' });
    return;
  }

  if (Boolean(row.is_suspended)) {
    res.status(403).json({
      error: `Cuenta suspendida: ${String(row.suspended_reason || 'Contacta con administración.')}`,
    });
    return;
  }

  if (Boolean(row.totp_enabled) && row.totp_secret) {
    if (!totpCode) {
      res.status(200).json({ requires2FA: true });
      return;
    }
    const ok = verifyTotpCode(String(row.totp_secret), String(totpCode));
    if (!ok) {
      res.status(401).json({ error: 'Código de autenticación en dos pasos (2FA) incorrecto.' });
      return;
    }
  }

  const { token, sessionId } = createSessionForUser(String(row.id), req as AuthenticatedRequest, res);
  res.json({
    token,
    sessionId,
    user: rowToUserProfile(row, getOnlineUserIds()),
  });
});

authRouter.post('/logout', (req, res) => {
  const token = resolveTokenFromRequest(req);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.post('/request-code', (req, res) => {
  const { target, purpose } = req.body as { target?: string; purpose?: 'email_verify' | 'phone_verify' | 'password_reset' };
  const cleanTarget = String(target || '').trim().toLowerCase();
  if (!cleanTarget || !purpose) {
    res.status(400).json({ error: 'Destino y propósito requeridos.' });
    return;
  }

  const row = db
    .prepare('SELECT id, email, phone FROM users WHERE LOWER(email) = ? OR phone = ? OR LOWER(username) = ?')
    .get(cleanTarget, cleanTarget.replace(/[\s()-]/g, ''), cleanTarget) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'No encontramos ninguna cuenta asociada a ese dato.' });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashToken(code);
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

  db.prepare(`
    INSERT INTO verification_codes (id, user_id, target, purpose, code_hash, expires_at, used, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(`vc_${crypto.randomUUID()}`, String(row.id), cleanTarget, purpose, codeHash, expiresAt, new Date().toISOString());

  // Push notification inside app if active, and return delivery receipt with preview code for local desktop testing when SMTP/SMS gateway env vars aren't configured
  createAndPushNotification(
    String(row.id),
    'security',
    'Código de verificación generado',
    `Tu código de seguridad (${purpose}) vence en 15 minutos.`,
    'settings',
    'security'
  );

  const hasExternalGateway = Boolean(process.env.SMTP_HOST || process.env.SMS_API_KEY);
  res.json({
    ok: true,
    expiresAt,
    deliveryMode: hasExternalGateway ? 'external' : 'local_preview',
    previewCode: hasExternalGateway ? undefined : code,
  });
});

authRouter.post('/verify-code', requireAuth, (req: AuthenticatedRequest, res) => {
  const { purpose, code } = req.body as { purpose?: 'email_verify' | 'phone_verify'; code?: string };
  if (!purpose || !code) {
    res.status(400).json({ error: 'Código y tipo de verificación requeridos.' });
    return;
  }
  const codeHash = hashToken(String(code).trim());
  const row = db.prepare(`
    SELECT * FROM verification_codes
    WHERE user_id = ? AND purpose = ? AND code_hash = ? AND used = 0
    ORDER BY created_at DESC LIMIT 1
  `).get(req.userId!, purpose, codeHash) as Record<string, unknown> | undefined;

  if (!row || Date.parse(String(row.expires_at)) < Date.now()) {
    res.status(400).json({ error: 'Código inválido o expirado.' });
    return;
  }

  db.prepare('UPDATE verification_codes SET used = 1 WHERE id = ?').run(String(row.id));
  if (purpose === 'email_verify') {
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(req.userId!);
  } else if (purpose === 'phone_verify') {
    db.prepare('UPDATE users SET phone_verified = 1 WHERE id = ?').run(req.userId!);
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
  res.json({ user: rowToUserProfile(user, getOnlineUserIds()) });
});

authRouter.post('/reset-password', (req, res) => {
  const { target, code, newPassword } = req.body as { target?: string; code?: string; newPassword?: string };
  const pCheck = validatePasswordStrength(String(newPassword || ''));
  if (!pCheck.valid) {
    res.status(400).json({ error: pCheck.reason });
    return;
  }
  const cleanTarget = String(target || '').trim().toLowerCase();
  const codeHash = hashToken(String(code || '').trim());

  const user = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR phone = ? OR LOWER(username) = ?')
    .get(cleanTarget, cleanTarget.replace(/[\s()-]/g, ''), cleanTarget) as { id: string } | undefined;
  if (!user) {
    res.status(404).json({ error: 'Cuenta no encontrada.' });
    return;
  }

  const vc = db.prepare(`
    SELECT * FROM verification_codes
    WHERE user_id = ? AND purpose = 'password_reset' AND code_hash = ? AND used = 0
    ORDER BY created_at DESC LIMIT 1
  `).get(user.id, codeHash) as Record<string, unknown> | undefined;

  if (!vc || Date.parse(String(vc.expires_at)) < Date.now()) {
    res.status(400).json({ error: 'Código de recuperación inválido o expirado.' });
    return;
  }

  db.prepare('UPDATE verification_codes SET used = 1 WHERE id = ?').run(String(vc.id));
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), user.id);
  // Revoke all active sessions on password reset
  const sessions = db.prepare('SELECT id FROM sessions WHERE user_id = ?').all(user.id) as Array<{ id: string }>;
  for (const s of sessions) revokeSessionSocket(s.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);

  res.json({ ok: true });
});

authRouter.post('/2fa/setup', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = db.prepare('SELECT username, email FROM users WHERE id = ?').get(req.userId!) as {
    username: string;
    email: string | null;
  };
  const secret = generateTotpSecret();
  db.prepare('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(secret, req.userId!);
  const otpauthUrl = buildOtpAuthUri(user.email || user.username, secret, 'Nexo');
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 });
  res.json({ secret, otpauthUrl, qrDataUrl });
});

authRouter.post('/2fa/verify', requireAuth, (req: AuthenticatedRequest, res) => {
  const { code } = req.body as { code?: string };
  const row = db.prepare('SELECT totp_secret FROM users WHERE id = ?').get(req.userId!) as { totp_secret: string | null };
  if (!row?.totp_secret) {
    res.status(400).json({ error: 'Primero genera la clave secreta 2FA.' });
    return;
  }
  if (!verifyTotpCode(row.totp_secret, String(code || ''))) {
    res.status(400).json({ error: 'El código de 6 dígitos no coincide.' });
    return;
  }
  db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(req.userId!);
  awardBadgeByCode(req.userId!, 'security_guardian');
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
  res.json({ user: rowToUserProfile(updated, getOnlineUserIds()) });
});

authRouter.post('/2fa/disable', requireAuth, (req: AuthenticatedRequest, res) => {
  const { password } = req.body as { password?: string };
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.userId!) as { password_hash: string };
  if (!password || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Contraseña incorrecta.' });
    return;
  }
  db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(req.userId!);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
  res.json({ user: rowToUserProfile(updated, getOnlineUserIds()) });
});

authRouter.get('/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare('SELECT id, device_name, os_info, ip_address, user_agent, is_suspicious, last_active_at, created_at FROM sessions WHERE user_id = ? ORDER BY last_active_at DESC')
    .all(req.userId!) as Array<Record<string, unknown>>;

  res.json({
    sessions: rows.map((r) => ({
      id: String(r.id),
      deviceName: String(r.device_name),
      osInfo: String(r.os_info),
      ipAddress: String(r.ip_address),
      userAgent: String(r.user_agent),
      isSuspicious: Boolean(r.is_suspicious),
      isCurrent: String(r.id) === req.sessionId,
      lastActiveAt: String(r.last_active_at),
      createdAt: String(r.created_at),
    })),
  });
});

authRouter.delete('/sessions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetId = String(req.params.id);
  const existing = db.prepare('SELECT id FROM sessions WHERE id = ? AND user_id = ?').get(targetId, req.userId!);
  if (!existing) {
    res.status(404).json({ error: 'Sesión no encontrada.' });
    return;
  }
  revokeSessionSocket(targetId);
  db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(targetId, req.userId!);
  res.json({ ok: true });
});

authRouter.delete('/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
  const others = db
    .prepare('SELECT id FROM sessions WHERE user_id = ? AND id != ?')
    .all(req.userId!, req.sessionId!) as Array<{ id: string }>;
  for (const s of others) revokeSessionSocket(s.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.userId!, req.sessionId!);
  res.json({ ok: true, revokedCount: others.length });
});
