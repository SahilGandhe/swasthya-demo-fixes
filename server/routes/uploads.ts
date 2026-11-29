import { Router } from 'express';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db.ts';
import { requireAuth, rateLimit, verifyPatientAccess, ALL_CATEGORIES, type AuthedRequest } from '../middleware/auth.ts';
import { enqueue, TMP_UPLOAD_DIR } from '../services/jobs.ts';
import { removeSessionFiles, sessionDir } from '../services/uploadProcessing.ts';
import { auditEvent } from '../services/auditChain.ts';

/**
 * Resumable, chunked uploads for large medical files (default limit 2 GiB per file).
 *
 *  1. POST   /api/uploads                  open a session (validates patient access, size, quota, disk)
 *  2. PUT    /api/uploads/:id/chunks/:n    send chunk n (raw bytes + X-Chunk-SHA256). Idempotent: safe to retry.
 *  3. GET    /api/uploads/:id              which chunks arrived (used to resume after a drop or reload)
 *  4. POST   /api/uploads/:id/complete     verify the tree hash, queue background processing (202)
 *  5. DELETE /api/uploads/:id              cancel and wipe the temporary chunks
 *
 * The server never holds more than one chunk in memory. Chunks are written to a private temp
 * directory, then streamed through type detection, scanning and AES-256-GCM encryption by a
 * background worker (services/uploadProcessing.ts). Nothing becomes a visible document until
 * every check passes.
 *
 * Storage note: chunks and encrypted output live on the server disk. Direct-to-object-storage
 * presigned multipart upload (S3/R2/GCS) needs an external bucket and is documented as a
 * configuration step in docs/LARGE_FILE_UPLOADS.md; the session/chunk protocol stays the same.
 */
const router = Router();

const MAX_BYTES = Number(process.env.MAX_UPLOAD_BYTES || 2 * 1024 ** 3);
const PATIENT_QUOTA = Number(process.env.PATIENT_QUOTA_BYTES || 10 * 1024 ** 3);
const DEFAULT_CHUNK = 8 * 1024 * 1024;
const MIN_CHUNK = 1024 * 1024;
const MAX_CHUNK = 16 * 1024 * 1024;
const MAX_ACTIVE = 5;
const SESSION_TTL_MS = 24 * 3600_000;

type Sess = {
  id: string; patient_id: string; user_id: string; filename: string; declared_mime: string; size_bytes: number;
  chunk_size: number; total_chunks: number; status: string; stage: string | null; error: string | null; document_id: string | null; expires_at: string;
};

function ownSession(req: AuthedRequest, res: express.Response): Sess | null {
  const s = db.prepare('SELECT * FROM upload_sessions WHERE id = ?').get(req.params.id) as Sess | undefined;
  // Same answer for "does not exist" and "belongs to someone else": no enumeration of other users' sessions.
  if (!s || s.user_id !== req.user!.id) { res.status(404).json({ error: 'Upload session not found.' }); return null; }
  return s;
}

function view(s: Sess) {
  const chunks = db.prepare('SELECT idx FROM upload_chunks WHERE session_id = ? ORDER BY idx').all(s.id) as Array<{ idx: number }>;
  return {
    id: s.id, status: s.status, stage: s.stage, error: s.error, document_id: s.document_id, filename: s.filename,
    size_bytes: s.size_bytes, chunk_size: s.chunk_size, total_chunks: s.total_chunks,
    received_chunks: chunks.map((c) => c.idx), expires_at: s.expires_at,
  };
}

router.post('/', requireAuth, rateLimit(30, 60_000), async (req: AuthedRequest, res) => {
  const b = (req.body || {}) as Record<string, unknown>;
  const str = (k: string, max: number) => (typeof b[k] === 'string' ? (b[k] as string).slice(0, max) : '');
  const patientId = str('patient_id', 100);
  const title = str('title', 200).trim();
  const category = str('category', 40);
  const filename = str('filename', 200).replace(/[\r\n\0]/g, ' ');
  const mime = str('mime', 100);
  const size = Number(b.size);
  if (!patientId || !title || !ALL_CATEGORIES.includes(category) || !filename) return res.status(400).json({ error: 'patient_id, title, category and filename are required.' });
  if (!Number.isInteger(size) || size < 1) return res.status(400).json({ error: 'A valid file size is required.' });
  if (size > MAX_BYTES) return res.status(413).json({ error: `Files are limited to ${(MAX_BYTES / 1024 ** 3).toFixed(1)} GB.` });
  const docDate = str('document_date', 10) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(docDate)) return res.status(400).json({ error: 'document_date must be YYYY-MM-DD.' });
  if (!/\.(pdf|png|jpe?g|txt|dcm)$/i.test(filename)) return res.status(415).json({ error: 'Unsupported file format. Upload PDF, PNG, JPG, TXT or DICOM.' });

  if (!db.prepare('SELECT id FROM patients WHERE id = ?').get(patientId)) return res.status(404).json({ error: 'Patient not found.' });
  const access = verifyPatientAccess(req.user!, patientId);
  const facilityUploader = req.user!.role === 'hospital_admin' || req.user!.role === 'lab_admin';
  if (!access.authorized && !facilityUploader) return res.status(403).json({ error: access.reason || 'Not authorized to upload records for this patient.' });

  const active = db.prepare("SELECT COUNT(*) AS n FROM upload_sessions WHERE user_id = ? AND status IN ('uploading','processing')").get(req.user!.id) as { n: number };
  if (active.n >= MAX_ACTIVE) return res.status(429).json({ error: `Too many uploads in progress (limit ${MAX_ACTIVE}). Finish or cancel one first.` });

  const used = db.prepare('SELECT COALESCE(SUM(file_size_bytes),0) AS n FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL').get(patientId) as { n: number };
  const inflight = db.prepare("SELECT COALESCE(SUM(size_bytes),0) AS n FROM upload_sessions WHERE patient_id = ? AND status IN ('uploading','processing')").get(patientId) as { n: number };
  if (Number(used.n) + Number(inflight.n) + size > PATIENT_QUOTA) return res.status(413).json({ error: 'Storage quota for this patient would be exceeded.' });

  try {
    const st = fs.statfsSync(TMP_UPLOAD_DIR);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < size * 1.2 + 256 * 1024 ** 2) return res.status(507).json({ error: 'The server does not have enough free storage for this file right now.' });
  } catch { /* statfs unsupported: skip the guard */ }

  let chunkSize = Number(b.chunk_size) || DEFAULT_CHUNK;
  chunkSize = Math.min(MAX_CHUNK, Math.max(MIN_CHUNK, chunkSize));
  const total = Math.ceil(size / chunkSize);
  const id = `upl-${crypto.randomUUID()}`;
  const now = new Date();
  db.prepare(`INSERT INTO upload_sessions (id, patient_id, user_id, filename, declared_mime, size_bytes, chunk_size, total_chunks, title, category, facility_name, document_date, notes, status, created_at, updated_at, expires_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'uploading',?,?,?)`)
    .run(id, patientId, req.user!.id, filename, mime, size, chunkSize, total, title, category, (str('facility_name', 200) || 'Patient Direct Upload'), docDate, str('notes', 20000),
      now.toISOString(), now.toISOString(), new Date(now.getTime() + SESSION_TTL_MS).toISOString());
  fs.mkdirSync(sessionDir(id), { recursive: true, mode: 0o700 });
  auditEvent({ actor: req.user!.id, action: 'UPLOAD_STARTED', subject: id, detail: `bytes=${size}`, ip: req.ip });
  res.status(201).json(view(db.prepare('SELECT * FROM upload_sessions WHERE id = ?').get(id) as Sess));
});

router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare("SELECT * FROM upload_sessions WHERE user_id = ? AND status IN ('uploading','processing') ORDER BY created_at DESC LIMIT 20").all(req.user!.id) as Sess[];
  res.json({ sessions: rows.map(view) });
});

router.get('/:id', requireAuth, (req: AuthedRequest, res) => {
  const s = ownSession(req, res);
  if (s) res.json(view(s));
});

router.put(
  '/:id/chunks/:n',
  requireAuth,
  rateLimit(2000, 60_000),
  express.raw({ type: 'application/octet-stream', limit: MAX_CHUNK + 1024 }),
  (req: AuthedRequest, res) => {
    const s = ownSession(req, res);
    if (!s) return;
    if (s.status !== 'uploading') return res.status(409).json({ error: `This upload is ${s.status}.` });
    if (new Date(s.expires_at).getTime() < Date.now()) return res.status(410).json({ error: 'This upload session expired. Start again.' });
    const n = Number(req.params.n);
    if (!Number.isInteger(n) || n < 0 || n >= s.total_chunks) return res.status(400).json({ error: 'Chunk index out of range.' });
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body)) return res.status(415).json({ error: 'Send the chunk as application/octet-stream.' });
    const expected = n === s.total_chunks - 1 ? s.size_bytes - s.chunk_size * (s.total_chunks - 1) : s.chunk_size;
    if (body.length !== expected) return res.status(400).json({ error: `Chunk ${n} must be exactly ${expected} bytes.` });
    const claimed = String(req.headers['x-chunk-sha256'] || '').toLowerCase();
    const actual = crypto.createHash('sha256').update(body).digest('hex');
    if (!/^[0-9a-f]{64}$/.test(claimed) || claimed !== actual) return res.status(422).json({ error: 'Chunk checksum mismatch. Resend this chunk.' });

    const dir = sessionDir(s.id);
    const tmp = path.join(dir, `${n}.part.tmp`);
    fs.writeFileSync(tmp, body, { mode: 0o600 });
    fs.renameSync(tmp, path.join(dir, `${n}.part`));
    db.prepare('INSERT OR REPLACE INTO upload_chunks (session_id, idx, size, sha256) VALUES (?,?,?,?)').run(s.id, n, body.length, actual);
    db.prepare('UPDATE upload_sessions SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), s.id);
    res.json({ ok: true, chunk: n, sha256: actual });
  }
);

router.post('/:id/complete', requireAuth, rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const s = ownSession(req, res);
  if (!s) return;
  if (s.status === 'processing' || s.status === 'ready') return res.status(202).json(view(s));
  if (s.status !== 'uploading') return res.status(409).json({ error: `This upload is ${s.status}.` });
  const rows = db.prepare('SELECT idx, sha256 FROM upload_chunks WHERE session_id = ? ORDER BY idx').all(s.id) as Array<{ idx: number; sha256: string }>;
  if (rows.length !== s.total_chunks || rows.some((r, i) => r.idx !== i)) {
    return res.status(409).json({ error: 'Some chunks are missing.', received_chunks: rows.map((r) => r.idx), total_chunks: s.total_chunks });
  }
  // Tree hash: SHA-256 over the concatenated raw chunk digests. The client computes the same value
  // incrementally, so a 2 GB file never has to be hashed in one piece in the browser.
  const tree = crypto.createHash('sha256');
  for (const r of rows) tree.update(Buffer.from(r.sha256, 'hex'));
  const expected = tree.digest('hex');
  const claimed = String((req.body as { tree_hash?: string })?.tree_hash || '').toLowerCase();
  if (claimed !== expected) return res.status(422).json({ error: 'Integrity check failed: the combined checksum does not match.' });
  db.prepare("UPDATE upload_sessions SET status='processing', stage='Queued', updated_at=? WHERE id=?").run(new Date().toISOString(), s.id);
  enqueue('process_upload', { session_id: s.id });
  res.status(202).json(view(db.prepare('SELECT * FROM upload_sessions WHERE id = ?').get(s.id) as Sess));
});

router.delete('/:id', requireAuth, (req: AuthedRequest, res) => {
  const s = ownSession(req, res);
  if (!s) return;
  if (s.status === 'processing') return res.status(409).json({ error: 'This upload is already being processed and cannot be cancelled.' });
  if (s.status === 'uploading') {
    db.prepare("UPDATE upload_sessions SET status='cancelled', updated_at=? WHERE id=?").run(new Date().toISOString(), s.id);
    removeSessionFiles(s.id);
    auditEvent({ actor: req.user!.id, action: 'UPLOAD_CANCELLED', subject: s.id, ip: req.ip });
  }
  res.json({ cancelled: true });
});

export default router;
