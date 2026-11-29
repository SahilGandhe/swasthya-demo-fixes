import { Router } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import bcrypt from 'bcryptjs';
import { db, UPLOAD_ROOT } from '../db.ts';
import { rateLimit } from '../middleware/auth.ts';
import { decryptFile } from '../services/documentCrypto.ts';
import { auditEvent } from '../services/auditChain.ts';
import { SERVABLE_MIME } from '../services/fileTypes.ts';

/** Public (no login) access to ONE document through a share link. See records.ts for creation. */
const router = Router();

type ShareRow = {
  id: string; document_id: string; patient_id: string; token_hash: string; expires_at: string; max_views: number;
  view_count: number; passcode_hash: string | null; revoked_at: string | null; label: string;
};

function findShare(req: import('express').Request): { share?: ShareRow; error?: { status: number; message: string } } {
  const secret = String(req.headers['x-share-token'] || '');
  if (secret.length < 32 || secret.length > 128) return { error: { status: 404, message: 'This link is not valid.' } };
  const hash = crypto.createHash('sha256').update(secret).digest('hex');
  const share = db.prepare('SELECT * FROM document_shares WHERE token_hash = ?').get(hash) as ShareRow | undefined;
  // One generic message for unknown, revoked and expired links so the response never confirms which tokens exist.
  if (!share || share.revoked_at || new Date(share.expires_at).getTime() < Date.now()) {
    return { error: { status: 404, message: 'This link is not valid, has expired, or was revoked.' } };
  }
  if (share.passcode_hash) {
    const pass = String(req.headers['x-share-passcode'] || '');
    if (!pass || !bcrypt.compareSync(pass, share.passcode_hash)) return { error: { status: 401, message: 'A passcode is required for this link.' } };
  }
  return { share };
}

router.get('/meta', rateLimit(30, 60_000), (req, res) => {
  const { share, error } = findShare(req);
  if (error) return res.status(error.status).json({ error: error.message, passcode_required: error.status === 401 });
  const doc = db.prepare('SELECT title, category, document_date, mime_type, facility_name FROM medical_documents WHERE id = ? AND deleted_at IS NULL').get(share!.document_id);
  if (!doc) return res.status(404).json({ error: 'This link is not valid.' });
  res.json({ document: doc, expires_at: share!.expires_at, views_left: share!.max_views - share!.view_count });
});

router.get('/content', rateLimit(30, 60_000), (req, res) => {
  const { share, error } = findShare(req);
  if (error) return res.status(error.status).json({ error: error.message });
  // Count the view atomically; the WHERE clause is what enforces the limit under concurrent requests.
  const upd = db.prepare(
    'UPDATE document_shares SET view_count = view_count + 1, last_viewed_at = ? WHERE id = ? AND view_count < max_views AND revoked_at IS NULL'
  ).run(new Date().toISOString(), share!.id);
  if (Number(upd.changes) === 0) return res.status(404).json({ error: 'This link has no views left.' });
  const doc = db.prepare('SELECT * FROM medical_documents WHERE id = ? AND deleted_at IS NULL').get(share!.document_id) as
    | { id: string; patient_id: string; storage_path: string; mime_type: string; title: string; enc_version: number; wrapped_dek: string | null; kek_id: string | null; file_size_bytes: number } | undefined;
  if (!doc) return res.status(404).json({ error: 'This link is not valid.' });
  db.prepare(
    `INSERT INTO access_logs (id, patient_id, actor_user_id, actor_name, actor_role, facility_name, action, purpose, records_accessed_json, ip_address, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(`log-${crypto.randomUUID()}`, doc.patient_id, (db.prepare('SELECT created_by_user_id FROM document_shares WHERE id = ?').get(share!.id) as { created_by_user_id: string }).created_by_user_id,
    'Share-link holder (not signed in)', 'share_link', 'External', 'VIEW_VIA_SHARE_LINK', share!.label || 'Share link', JSON.stringify([doc.id]), req.ip || '', new Date().toISOString());
  auditEvent({ action: 'SHARE_VIEWED', subject: doc.id, detail: `share=${share!.id}`, ip: req.ip });

  const resolved = path.resolve(doc.storage_path);
  if (!resolved.startsWith(path.resolve(UPLOAD_ROOT) + path.sep) || !fs.existsSync(resolved)) return res.status(404).json({ error: 'Document file is unavailable.' });
  const mime = SERVABLE_MIME.has(doc.mime_type) ? doc.mime_type : 'application/octet-stream';
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', mime === 'text/plain' ? 'text/plain; charset=utf-8' : mime);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', `inline; filename="${doc.title.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'document'}"`);
  if (doc.enc_version === 1 && doc.wrapped_dek && doc.kek_id) {
    res.setHeader('Content-Length', String(doc.file_size_bytes));
    const src = Readable.from(decryptFile(doc.id, resolved, doc.wrapped_dek, doc.kek_id));
    src.on('error', () => res.destroy());
    return src.pipe(res);
  }
  fs.createReadStream(resolved).pipe(res);
});

export default router;
