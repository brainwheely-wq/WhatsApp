import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db';
import type { SystemRole } from '../src/shared/types';

export const SESSION_COOKIE_NAME = 'nexo_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generatePermanentUid(): string {
  const num = crypto.randomInt(100000, 999999);
  return `NX-${num}`;
}

export function parseDeviceInfo(userAgent: string): { deviceName: string; osInfo: string } {
  const ua = userAgent || '';
  let osInfo = 'Escritorio';
  if (/Windows NT 10\.0|Windows NT 11\.0/i.test(ua)) osInfo = 'Windows 10/11';
  else if (/Windows/i.test(ua)) osInfo = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) osInfo = 'macOS';
  else if (/Linux/i.test(ua)) osInfo = 'Linux';
  else if (/Android/i.test(ua)) osInfo = 'Android';
  else if (/iPhone|iPad/i.test(ua)) osInfo = 'iOS';

  let browser = 'Cliente Web';
  if (/Electron/i.test(ua)) browser = 'Nexo Escritorio (.exe)';
  else if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chromium / Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return { deviceName: `${browser} (${osInfo})`, osInfo };
}

export function extractCookieToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const flags = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
  ];
  if (isSecure) {
    flags.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    flags.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', flags.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const flags = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isSecure) {
    flags.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    flags.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', flags.join('; '));
}

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userRole?: SystemRole;
  sessionId?: string;
}

export function resolveTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  return extractCookieToken(req.headers.cookie);
}

export function authenticateToken(token: string): { userId: string; sessionId: string; role: SystemRole } | null {
  const tokenHash = hashToken(token);
  const row = db.prepare(`
    SELECT s.id AS session_id, s.user_id, u.role, u.is_suspended
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as Record<string, unknown> | undefined;

  if (!row || Boolean(row.is_suspended)) return null;
  db.prepare('UPDATE sessions SET last_active_at = ? WHERE id = ?').run(new Date().toISOString(), String(row.session_id));

  return {
    userId: String(row.user_id),
    sessionId: String(row.session_id),
    role: (row.role as SystemRole) || 'user',
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = resolveTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Sesión no iniciada o expirada.' });
    return;
  }
  const auth = authenticateToken(token);
  if (!auth) {
    res.status(401).json({ error: 'Sesión inválida o cuenta suspendida.' });
    return;
  }
  req.userId = auth.userId;
  req.userRole = auth.role;
  req.sessionId = auth.sessionId;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.userRole || !['moderator', 'admin', 'superadmin'].includes(req.userRole)) {
    res.status(403).json({ error: 'Permisos administrativos requeridos.' });
    return;
  }
  next();
}

export function recordAuditLog(
  actorId: string,
  scopeType: 'system' | 'server',
  scopeId: string | null,
  action: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, scope_type, scope_id, action, target_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `log_${crypto.randomUUID()}`,
    actorId,
    scopeType,
    scopeId,
    action,
    targetId,
    JSON.stringify(details),
    new Date().toISOString()
  );
}
