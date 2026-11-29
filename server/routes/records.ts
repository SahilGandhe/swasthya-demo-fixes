import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Readable } from 'node:stream';
import { detectFileType, SERVABLE_MIME } from '../services/fileTypes.ts';
import { ocrImageBuffer } from '../services/ocr.ts';
import { encryptBufferToFile, decryptFile } from '../services/documentCrypto.ts';
import { auditEvent } from '../services/auditChain.ts';
import { StreamScanner } from '../services/scanner.ts';
import { db, UPLOAD_ROOT } from '../db.ts';
import {
  requireAuth,
  verifyPatientAccess,
  verifyConsentManager,
  isDocumentAllowed,
  isFullCategoryScope,
  logPatientAccess,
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
      `SELECT id, patient_id, facility_name, title, category, document_date, mime_type, file_size_bytes, sha256_hash, page_count, verification_status, raw_extracted_text, created_at, enc_version, scan_status, version_no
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
router.post('/upload', requireAuth, rateLimit(30, 60_000), upload.single('file'), async (req: AuthedRequest, res) => {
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
  const isFacilityUploader = req.user!.role === 'hospital_admin' || req.user!.role === 'lab_admin';
  if (!access.authorized && !isFacilityUploader) {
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
  } else if (mimeType.startsWith('image/')) {
    const ocrText = await ocrImageBuffer(fileBuf);
    extractedText = ocrText
      ? `[OCR auto-extracted from uploaded image - NOT human-verified; OCR can misread values, check against the original image]\n${ocrText}`
      : `[Image uploaded (${req.file.originalname.slice(0, 120)}, ${fileBuf.length} bytes) but OCR found no readable text - content is NOT searchable]. Clinician notes: ${notes || 'None provided.'}`;
  } else {
    extractedText = `[Uploaded ${mimeType} file: ${req.file.originalname.slice(0, 120)}, ${fileBuf.length} bytes. Text extraction is not available for this file type in this build - content is NOT searchable]. Clinician notes: ${notes || 'None provided.'}`;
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

  logPatientAccess({
    patientId: patient_id,
    actor: req.user!,
    facilityName: facName,
    action: 'UPLOAD_RECORD',
    purpose: `Uploaded ${category}: ${title}`,
    recordsAccessed: [docId],
  });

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
    | { id: string; email: string | null; phone: string | null; full_name: string; role: 'patient' | 'doctor' | 'hospital_admin' | 'lab_admin' | 'super_admin'; preferred_language: string; status: string }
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

  logPatientAccess({
    patientId: doc.patient_id,
    actor: {
      id: tokenUser.id, email: tokenUser.email, phone: tokenUser.phone, full_name: tokenUser.full_name,
      role: tokenUser.role, preferred_language: tokenUser.preferred_language,
    },
    facilityName: 'SWASTHYA Vault',
    action: req.query.download === '1' ? 'DOWNLOAD_DOCUMENT' : 'VIEW_DOCUMENT',
    purpose: 'Document opened by an authorized user',
    recordsAccessed: [doc.id],
    ipAddress: req.ip,
  });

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
      const src = Readable.from(decryptFile(doc.id, resolved, doc.wrapped_dek, doc.kek_id));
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
router.get('/timeline', requireAuth, (req: AuthedRequest, res) => {
  const patientId = typeof req.query.patient_id === 'string' ? req.query.patient_id : '';
  const access = verifyPatientAccess(req.user!, patientId);
  if (!access.authorized) return res.status(403).json({ error: access.reason });

  const docs = (
    db
      .prepare(
        `SELECT id, title, category, facility_name, document_date, verification_status, page_count
         FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL ORDER BY document_date DESC`
      )
      .all(patientId) as Array<{ id: string; category: string }>
  ).filter((d) => isDocumentAllowed(access, d));

  // Same scope rule as the overview: diagnoses/medications are visible only when
  // their source document is in scope; unlinked rows only under full scope.
  const timelineFullScope = isFullCategoryScope(access.allowedCategories);
  const diagnoses = (
    db
      .prepare(
        `SELECT d.id, d.icd_code, d.condition_name, d.diagnosed_at, d.clinician_name, d.status, d.document_id, md.category AS document_category
         FROM diagnoses d LEFT JOIN medical_documents md ON md.id = d.document_id WHERE d.patient_id = ?`
      )
      .all(patientId) as Array<{ document_id: string | null; document_category: string | null }>
  ).filter((d) =>
    d.document_id && d.document_category
      ? isDocumentAllowed(access, { id: d.document_id, category: d.document_category })
      : timelineFullScope
  );

  const medications = (
    db
      .prepare(
        `SELECT m.id, m.drug_name, m.dose, m.frequency, m.started_at, m.prescribed_by, m.status, m.document_id, md.category AS document_category
         FROM medications m LEFT JOIN medical_documents md ON md.id = m.document_id WHERE m.patient_id = ?`
      )
      .all(patientId) as Array<{ document_id: string | null; document_category: string | null }>
  ).filter((m) =>
    m.document_id && m.document_category
      ? isDocumentAllowed(access, { id: m.document_id, category: m.document_category })
      : timelineFullScope
  );

  res.json({ documents: docs, diagnoses, medications });
});

// Old vs New Medical Report Comparison (with unit & methodology safeguards!)
router.get('/compare', requireAuth, (req: AuthedRequest, res) => {
  const patientId = typeof req.query.patient_id === 'string' ? req.query.patient_id : '';
  const canonicalCode = typeof req.query.canonical_code === 'string' ? req.query.canonical_code : '';

  const access = verifyPatientAccess(req.user!, patientId);
  if (!access.authorized) return res.status(403).json({ error: access.reason });

  const allObs = (
    db
      .prepare(
        `SELECT o.*, d.title as document_title, d.document_date, d.category as document_category
         FROM clinical_observations o
         JOIN medical_documents d ON d.id = o.document_id
         WHERE o.patient_id = ?
         ORDER BY o.observed_at ASC`
      )
      .all(patientId) as Array<{ document_category: string }>
  ).filter((o) =>
    isDocumentAllowed(access, { id: (o as unknown as { document_id: string }).document_id, category: o.document_category })
  ) as unknown as Array<{
    id: string;
    document_id: string;
    document_title: string;
    test_name: string;
    canonical_code: string;
    value_numeric: number | null;
    value_text: string;
    unit: string;
    ref_low: number | null;
    ref_high: number | null;
    methodology: string;
    lab_name: string;
    observed_at: string;
    is_abnormal: number;
    flag: string;
  }>;

  // Group available canonical codes
  const analytesMap = new Map<string, { code: string; name: string; count: number }>();
  for (const o of allObs) {
    const cur = analytesMap.get(o.canonical_code);
    analytesMap.set(o.canonical_code, {
      code: o.canonical_code,
      name: o.test_name,
      count: (cur?.count || 0) + 1,
    });
  }

  const selectedCode = canonicalCode || Array.from(analytesMap.keys())[0] || 'HBA1C';
  const series = allObs.filter((o) => o.canonical_code === selectedCode);
  const units = Array.from(new Set(series.map((s) => s.unit)));
  const methods = Array.from(new Set(series.map((s) => s.methodology)));

  const unitsCompatible = units.length <= 1;
  const methodologyChanged = methods.length > 1;

  let deltaSummary: Record<string, unknown> | null = null;
  if (series.length >= 2 && unitsCompatible) {
    const oldest = series[0];
    const latest = series[series.length - 1];
    if (oldest.value_numeric !== null && latest.value_numeric !== null) {
      const diff = Number((latest.value_numeric - oldest.value_numeric).toFixed(2));
      const pct = oldest.value_numeric !== 0 ? Number(((diff / oldest.value_numeric) * 100).toFixed(1)) : 0;
      deltaSummary = {
        from_date: oldest.observed_at,
        to_date: latest.observed_at,
        from_value: oldest.value_numeric,
        to_value: latest.value_numeric,
        unit: latest.unit,
        absolute_change: diff,
        percent_change: pct,
        direction: diff < 0 ? 'decreased' : diff > 0 ? 'increased' : 'unchanged',
      };
    }
  }

  res.json({
    available_analytes: Array.from(analytesMap.values()),
    selected_code: selectedCode,
    units_compatible: unitsCompatible,
    units_detected: units,
    methodology_changed: methodologyChanged,
    methods_detected: methods,
    safeguard_warning: !unitsCompatible
      ? `Blocked automated arithmetic delta: incompatible units detected (${units.join(' vs ')}).`
      : methodologyChanged
      ? `Clinical notice: laboratory methodology changed across periods (${methods.join(' vs ')}). Compare with reference range context.`
      : null,
    series,
    delta_summary: deltaSummary,
  });
});

// Smart Test Repetition Assistance (Module 8: NEVER blocks or cancels, prompts doctor to review)
router.post('/check-repetition', requireAuth, (req: AuthedRequest, res) => {
  const { patient_id, canonical_code, window_days = 30 } = req.body as {
    patient_id: string;
    canonical_code: string;
    window_days?: number;
  };

  const access = verifyPatientAccess(req.user!, patient_id);
  if (!access.authorized) return res.status(403).json({ error: access.reason });

  const rows = (
    db
      .prepare(
        `SELECT o.*, d.title as document_title, d.category as document_category
         FROM clinical_observations o
         JOIN medical_documents d ON d.id = o.document_id
         WHERE o.patient_id = ? AND o.canonical_code = ?
         ORDER BY o.observed_at DESC LIMIT 1`
      )
      .all(patient_id, canonical_code) as Array<{ document_category: string }>
  ).filter((r) =>
    isDocumentAllowed(access, { id: (r as unknown as { document_id: string }).document_id, category: r.document_category })
  ) as unknown as Array<{
    test_name: string;
    value_text: string;
    unit: string;
    observed_at: string;
    lab_name: string;
    document_id: string;
    document_title: string;
  }>;

  if (rows.length === 0) {
    return res.json({ recent_found: false, decision_authority: 'doctor_decides' });
  }

  const latest = rows[0];
  const daysAgo = Math.max(0, Math.round((Date.now() - new Date(latest.observed_at).getTime()) / (1000 * 60 * 60 * 24)));

  if (daysAgo <= window_days) {
    return res.json({
      recent_found: true,
      days_ago: daysAgo,
      prompt_message: `Similar ${latest.test_name} report available from ${daysAgo} day(s) ago (${latest.value_text} ${latest.unit} on ${latest.observed_at} at ${latest.lab_name}). Please review the previous result before ordering.`,
      previous_observation: latest,
      decision_authority: 'doctor_decides_never_auto_blocked',
    });
  }

  res.json({
    recent_found: false,
    last_recorded_days_ago: daysAgo,
    previous_observation: latest,
    decision_authority: 'doctor_decides',
  });
});

// ---------------------------------------------------------------------------
// Lifecycle: soft delete now, cryptographic erasure after a grace period (see services/jobs.ts).
// Only someone who may manage the patient's consent (the patient, or a caregiver with that
// permission) can delete. Clinicians and facilities cannot remove a patient's records.
// ---------------------------------------------------------------------------
router.delete('/:docId', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id, title FROM medical_documents WHERE id = ? AND deleted_at IS NULL').get(req.params.docId) as
    | { id: string; patient_id: string; title: string } | undefined;
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const mgr = verifyConsentManager(req.user!, doc.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  db.prepare('UPDATE medical_documents SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), doc.id);
  db.prepare("UPDATE document_shares SET revoked_at = ? WHERE document_id = ? AND revoked_at IS NULL").run(new Date().toISOString(), doc.id);
  logPatientAccess({ patientId: doc.patient_id, actor: req.user!, facilityName: 'SWASTHYA Vault', action: 'DELETE_DOCUMENT', purpose: 'Patient-initiated deletion', recordsAccessed: [doc.id], ipAddress: req.ip });
  auditEvent({ actor: req.user!.id, action: 'DOCUMENT_DELETED', subject: doc.id, ip: req.ip });
  res.json({ deleted: true, erasure: `Hidden now. The encryption key is destroyed after ${process.env.DELETE_GRACE_DAYS || 7} days, which makes the stored file permanently unreadable.` });
});

router.post('/:docId/restore', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id, wrapped_dek, enc_version FROM medical_documents WHERE id = ? AND deleted_at IS NOT NULL').get(req.params.docId) as
    | { id: string; patient_id: string; wrapped_dek: string | null; enc_version: number } | undefined;
  if (!doc) return res.status(404).json({ error: 'No deleted document found.' });
  const mgr = verifyConsentManager(req.user!, doc.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  if (doc.enc_version === 1 && !doc.wrapped_dek) return res.status(410).json({ error: 'This document was already permanently erased.' });
  db.prepare('UPDATE medical_documents SET deleted_at = NULL WHERE id = ?').run(doc.id);
  auditEvent({ actor: req.user!.id, action: 'DOCUMENT_RESTORED', subject: doc.id, ip: req.ip });
  res.json({ restored: true });
});

// Who opened this document and when (patient-facing access transparency).
router.get('/:docId/access-log', requireAuth, (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id FROM medical_documents WHERE id = ?').get(req.params.docId) as { id: string; patient_id: string } | undefined;
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const access = verifyPatientAccess(req.user!, doc.patient_id);
  if (!access.authorized) return res.status(403).json({ error: access.reason });
  if (req.user!.role !== 'patient') return res.status(403).json({ error: 'Only the patient or their caregiver can view the document access history.' });
  const rows = db.prepare(
    `SELECT actor_name, actor_role, facility_name, action, purpose, created_at FROM access_logs
     WHERE patient_id = ? AND records_accessed_json LIKE ? ORDER BY created_at DESC LIMIT 100`
  ).all(doc.patient_id, `%"${doc.id}"%`);
  res.json({ events: rows });
});

// ---------------------------------------------------------------------------
// Controlled sharing links. The link carries a random 256-bit secret (shown once, only its hash is
// stored). It expires, has a view limit, can require a passcode and can be revoked at any time.
// The secret travels in the URL fragment so it never reaches server logs or Referer headers.
// ---------------------------------------------------------------------------
router.post('/:docId/shares', requireAuth, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id, category, title FROM medical_documents WHERE id = ? AND deleted_at IS NULL').get(req.params.docId) as
    | { id: string; patient_id: string; category: string; title: string } | undefined;
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const mgr = verifyConsentManager(req.user!, doc.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  const hours = Math.min(168, Math.max(1, Number(req.body?.expires_in_hours) || 24));
  const maxViews = Math.min(20, Math.max(1, Number(req.body?.max_views) || 5));
  const label = typeof req.body?.label === 'string' ? req.body.label.slice(0, 80) : '';
  const passcode = typeof req.body?.passcode === 'string' && req.body.passcode.length >= 4 ? req.body.passcode.slice(0, 64) : null;
  const secret = crypto.randomBytes(32).toString('base64url');
  const id = `shr-${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
  db.prepare(
    `INSERT INTO document_shares (id, document_id, patient_id, created_by_user_id, token_hash, label, expires_at, max_views, passcode_hash, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(id, doc.id, doc.patient_id, req.user!.id, crypto.createHash('sha256').update(secret).digest('hex'), label, expiresAt, maxViews, passcode ? bcrypt.hashSync(passcode, 10) : null, new Date().toISOString());
  logPatientAccess({ patientId: doc.patient_id, actor: req.user!, facilityName: 'SWASTHYA Vault', action: 'SHARE_LINK_CREATED', purpose: label || 'Time-limited share link', recordsAccessed: [doc.id], ipAddress: req.ip });
  auditEvent({ actor: req.user!.id, action: 'SHARE_CREATED', subject: doc.id, detail: `share=${id} hours=${hours} views=${maxViews}`, ip: req.ip });
  res.status(201).json({
    id,
    link_path: `/shared#${secret}`,
    expires_at: expiresAt,
    max_views: maxViews,
    passcode_required: Boolean(passcode),
    note: 'This link is shown only once. Anyone holding it can open this one document until it expires, runs out of views, or you revoke it.',
  });
});

router.get('/:docId/shares', requireAuth, (req: AuthedRequest, res) => {
  const doc = db.prepare('SELECT id, patient_id FROM medical_documents WHERE id = ?').get(req.params.docId) as { id: string; patient_id: string } | undefined;
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const mgr = verifyConsentManager(req.user!, doc.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  const rows = db.prepare(
    `SELECT id, label, expires_at, max_views, view_count, revoked_at, last_viewed_at, created_at, passcode_hash IS NOT NULL AS passcode_required
     FROM document_shares WHERE document_id = ? ORDER BY created_at DESC LIMIT 50`
  ).all(doc.id);
  res.json({ shares: rows });
});

router.delete('/:docId/shares/:shareId', requireAuth, (req: AuthedRequest, res) => {
  const sh = db.prepare('SELECT id, patient_id, document_id FROM document_shares WHERE id = ? AND document_id = ?').get(req.params.shareId, req.params.docId) as
    | { id: string; patient_id: string; document_id: string } | undefined;
  if (!sh) return res.status(404).json({ error: 'Share link not found.' });
  const mgr = verifyConsentManager(req.user!, sh.patient_id);
  if (!mgr.authorized) return res.status(403).json({ error: mgr.reason });
  db.prepare('UPDATE document_shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), sh.id);
  auditEvent({ actor: req.user!.id, action: 'SHARE_REVOKED', subject: sh.document_id, detail: `share=${sh.id}`, ip: req.ip });
  res.json({ revoked: true });
});

export default router;
