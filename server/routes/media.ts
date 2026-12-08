import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { awardBadgeByCode, db, UPLOADS_DIR } from '../db';
import { type AuthenticatedRequest, requireAuth } from '../security';
import { classifyUploadedFile } from '../../src/utils/validators';

export const mediaRouter = Router();

const MAX_UPLOAD_MB = Number(process.env.NEXO_MAX_UPLOAD_MB || 25);
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

mediaRouter.post('/upload', requireAuth, (req: AuthenticatedRequest, res) => {
  const { filename, mimeType = 'application/octet-stream', base64Data, scopeType = 'profile', scopeId = 'general' } = req.body as {
    filename?: string;
    mimeType?: string;
    base64Data?: string;
    scopeType?: string;
    scopeId?: string;
  };

  if (!filename || !base64Data) {
    res.status(400).json({ error: 'Nombre de archivo y datos son obligatorios.' });
    return;
  }

  const cleanData = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buffer = Buffer.from(cleanData, 'base64');

  const check = classifyUploadedFile(filename, mimeType, buffer.length, MAX_UPLOAD_BYTES);
  if (!check.allowed || !check.category) {
    res.status(400).json({ error: check.reason || 'Archivo rechazado por seguridad.' });
    return;
  }

  const ext = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
  const storedName = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, storedName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Ruta de archivo inválida.' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const fileId = `file_${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO media_files (id, uploader_id, scope_type, scope_id, original_name, stored_name, mime_type, category, size_bytes, sha256, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(fileId, req.userId!, scopeType, scopeId, filename.slice(0, 140), storedName, mimeType, check.category, buffer.length, sha256, now);

  awardBadgeByCode(req.userId!, 'media_sharer');

  res.status(201).json({
    file: {
      id: fileId,
      uploaderId: req.userId!,
      scopeType,
      scopeId,
      originalName: filename.slice(0, 140),
      url: `/uploads/${storedName}`,
      mimeType,
      category: check.category,
      sizeBytes: buffer.length,
      sha256,
      createdAt: now,
    },
  });
});

mediaRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const category = String(req.query.category || '');
  const scopeId = String(req.query.scopeId || '');
  const q = String(req.query.q || '').trim().toLowerCase();

  // Only show files from scopes the user uploaded or is a member of
  const rows = db.prepare(`
    SELECT mf.*, u.display_name as uploader_name
    FROM media_files mf
    JOIN users u ON u.id = mf.uploader_id
    WHERE (
      mf.uploader_id = ?
      OR (mf.scope_type = 'conversation' AND mf.scope_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?))
      OR (mf.scope_type = 'channel' AND mf.scope_id IN (
        SELECT c.id FROM channels c JOIN server_members sm ON sm.server_id = c.server_id WHERE sm.user_id = ?
      ))
    )
    ORDER BY mf.created_at DESC
    LIMIT 200
  `).all(req.userId!, req.userId!, req.userId!) as Array<Record<string, unknown>>;

  const filtered = rows
    .filter((r) => (!category || category === 'all' || String(r.category) === category))
    .filter((r) => (!scopeId || String(r.scope_id) === scopeId))
    .filter((r) => (!q || String(r.original_name).toLowerCase().includes(q)))
    .map((r) => ({
      id: String(r.id),
      uploaderId: String(r.uploader_id),
      uploaderName: String(r.uploader_name),
      scopeType: String(r.scope_type),
      scopeId: String(r.scope_id),
      messageId: r.message_id ? String(r.message_id) : null,
      originalName: String(r.original_name),
      url: `/uploads/${String(r.stored_name)}`,
      mimeType: String(r.mime_type),
      category: String(r.category),
      sizeBytes: Number(r.size_bytes),
      sha256: String(r.sha256),
      createdAt: String(r.created_at),
    }));

  const totalBytes = filtered.reduce((acc, f) => acc + f.sizeBytes, 0);
  res.json({ files: filtered, totalBytes, maxUploadMb: MAX_UPLOAD_MB });
});
