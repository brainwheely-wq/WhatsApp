import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { db, UPLOADS_DIR } from './server/db';
import { attachWebSocketServer, getScopeMemberUserIds, sendToUsers } from './server/ws';
import { authRouter } from './server/routes/auth';
import { usersRouter } from './server/routes/users';
import { friendsRouter } from './server/routes/friends';
import { serversRouter } from './server/routes/servers';
import { conversationsRouter } from './server/routes/conversations';
import { hydrateMessage, messagesRouter } from './server/routes/messages';
import { mediaRouter } from './server/routes/media';
import { extrasRouter } from './server/routes/extras';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // Safe uploaded file serving
  app.get('/uploads/:filename', (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    const fullPath = path.resolve(UPLOADS_DIR, safeName);
    if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).end();
      return;
    }
    res.sendFile(fullPath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ error: 'Archivo no encontrado.' });
      }
    });
  });

  // REST API endpoints
  app.get('/api/health', (_req, res) => {
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      uptimeSeconds: Math.round(process.uptime()),
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/friends', friendsRouter);
  app.use('/api/servers', serversRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api', extrasRouter);

  // Vite dev middleware in development or static dist in production
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  attachWebSocketServer(server);

  // Background sweeper: deliver scheduled messages & remove expired ephemeral messages
  setInterval(() => {
    const now = new Date().toISOString();
    const due = db
      .prepare("SELECT * FROM messages WHERE status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= ?")
      .all(now) as Array<Record<string, unknown>>;

    for (const row of due) {
      db.prepare("UPDATE messages SET status = 'delivered', created_at = ? WHERE id = ?").run(now, String(row.id));
      const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(String(row.id)) as Record<string, unknown>;
      const members = getScopeMemberUserIds(String(row.scope_type), String(row.scope_id));
      sendToUsers(members, 'message:new', hydrateMessage(updated, String(row.sender_id)));
    }

    const expired = db
      .prepare('SELECT id, scope_type, scope_id FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ? AND deleted_at IS NULL')
      .all(now) as Array<{ id: string; scope_type: string; scope_id: string }>;

    for (const exp of expired) {
      db.prepare('DELETE FROM messages WHERE id = ?').run(exp.id);
      sendToUsers(getScopeMemberUserIds(exp.scope_type, exp.scope_id), 'message:deleted', {
        id: exp.id,
        scopeType: exp.scope_type,
        scopeId: exp.scope_id,
      });
    }
  }, 5000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Nexo server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Nexo server:', err);
  process.exit(1);
});
