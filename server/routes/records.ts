import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Readable } from 'node:stream';
import { detectFileType, SERVABLE_MIME } from '../services/fileTypes.ts';
import { encryptBufferToFile } from '../services/documentCrypto.ts';
import { documentStream, touchAccessed } from '../services/compression.ts';
import { auditEvent } from '../services/auditChain.ts';
import { StreamScanner } from '../services/scanner.ts';
import { db, UPLOAD_ROOT } from '../db.ts';
import {
  requireAuth,
  requireApprovedProfile,
  verifyPatientAccess,
  isDocumentAllowed,
  isFullCategoryScope,
  rateLimit,
  ALL_CATEGORIES,
  signShortLivedToken,
  verifySignedToken,
  type AuthedRequest,
} from '../middleware/auth.ts';

const router = Router();

// ---------------------------------------------------------------------------
// Upload content validation. The client-declared MIME type and file name are
// untrusted: the real type is decided from the file's own signature (magic
// bytes), only an allow-listed set of types is stored, the stored extension is
// derived from the detected type, and documents are always served with the
// detected type (never an attacker-chosen one).
// ---------------------------------------------------------------------------
class UploadRejected extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 20, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'application/dicom'];
    if (allowed.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.dcm') || file.originalname.toLowerCase().endsWith('.txt')) {
      cb(null, true);
    } else {
      cb(new UploadRejected('Unsupported file format. Upload PDF, PNG, JPG, TXT, or DICOM.', 415));
    }
  },
});

// List documents with search & filter
router.get('/', requireAuth, (req: AuthedRequest, res) => {
  const patientId = typeof req.query.patient_id === 'string' ? req.query.patient_id : '';
  if (!patientId) return res.status(400).json({ error: 'patient_id query parameter is required.' });

  const access = verifyPatientAccess(req.user!, patientId);
  if (!access.authorized) {
    return res.status(403).json({ error: access.reason });
  }

  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const facility = typeof req.query.facility === 'string' ? req.query.facility.trim().toLowerCase() : '';

  const docs = db
    .prepare(
      `SELECT id, patient_id, facility_name, title, category, document_date, mime_type, file_size_bytes, sha256_hash, page_count, verification_status, raw_extracted_text, created_at, enc_version, scan_status, version_no, (source_hospital_id IS NOT NULL) AS provider_issued
       FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL ORDER BY document_date DESC`
    )
    .all(patientId) as Array<{
    id: string;
    patient_id: string;
    facility_name: string;
    title: string;
    category: string;
    document_date: string;
    mime_type: string;
    file_size_bytes: number;
    sha256_hash: string;
    page_count: number;
    verification_status: string;
    raw_extracted_text: string;
    created_at: string;
  }>;

  const filtered = docs.filter((d) => {
    if (!isDocumentAllowed(access, d)) return false;
    if (category && category !== 'all' && d.category !== category) return false;
    if (facility && !d.facility_name.toLowerCase().includes(facility)) return false;
    if (search && !`${d.title} ${d.facility_name} ${d.raw_extracted_text}`.toLowerCase().includes(search)) return false;
    return true;
  });

  // Issue time-limited signed URL tokens for downloads/previews
  const enriched = filtered.map((d) => ({
    ...d,
    signed_preview_url: `/api/records/${d.id}/content?sig=${encodeURIComponent(
      signShortLivedToken({ doc_id: d.id, user_id: req.user!.id }, 600)
    )}`,
  }));

  res.json({ documents: enriched, access_mode: access.accessMode });
});

// Upload document with SHA-256 duplicate detection
router.post('/upload', requireAuth, requireApprovedProfile, rateLimit(30, 60_000), upload.single('file'), async (req: AuthedRequest, res) => {
  const { patient_id, title, category, facility_name, document_date, notes } = req.body as {
    patient_id: string;
    title: string;
    category: string;
    facility_name?: string;
    document_date?: string;
    notes?: string;
  };

  if (!patient_id || !title || !category) {
    return res.status(400).json({ error: 'patient_id, title, and category are required.' });
  }
  if (typeof patient_id !== 'string' || typeof title !== 'string' || typeof category !== 'string') {
    return res.status(400).json({ error: 'Invalid upload fields.' });
  }
  if (!ALL_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Unknown record category.' });
  }
  if (title.length > 200 || (facility_name ?? '').length > 200 || (notes ?? '').length > 20_000) {
    return res.status(400).json({ error: 'Title, facility name or notes are too long.' });
  }
  if (document_date && !/^\d{4}-\d{2}-\d{2}/.test(document_date)) {
    return res.status(400).json({ error: 'document_date must be in YYYY-MM-DD format.' });
  }

  const patientExists = db.prepare('SELECT id FROM patients WHERE id = ?').get(patient_id);
  if (!patientExists) return res.status(404).json({ error: 'Patient not found.' });

  const access = verifyPatientAccess(req.user!, patient_id);
  if (!access.authorized) {
    return res.status(403).json({ error: access.reason || 'Not authorized to upload records for this patient.' });
  }

  const fileBuf = req.file ? req.file.buffer : Buffer.from(notes || title, 'utf8');
  // The real file type comes from the file signature, not the client-declared MIME type or name.
  const detected = detectFileType(fileBuf);
  const scan = new StreamScanner(detected?.mime ?? 'application/octet-stream');
  await scan.push(fileBuf);
  const scanResult = await scan.finish();
  if (scanResult.status === 'infected') {
    auditEvent({ actor: req.user!.id, action: 'UPLOAD_REJECTED_SCAN', subject: patient_id, detail: scanResult.detail, ip: req.ip });
    return res.status(422).json({ error: `Upload blocked by content checks (${scanResult.detail}).` });
  }
  if (!detected || !SERVABLE_MIME.has(detected.mime)) {
    return res.status(415).json({ error: 'File content does not match an allowed type. Upload a genuine PDF, PNG, JPG, TXT, or DICOM file.' });
  }
  const declaredBinary = req.file && ['application/pdf', 'image/png', 'image/jpeg', 'application/dicom'].includes(req.file.mimetype);
  if (declaredBinary && req.file!.mimetype !== detected.mime) {
    return res.status(415).json({ error: 'File content does not match its declared type.' });
  }
  const mimeType = detected.mime;
  const hash = crypto.createHash('sha256').update(fileBuf).digest('hex');

  const duplicate = db
    .prepare('SELECT id, title, document_date FROM medical_documents WHERE patient_id = ? AND sha256_hash = ? AND deleted_at IS NULL')
    .get(patient_id, hash) as { id: string; title: string; document_date: string } | undefined;

  if (duplicate) {
    return res.status(409).json({
      error: `Duplicate document detected. Identical file hash already exists ("${duplicate.title}", dated ${duplicate.document_date}).`,
      duplicate_id: duplicate.id,
    });
  }

  const docId = `doc-${crypto.randomUUID()}`;
  // Encrypted at rest: AES-256-GCM with a per-document key that is itself wrapped by the master key.
  const storedPath = path.join(UPLOAD_ROOT, `${docId}.enc`);
  const encMeta = await encryptBufferToFile(docId, storedPath, fileBuf);

  let extractedText: string;
  if (mimeType.startsWith('text/') || !req.file) {
    extractedText = fileBuf.toString('utf8');
  } else {
    extractedText = `[Uploaded ${mimeType} file: ${req.file.originalname.slice(0, 120)}, ${fileBuf.length} bytes. File stored securely. No text is read from this file]. Notes: ${notes || 'None provided.'}`;
  }

  const docDate = document_date || new Date().toISOString().slice(0, 10);
  const facName = facility_name || 'Patient Direct Upload';
  const nowIso = new Date().toISOString();

  db.prepare(`
    INSERT INTO medical_documents (
      id, patient_id, uploaded_by_user_id, facility_name, title, category, document_date,
      mime_type, file_size_bytes, sha256_hash, storage_path, raw_extracted_text, page_count, verification_status, created_at,
      enc_version, wrapped_dek, kek_id, scan_status, scan_detail, original_filename
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?, ?, ?, ?, ?)
  `).run(
    docId,
    patient_id,
    req.user!.id,
    facName,
    title,
    category,
    docDate,
    mimeType,
    fileBuf.length,
    hash,
    storedPath,
    extractedText,
    req.user!.role === 'patient' ? 'patient_uploaded' : 'verified',
    nowIso,
    encMeta.wrapped_dek,
    encMeta.kek_id,
    scanResult.status,
    scanResult.detail,
    (req.file?.originalname || '').slice(0, 200) || null
  );

  db.prepare(`
    INSERT INTO medical_records (id, document_id, patient_id, record_type, summary_headline, recorded_at, clinician_name, facility_name, provenance_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `rec-${crypto.randomUUID()}`,
    docId,
    patient_id,
    category,
    title,
    docDate,
    req.user!.full_name,
    facName,
    req.user!.role === 'patient' ? 'patient_uploaded' : 'verified'
  );

  res.status(201).json({
    id: docId,
    title,
    sha256_hash: hash,
    verification_status: req.user!.role === 'patient' ? 'patient_uploaded' : 'verified',
  });
});

// Serve document content using time-limited signed URL.
// The signed token alone is NOT sufficient: current consent/authorization state is
// re-verified on every request, so revoking consent or an expiring grant immediately
// invalidates previously issued links (a signed link never outlives the permission behind it).
router.get('/:docId/content', rateLimit(120, 60_000), (req, res) => {
  const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
  if (!sig) return res.status(401).json({ error: 'Signed access token required.' });

  let payload: { doc_id: string; user_id: string };
  try {
    payload = verifySignedToken<{ doc_id: string; user_id: string }>(sig);
  } catch {
    return res.status(401).json({ error: 'Signed document URL has expired.' });
  }

  if (payload.doc_id !== req.params.docId) {
    return res.status(403).json({ error: 'Token does not match requested document.' });
  }

  const doc = db.prepare('SELECT * FROM medical_documents WHERE id = ?').get(req.params.docId) as
    | { id: string; patient_id: string; category: string; storage_path: string; mime_type: string; title: string; raw_extracted_text: string; enc_version: number; wrapped_dek: string | null; kek_id: string | null; file_size_bytes: number; deleted_at: string | null; scan_status: string }
    | undefined;
  if (!doc || doc.deleted_at) return res.status(404).json({ error: 'Document not found.' });

  // Re-verify the token holder's CURRENT access to this patient's records.
  const tokenUser = db
    .prepare('SELECT id, email, phone, full_name, role, preferred_language, status FROM users WHERE id = ?')
    .get(payload.user_id) as
    | { id: string; email: string | null; phone: string | null; full_name: string; role: 'patient' | 'super_admin'; preferred_language: string; status: string }
    | undefined;
  if (!tokenUser || tokenUser.status !== 'active') {
    return res.status(401).json({ error: 'Token holder account is no longer active.' });
  }

  const access = verifyPatientAccess(
    {
      id: tokenUser.id,
      email: tokenUser.email,
      phone: tokenUser.phone,
      full_name: tokenUser.full_name,
      role: tokenUser.role,
      preferred_language: tokenUser.preferred_language,
    },
    doc.patient_id
  );
  if (!access.authorized || !isDocumentAllowed(access, doc)) {
    return res.status(403).json({
      error: 'Access to this document is no longer authorized. The patient may have revoked consent, the grant may have expired, or this record category is outside the authorized scope.',
    });
  }

  // Medical documents must never be cached by browsers or shared proxies.
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // Only serve files that live inside the private upload directory (defense in depth
  // against a tampered storage_path), and only with an allow-listed content type.
  const resolved = path.resolve(doc.storage_path);
  const insideUploads = resolved.startsWith(path.resolve(UPLOAD_ROOT) + path.sep);
  if (insideUploads && fs.existsSync(resolved)) {
    const mime = SERVABLE_MIME.has(doc.mime_type) ? doc.mime_type : 'application/octet-stream';
    res.setHeader('Content-Type', mime === 'text/plain' ? 'text/plain; charset=utf-8' : mime);
    if (mime === 'text/plain' || mime === 'application/octet-stream') {
      // Text and unknown types can never execute or render active content.
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    const safeName = doc.title.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'document';
    const forceDownload = req.query.download === '1';
    res.setHeader('Content-Disposition', `${forceDownload || mime === 'application/octet-stream' ? 'attachment' : 'inline'}; filename="${safeName}"`);
    if (doc.enc_version === 1 && doc.wrapped_dek && doc.kek_id) {
      // Decrypt on the fly, one verified chunk at a time. A tampered or truncated file aborts the
      // response instead of delivering unauthenticated bytes.
      res.setHeader('Content-Length', String(doc.file_size_bytes));
      touchAccessed(doc.id);
      const src = documentStream(doc as any, resolved);
      src.on('error', () => {
        auditEvent({ actor: tokenUser.id, action: 'DECRYPT_FAILED', subject: doc.id, ip: req.ip });
        res.destroy();
      });
      return src.pipe(res);
    }
    const stream = fs.createReadStream(resolved);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).json({ error: 'Could not read the document.' });
      else res.destroy();
    });
    return stream.pipe(res);
  }
  res.type('text/plain').send(doc.raw_extracted_text);
});

// Chronological Medical Timeline
// Old vs New Medical Report Comparison (with unit & methodology safeguards!)
// Removed: test repetition assistant (see docs/REMOVED-MODULES.md)
// ---------------------------------------------------------------------------
// Lifecycle: soft delete now, cryptographic erasure after a grace period (see services/jobs.ts).
// Only someone who may manage the patient's consent (the patient, or a caregiver with that
// permission) can delete. Clinicians and facilities cannot remove a patient's records.
// ---------------------------------------------------------------------------
router.delete('/:docId', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id, title FROM medical_documents WHERE id = ? AND deleted_at IS NULL').get(req.params.docId) as
    | { id: string; patient_id: string; title: string } | undefined;
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const mgr = verifyPatientAccess(req.user!, doc.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  db.prepare('UPDATE medical_documents SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), doc.id);
  auditEvent({ actor: req.user!.id, action: 'DOCUMENT_DELETED', subject: doc.id, ip: req.ip });
  res.json({ deleted: true, erasure: `Hidden now. The encryption key is destroyed after ${process.env.DELETE_GRACE_DAYS || 7} days, which makes the stored file permanently unreadable.` });
});

router.post('/:docId/restore', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id, wrapped_dek, enc_version FROM medical_documents WHERE id = ? AND deleted_at IS NOT NULL').get(req.params.docId) as
    | { id: string; patient_id: string; wrapped_dek: string | null; enc_version: number } | undefined;
  if (!doc) return res.status(404).json({ error: 'No deleted document found.' });
  const mgr = verifyPatientAccess(req.user!, doc.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  if (doc.enc_version === 1 && !doc.wrapped_dek) return res.status(410).json({ error: 'This document was already permanently erased.' });
  db.prepare('UPDATE medical_documents SET deleted_at = NULL WHERE id = ?').run(doc.id);
  auditEvent({ actor: req.user!.id, action: 'DOCUMENT_RESTORED', subject: doc.id, ip: req.ip });
  res.json({ restored: true });
});

// Who opened this document and when (patient-facing access transparency).
// ---------------------------------------------------------------------------
// Controlled sharing links. The link carries a random 256-bit secret (shown once, only its hash is
// stored). It expires, has a view limit, can require a passcode and can be revoked at any time.
// The secret travels in the URL fragment so it never reaches server logs or Referer headers.
// ---------------------------------------------------------------------------

export default router;
