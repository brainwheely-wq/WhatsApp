import crypto from 'node:crypto';
import { Router } from 'express';
import { db, parseJson, rowToPublicUser } from '../db';
import { type AuthenticatedRequest, requireAuth } from '../security';
import { createAndPushNotification, getOnlineUserIds, sendToUser } from '../ws';
import type { PrivacySettings } from '../../src/shared/types';
import { DEFAULT_PRIVACY } from '../db';

export const friendsRouter = Router();

friendsRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM friendships WHERE user_a = ? OR user_b = ? ORDER BY created_at DESC')
    .all(req.userId!, req.userId!) as Array<Record<string, unknown>>;

  const onlineIds = getOnlineUserIds();
  const list = rows
    .map((r) => {
      const otherId = String(r.user_a) === req.userId! ? String(r.user_b) : String(r.user_a);
      const otherRow = db.prepare('SELECT * FROM users WHERE id = ?').get(otherId) as Record<string, unknown> | undefined;
      if (!otherRow) return null;
      const isFavorite =
        String(r.user_a) === req.userId! ? Boolean(r.is_favorite_a) : Boolean(r.is_favorite_b);
      const status = String(r.status) as 'pending' | 'accepted' | 'blocked';
      const direction =
        status === 'accepted'
          ? 'mutual'
          : String(r.requester_id) === req.userId!
          ? 'outgoing'
          : 'incoming';
      return {
        id: String(r.id),
        user: rowToPublicUser(otherRow, req.userId!, onlineIds),
        status,
        direction,
        isFavorite,
        createdAt: String(r.created_at),
      };
    })
    .filter(Boolean);

  res.json({ friends: list });
});

friendsRouter.post('/request', requireAuth, (req: AuthenticatedRequest, res) => {
  const { targetUserId } = req.body as { targetUserId?: string };
  if (!targetUserId || targetUserId === req.userId) {
    res.status(400).json({ error: 'Usuario destino inválido.' });
    return;
  }

  const targetRow = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId) as Record<string, unknown> | undefined;
  if (!targetRow) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }

  const targetPrivacy = parseJson<PrivacySettings>(targetRow.privacy_json as string, DEFAULT_PRIVACY);
  if (targetPrivacy.whoCanAddFriend === 'nobody') {
    res.status(403).json({ error: 'Este usuario no acepta solicitudes de amistad.' });
    return;
  }

  const [userA, userB] = [req.userId!, targetUserId].sort();
  const existing = db.prepare('SELECT * FROM friendships WHERE user_a = ? AND user_b = ?').get(userA, userB) as Record<string, unknown> | undefined;

  if (existing) {
    if (existing.status === 'blocked') {
      res.status(403).json({ error: 'No se puede enviar la solicitud debido a un bloqueo.' });
      return;
    }
    if (existing.status === 'accepted') {
      res.status(409).json({ error: 'Ya son amigos.' });
      return;
    }
    if (existing.status === 'pending') {
      if (String(existing.requester_id) !== req.userId!) {
        db.prepare("UPDATE friendships SET status = 'accepted' WHERE id = ?").run(String(existing.id));
        sendToUser(targetUserId, 'friend:accepted', { userId: req.userId! });
        res.json({ status: 'accepted' });
        return;
      }
      res.status(409).json({ error: 'Ya existe una solicitud pendiente.' });
      return;
    }
  }

  const id = `fr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO friendships (id, user_a, user_b, status, requester_id, is_favorite_a, is_favorite_b, created_at)
    VALUES (?, ?, ?, 'pending', ?, 0, 0, ?)
  `).run(id, userA, userB, req.userId!, now);

  const me = db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(req.userId!) as {
    display_name: string;
    username: string;
  };
  createAndPushNotification(
    targetUserId,
    'friend_request',
    'Nueva solicitud de amistad',
    `${me.display_name} (@${me.username}) quiere conectarse contigo.`,
    'friends',
    req.userId!
  );
  sendToUser(targetUserId, 'friend:request', { fromUserId: req.userId! });
  res.status(201).json({ id, status: 'pending' });
});

friendsRouter.post('/:id/accept', requireAuth, (req: AuthenticatedRequest, res) => {
  const fr = db.prepare('SELECT * FROM friendships WHERE id = ?').get(String(req.params.id)) as Record<string, unknown> | undefined;
  if (!fr || (String(fr.user_a) !== req.userId! && String(fr.user_b) !== req.userId!)) {
    res.status(404).json({ error: 'Solicitud no encontrada.' });
    return;
  }
  if (String(fr.requester_id) === req.userId!) {
    res.status(400).json({ error: 'No puedes aceptar tu propia solicitud.' });
    return;
  }
  db.prepare("UPDATE friendships SET status = 'accepted' WHERE id = ?").run(String(fr.id));
  const otherId = String(fr.user_a) === req.userId! ? String(fr.user_b) : String(fr.user_a);
  sendToUser(otherId, 'friend:accepted', { userId: req.userId! });
  res.json({ ok: true });
});

friendsRouter.post('/:id/favorite', requireAuth, (req: AuthenticatedRequest, res) => {
  const fr = db.prepare('SELECT * FROM friendships WHERE id = ?').get(String(req.params.id)) as Record<string, unknown> | undefined;
  if (!fr || (String(fr.user_a) !== req.userId! && String(fr.user_b) !== req.userId!)) {
    res.status(404).json({ error: 'Contacto no encontrado.' });
    return;
  }
  if (String(fr.user_a) === req.userId!) {
    const next = Boolean(fr.is_favorite_a) ? 0 : 1;
    db.prepare('UPDATE friendships SET is_favorite_a = ? WHERE id = ?').run(next, String(fr.id));
    res.json({ isFavorite: Boolean(next) });
  } else {
    const next = Boolean(fr.is_favorite_b) ? 0 : 1;
    db.prepare('UPDATE friendships SET is_favorite_b = ? WHERE id = ?').run(next, String(fr.id));
    res.json({ isFavorite: Boolean(next) });
  }
});

friendsRouter.post('/block/:targetUserId', requireAuth, (req: AuthenticatedRequest, res) => {
  const targetUserId = String(req.params.targetUserId);
  if (targetUserId === req.userId!) {
    res.status(400).json({ error: 'No puedes bloquearte a ti mismo.' });
    return;
  }
  const [userA, userB] = [req.userId!, targetUserId].sort();
  const existing = db.prepare('SELECT id FROM friendships WHERE user_a = ? AND user_b = ?').get(userA, userB) as { id: string } | undefined;
  if (existing) {
    db.prepare("UPDATE friendships SET status = 'blocked', requester_id = ? WHERE id = ?").run(req.userId!, existing.id);
  } else {
    db.prepare(`
      INSERT INTO friendships (id, user_a, user_b, status, requester_id, is_favorite_a, is_favorite_b, created_at)
      VALUES (?, ?, ?, 'blocked', ?, 0, 0, ?)
    `).run(`fr_${crypto.randomUUID()}`, userA, userB, req.userId!, new Date().toISOString());
  }
  res.json({ ok: true });
});

friendsRouter.delete('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const fr = db.prepare('SELECT * FROM friendships WHERE id = ?').get(String(req.params.id)) as Record<string, unknown> | undefined;
  if (!fr || (String(fr.user_a) !== req.userId! && String(fr.user_b) !== req.userId!)) {
    res.status(404).json({ error: 'Relación no encontrada.' });
    return;
  }
  db.prepare('DELETE FROM friendships WHERE id = ?').run(String(fr.id));
  const otherId = String(fr.user_a) === req.userId! ? String(fr.user_b) : String(fr.user_a);
  sendToUser(otherId, 'friend:removed', { userId: req.userId! });
  res.json({ ok: true });
});
