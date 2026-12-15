// Hospital portal. A hospital staff member can: create a patient profile at the front desk when
// the patient has none (with the patient's consent recorded, govt ID stored masked-only), upload
// that patient's reports, and see ONLY the records this hospital uploaded - unless the patient
// approves full access from their own login (access_requests). Nothing without patient permission.
import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import { db, UPLOAD_ROOT } from '../db.ts';
import { requireAuth, requireRole, rateLimit, type AuthedRequest } from '../middleware/auth.ts';
import { hashPassword } from '../services/passwords.ts';
import { normalizeGovtId, govtIdHash, last4, type GovtIdType } from '../services/govtId.ts';
import { detectFileType, SERVABLE_MIME } from '../services/fileTypes.ts';
import { encryptBufferToFile } from '../services/documentCrypto.ts';
import { StreamScanner } from '../services/scanner.ts';
import { storageFor } from '../services/compression.ts';
import { auditEvent } from '../services/auditChain.ts';
import { RequestDetailsSchema, activeGrant, expireDueAccess, recordConsentEvent, logRecordsViewed, parseCats, CATEGORIES } from '../services/consent.ts';
import { issuePatientHealthId, issueHospitalCode } from '../services/healthId.ts';
import { queueRegistrationEmail } from '../services/emailOnboarding.ts';

const router = Router();
const hospitalOnly = [requireAuth, requireRole('hospital')] as const;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

const PATIENT_QUOTA = Number(process.env.PATIENT_QUOTA_BYTES || 1024 * 1024 * 1024);

function myHospital(req: AuthedRequest): { id: string; name: string; city: string; status: string; verification_status: string; hospital_code: string | null } | null {
  const hid = req.user!.hospital_id;
  if (!hid) return null;
  const h = db.prepare('SELECT id, name, city, status, verification_status, hospital_code FROM hospitals WHERE id = ?').get(hid) as any;
  return h ?? null;
}

function findPatientByHealthId(healthId: string) {
  const hid = healthId.trim().toUpperCase();
  return db.prepare(`
    SELECT p.id AS patient_id, p.user_id, p.date_of_birth, p.gender, p.blood_group, p.claimed, p.profile_status, p.govt_id_type, p.govt_id_last4,
           u.full_name, u.email, phi.health_id
    FROM patient_health_ids phi
    JOIN patients p ON p.id = phi.patient_id
    JOIN users u ON u.id = p.user_id
    WHERE phi.health_id = ? AND phi.status = 'active'
  `).get(hid) as any;
}

function accessStatus(hospitalId: string, patientId: string): string {
  expireDueAccess();
  const row = db.prepare(
    "SELECT status FROM access_requests WHERE hospital_id = ? AND patient_id = ? AND status IN ('pending','approved')"
  ).get(hospitalId, patientId) as { status: string } | undefined;
  return row?.status ?? 'own_only';
}

const HospitalRegisterSchema = z.object({
  hospital_name: z.string().min(3).max(120),
  city: z.string().min(2).max(80),
  staff_name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  password: z.string().min(10).max(200),
});

router.post('/register', rateLimit(10, 60_000), async (req, res) => {
  const parsed = HospitalRegisterSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid details', details: parsed.error.flatten() });
  const d = parsed.data;
  const email = d.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const now = new Date().toISOString();
  const hospitalId = `hos-${crypto.randomUUID()}`;
  const userId = `usr-${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(d.password);
  db.exec('BEGIN');
  let hospitalCode = '';
  try {
    // A new registration starts unverified: nothing in the product or the email may describe it as
    // approved until an administrator reviews it. Access to the portal itself is unchanged.
    db.prepare("INSERT INTO hospitals (id, name, city, status, created_at, verification_status) VALUES (?, ?, ?, 'active', ?, 'pending')")
      .run(hospitalId, d.hospital_name.trim(), d.city.trim(), now);
    db.prepare(`INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at, hospital_id)
      VALUES (?, ?, NULL, ?, ?, 'hospital', 'en', 0, 1, 'active', ?, ?)`)
      .run(userId, email, passwordHash, d.staff_name.trim(), now, hospitalId);
    hospitalCode = issueHospitalCode(hospitalId);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  auditEvent({ actor: userId, action: 'HOSPITAL_REGISTERED', subject: hospitalId, detail: d.hospital_name, ip: req.ip });
  queueRegistrationEmail({
    accountType: 'hospital',
    userId,
    email,
    name: d.hospital_name.trim(),
    hospitalId,
    hospitalName: d.hospital_name.trim(),
    hospitalCode,
    city: d.city.trim(),
    orgType: 'hospital',
    staffName: d.staff_name.trim(),
    verificationStatus: 'pending',
    registeredAt: now,
  });
  res.status(201).json({ ok: true, hospital_id: hospitalId, hospital_code: hospitalCode, verification_status: 'pending' });
});

// Look up a patient by Health ID (what the front desk does). Returns profile basics and this
// hospital's access state - never another hospital's records.
router.get('/patient/:healthId', ...hospitalOnly, (req: AuthedRequest, res) => {
  const p = findPatientByHealthId(req.params.healthId);
  if (!p) return res.status(404).json({ error: 'No SWASTHYA profile found for this Health ID.' });
  const h = myHospital(req)!;
  const status = accessStatus(h.id, p.patient_id);
  const myDocs = db.prepare(
    "SELECT id, title, category, document_date, file_size_bytes, created_at FROM medical_documents WHERE patient_id = ? AND source_hospital_id = ? AND deleted_at IS NULL ORDER BY document_date DESC"
  ).all(p.patient_id, h.id);
  const grant = status === 'approved' ? activeGrant(h.id, p.patient_id) : null;
  const allDocs = grant
    ? (db.prepare(
        "SELECT id, title, category, document_date, facility_name, file_size_bytes, created_at FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL ORDER BY document_date DESC"
      ).all(p.patient_id) as any[]).filter((d) => grant.categories.includes(d.category))
    : [];
  if (grant) logRecordsViewed({ patientId: p.patient_id, orgId: h.id, actorUserId: req.user!.id, actorRole: 'hospital', grant, count: allDocs.length, ip: req.ip });
  const last = db.prepare("SELECT id, status, purpose, purpose_note, categories_json, requested_days, expires_at, end_reason, created_at FROM access_requests WHERE hospital_id = ? AND patient_id = ? ORDER BY created_at DESC LIMIT 1").get(h.id, p.patient_id) as any;
  res.json({
    health_id: p.health_id,
    full_name: p.full_name,
    date_of_birth: p.date_of_birth,
    gender: p.gender,
    blood_group: p.blood_group,
    claimed: !!p.claimed,
    profile_status: p.profile_status,
    govt_id_on_file: p.govt_id_type ? `${p.govt_id_type === 'aadhaar' ? 'Aadhaar' : 'PAN'} ****${p.govt_id_last4}` : null,
    access: status,
    my_uploads: myDocs,
    all_documents: allDocs,
    grant: grant ? { purpose: grant.purpose, categories: grant.categories, expires_at: grant.expires_at } : null,
    last_request: last ? { status: last.status, purpose: last.purpose, categories: parseCats(last.categories_json), days: last.requested_days, end_reason: last.end_reason, expires_at: last.expires_at } : null,
  });
});

const CreatePatientSchema = z.object({
  full_name: z.string().min(2).max(120),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  gender: z.string().min(1).max(30),
  blood_group: z.string().max(5).default(''),
  govt_id_type: z.enum(['aadhaar', 'pan']),
  govt_id_number: z.string().min(4).max(30),
  consent_confirmed: z.literal(true),
});

// Front-desk profile creation. The patient is present and consents (consent_confirmed); the record
// of that consent is stored with a timestamp. The profile starts unclaimed: the patient later claims
// it with their Health ID + date of birth and sets their own password.
router.post('/patients', ...hospitalOnly, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const parsed = CreatePatientSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid patient details', details: parsed.error.flatten() });
  const d = parsed.data;
  const normalized = normalizeGovtId(d.govt_id_type as GovtIdType, d.govt_id_number);
  if (!normalized) return res.status(400).json({ error: 'That does not look like a valid Aadhaar (12 digits) or PAN (ABCDE1234F).' });
  const hash = govtIdHash(normalized);
  const existing = db.prepare('SELECT id FROM patients WHERE govt_id_hash = ?').get(hash) as { id: string } | undefined;
  if (existing) {
    const hid = db.prepare("SELECT health_id FROM patient_health_ids WHERE patient_id = ? AND status = 'active'").get(existing.id) as { health_id: string } | undefined;
    return res.status(409).json({ error: 'A SWASTHYA profile already exists for this government ID.', health_id: hid?.health_id });
  }
  const h = myHospital(req)!;
  const now = new Date().toISOString();
  const userId = `usr-${crypto.randomUUID()}`;
  const patientId = `pat-${crypto.randomUUID()}`;
  let healthId = '';
  db.exec('BEGIN');
  try {
    // Placeholder login: no email/phone, unusable password, cannot sign in until the patient claims it.
    db.prepare(`INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at)
      VALUES (?, NULL, NULL, ?, ?, 'patient', 'en', 0, 0, 'unclaimed', ?)`)
      .run(userId, `!unclaimed:${crypto.randomBytes(24).toString('hex')}`, d.full_name.trim(), now);
    db.prepare(`INSERT INTO patients (id, user_id, date_of_birth, gender, blood_group, has_smartphone, jurisdiction, created_at,
        govt_id_type, govt_id_last4, govt_id_hash, created_by, consent_confirmed_at, claimed, profile_status, profile_requested_at)
      VALUES (?, ?, ?, ?, ?, 1, 'IN', ?, ?, ?, ?, 'hospital', ?, 0, ?, ?)`)
      .run(patientId, userId, d.date_of_birth, d.gender, d.blood_group, now,
        d.govt_id_type, last4(normalized), hash, now, process.env.PROFILE_APPROVAL === 'off' ? 'approved' : 'pending', now);
    healthId = issuePatientHealthId(patientId, now);
    db.prepare(`INSERT INTO patient_profiles (id, patient_id, chronic_conditions_json, allergies_json, baseline_notes, updated_at)
      VALUES (?, ?, '[]', '[]', ?, ?)`)
      .run(`prof-${crypto.randomUUID()}`, patientId, `Profile created at ${h.name}, ${h.city} (patient consented at the desk).`, now);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  auditEvent({ actor: req.user!.id, action: 'PATIENT_PROFILE_CREATED_BY_HOSPITAL', subject: patientId, detail: h.name, ip: req.ip });
  res.status(201).json({ health_id: healthId, patient_id: patientId, full_name: d.full_name.trim() });
});

// Upload a report to a patient's profile. Same content checks and AES-256-GCM encryption as a
// patient's own upload. Tagged with this hospital so scoping works.
router.post('/upload', ...hospitalOnly, rateLimit(30, 60_000), upload.single('file'), async (req: AuthedRequest, res) => {
  const { health_id, title, category, document_date, notes } = req.body as Record<string, string>;
  if (!health_id || !title || !category) return res.status(400).json({ error: 'health_id, title and category are required.' });
  if (title.length > 200 || (notes ?? '').length > 20_000) return res.status(400).json({ error: 'Title or notes too long.' });
  if (document_date && !/^\d{4}-\d{2}-\d{2}/.test(document_date)) return res.status(400).json({ error: 'document_date must be YYYY-MM-DD.' });
  const p = findPatientByHealthId(health_id);
  if (!p) return res.status(404).json({ error: 'No SWASTHYA profile found for this Health ID.' });
  if (!req.file) return res.status(400).json({ error: 'Attach the report file (PDF, PNG or JPG).' });

  if (p.profile_status !== 'approved') return res.status(409).json({ code: 'profile_pending', error: 'This profile is waiting for review (usually within 24 hours). You can upload once it is approved.' });
  const used = storageFor(p.patient_id).used_bytes;
  if (used + req.file.size > PATIENT_QUOTA) {
    return res.status(413).json({ error: `This upload would cross the patient's storage limit (${(PATIENT_QUOTA / 1024 ** 3).toFixed(1)} GB).` });
  }
  const detected = detectFileType(req.file.buffer);
  if (!detected || !SERVABLE_MIME.has(detected.mime)) {
    return res.status(415).json({ error: 'File content is not an allowed type. Upload a genuine PDF, PNG or JPG.' });
  }
  const scan = new StreamScanner(detected.mime);
  await scan.push(req.file.buffer);
  const scanResult = await scan.finish();
  if (scanResult.status === 'infected') {
    auditEvent({ actor: req.user!.id, action: 'UPLOAD_REJECTED_SCAN', subject: p.patient_id, detail: scanResult.detail, ip: req.ip });
    return res.status(422).json({ error: `Upload blocked by content checks (${scanResult.detail}).` });
  }
  const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const dup = db.prepare('SELECT id, title FROM medical_documents WHERE patient_id = ? AND sha256_hash = ? AND deleted_at IS NULL').get(p.patient_id, hash) as any;
  if (dup) return res.status(409).json({ error: `This exact file is already on the profile ("${dup.title}").` });

  const h = myHospital(req)!;
  const docId = `doc-${crypto.randomUUID()}`;
  const storedPath = path.join(UPLOAD_ROOT, `${docId}.enc`);
  const encMeta = await encryptBufferToFile(docId, storedPath, req.file.buffer);
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO medical_documents (
      id, patient_id, uploaded_by_user_id, source_hospital_id, facility_name, title, category, document_date,
      mime_type, file_size_bytes, sha256_hash, storage_path, raw_extracted_text, page_count, verification_status, created_at,
      enc_version, wrapped_dek, kek_id, scan_status, scan_detail, original_filename
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'verified', ?, 1, ?, ?, ?, ?, ?)
  `).run(
    docId, p.patient_id, req.user!.id, h.id, `${h.name}, ${h.city}`, title, category,
    document_date || nowIso.slice(0, 10), detected.mime, req.file.size, hash, storedPath,
    `[Uploaded by ${h.name} (${detected.mime}, ${req.file.size} bytes).] Notes: ${notes || 'None provided.'}`,
    nowIso, encMeta.wrapped_dek, encMeta.kek_id, scanResult.status, scanResult.detail, req.file.originalname.slice(0, 120)
  );
  auditEvent({ actor: req.user!.id, action: 'HOSPITAL_UPLOAD', subject: p.patient_id, detail: `${h.name} doc ${docId}`, ip: req.ip });
  res.status(201).json({ ok: true, document_id: docId });
});

// Ask the patient for full-profile access. The patient decides from their own login.
router.post('/access-requests', ...hospitalOnly, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const { health_id } = req.body as { health_id?: string };
  if (!health_id) return res.status(400).json({ error: 'health_id is required.' });
  const det = RequestDetailsSchema.safeParse(req.body);
  if (!det.success) return res.status(400).json({ error: det.error.issues[0]?.message || 'Check the purpose, record types and duration.' });
  if (det.data.purpose === 'other' && det.data.purpose_note.length < 5) return res.status(400).json({ error: 'Add a short note when the purpose is "Other".' });
  if (det.data.categories.length === 0) return res.status(400).json({ error: 'Choose at least one record type.' });
  const p = findPatientByHealthId(health_id);
  if (!p) return res.status(404).json({ error: 'No SWASTHYA profile found for this Health ID.' });
  if (p.profile_status !== 'approved') return res.status(409).json({ code: 'profile_pending', error: 'This profile is waiting for review (usually within 24 hours).' });
  const h = myHospital(req)!;
  expireDueAccess();
  const existing = db.prepare(
    "SELECT id, status FROM access_requests WHERE hospital_id = ? AND patient_id = ? AND status IN ('pending','approved')"
  ).get(h.id, p.patient_id) as any;
  if (existing) return res.status(409).json({ error: existing.status === 'approved' ? 'You already have full access.' : 'A request is already pending with the patient.' });
  const now = new Date().toISOString();
  const arId = `ar-${crypto.randomUUID()}`;
  db.prepare(`INSERT INTO access_requests (id, hospital_id, patient_id, requested_by_user_id, status, created_at, purpose, purpose_note, categories_json, requested_days)
    VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`).run(arId, h.id, p.patient_id, req.user!.id, now, det.data.purpose, det.data.purpose_note, JSON.stringify(det.data.categories), det.data.days);
  recordConsentEvent({ patient_id: p.patient_id, org_id: h.id, access_request_id: arId, actor_user_id: req.user!.id, actor_role: 'hospital', event: 'requested', purpose: det.data.purpose, detail: `${det.data.categories.length} record type(s), ${det.data.days} day(s)`, ip: req.ip });
  // Tell the patient in-app (a notification they see on their next login).
  db.prepare(`INSERT INTO notifications (id, user_id, channel, title, message, is_read, created_at)
    VALUES (?, ?, 'in_app', ?, ?, 0, ?)`)
    .run(`ntf-${crypto.randomUUID()}`, p.user_id ?? null, `${h.name} requests access`,
      `${h.name}, ${h.city} asks to see your full SWASTHYA profile. Open Approvals to allow or deny.`, now);
  res.status(201).json({ ok: true });
});

router.get('/access-requests', ...hospitalOnly, (req: AuthedRequest, res) => {
  const h = myHospital(req)!;
  expireDueAccess();
  const rows = db.prepare(`
    SELECT ar.id, ar.status, ar.created_at, ar.decided_at, ar.purpose, ar.requested_days, ar.expires_at, ar.end_reason, u.full_name, phi.health_id
    FROM access_requests ar
    JOIN patients p ON p.id = ar.patient_id
    JOIN users u ON u.id = p.user_id
    JOIN patient_health_ids phi ON phi.patient_id = p.id AND phi.status = 'active'
    WHERE ar.hospital_id = ? ORDER BY ar.created_at DESC LIMIT 100
  `).all(h.id);
  res.json({ requests: rows });
});

// First account of a hospital (or one marked admin) can manage staff. Other staff are "desk" users.
function isHospitalAdmin(req: AuthedRequest): boolean {
  const u = db.prepare('SELECT staff_role FROM users WHERE id = ?').get(req.user!.id) as { staff_role: string | null } | undefined;
  if (u?.staff_role === 'admin') return true;
  if (u?.staff_role) return false;
  const first = db.prepare("SELECT id FROM users WHERE hospital_id = ? AND role = 'hospital' AND (staff_role IS NULL OR staff_role = 'admin') ORDER BY created_at ASC, id ASC LIMIT 1").get(req.user!.hospital_id ?? '') as { id: string } | undefined;
  return first?.id === req.user!.id;
}

// Patients this hospital has worked with: uploaded for, asked access from, or booked an appointment with.
router.get('/patients', ...hospitalOnly, (req: AuthedRequest, res) => {
  const h = myHospital(req)!;
  expireDueAccess();
  const rows = db.prepare(`
    SELECT p.id AS pid, u.full_name, phi.health_id,
      (SELECT COUNT(*) FROM medical_documents d WHERE d.patient_id = p.id AND d.source_hospital_id = ? AND d.deleted_at IS NULL) AS uploads,
      (SELECT MAX(d.created_at) FROM medical_documents d WHERE d.patient_id = p.id AND d.source_hospital_id = ? AND d.deleted_at IS NULL) AS last_upload,
      (SELECT status FROM access_requests ar WHERE ar.patient_id = p.id AND ar.hospital_id = ? ORDER BY ar.created_at DESC LIMIT 1) AS access
    FROM patients p JOIN users u ON u.id = p.user_id
    JOIN patient_health_ids phi ON phi.patient_id = p.id AND phi.status = 'active'
    WHERE p.id IN (SELECT patient_id FROM medical_documents WHERE source_hospital_id = ? AND deleted_at IS NULL
                   UNION SELECT patient_id FROM access_requests WHERE hospital_id = ?
                   UNION SELECT patient_id FROM appointments WHERE hospital_id = ?)
    ORDER BY COALESCE(last_upload, '') DESC, u.full_name LIMIT 200`).all(h.id, h.id, h.id, h.id, h.id, h.id);
  res.json({ patients: rows.map((r: any) => ({ full_name: r.full_name, health_id: r.health_id, uploads: r.uploads, last_upload: r.last_upload, access: r.access ?? 'none' })) });
});

router.get('/analytics', ...hospitalOnly, (req: AuthedRequest, res) => {
  const h = myHospital(req)!;
  expireDueAccess();
  const all = (sql: string, ...a: string[]) => db.prepare(sql).all(...a) as any[];
  const months = all("SELECT substr(created_at,1,7) AS m, COUNT(*) AS c FROM medical_documents WHERE source_hospital_id = ? AND deleted_at IS NULL GROUP BY m ORDER BY m DESC LIMIT 6", h.id).reverse();
  const byCat = all("SELECT category, COUNT(*) AS c FROM medical_documents WHERE source_hospital_id = ? AND deleted_at IS NULL GROUP BY category ORDER BY c DESC", h.id);
  const reqs = all("SELECT status, COUNT(*) AS c FROM access_requests WHERE hospital_id = ? GROUP BY status", h.id);
  const appts = all("SELECT status, COUNT(*) AS c FROM appointments WHERE hospital_id = ? GROUP BY status", h.id);
  res.json({ uploads_by_month: months, uploads_by_category: byCat, requests_by_status: reqs, appointments_by_status: appts });
});

router.get('/staff', ...hospitalOnly, (req: AuthedRequest, res) => {
  const rows = db.prepare("SELECT id, full_name, email, status, staff_role, created_at FROM users WHERE hospital_id = ? AND role = 'hospital' ORDER BY created_at ASC, id ASC").all(req.user!.hospital_id ?? '') as any[];
  const adminId = rows.find((r) => r.staff_role === 'admin' || !r.staff_role)?.id;
  res.json({ is_admin: isHospitalAdmin(req), staff: rows.map((r) => ({ id: r.id, full_name: r.full_name, email: r.email, status: r.status, role: r.staff_role === 'desk' ? 'desk' : (r.staff_role === 'admin' || r.id === adminId ? 'admin' : 'desk'), you: r.id === req.user!.id })) });
});

const StaffSchema = z.object({ full_name: z.string().min(2).max(120), email: z.string().email().max(200), password: z.string().min(10).max(200) });
router.post('/staff', ...hospitalOnly, rateLimit(10, 60_000), async (req: AuthedRequest, res) => {
  if (!isHospitalAdmin(req)) return res.status(403).json({ error: 'Only the hospital admin can add staff.' });
  const d = StaffSchema.safeParse(req.body);
  if (!d.success) return res.status(400).json({ error: 'Enter a name, a work email and a password of 10+ characters.' });
  const email = d.data.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'An account with this email already exists.' });
  const count = (db.prepare("SELECT COUNT(*) AS c FROM users WHERE hospital_id = ? AND role = 'hospital'").get(req.user!.hospital_id ?? '') as { c: number }).c;
  if (count >= 25) return res.status(409).json({ error: 'Staff limit reached (25).' });
  const id = `usr-${crypto.randomUUID()}`;
  db.prepare(`INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at, hospital_id, staff_role)
    VALUES (?, ?, NULL, ?, ?, 'hospital', 'en', 0, 1, 'active', ?, ?, 'desk')`).run(id, email, await hashPassword(d.data.password), d.data.full_name.trim(), new Date().toISOString(), req.user!.hospital_id ?? '');
  auditEvent({ actor: req.user!.id, action: 'HOSPITAL_STAFF_ADDED', subject: id, detail: req.user!.hospital_id ?? '', ip: req.ip });
  res.status(201).json({ ok: true, id });
});

router.post('/staff/:id/status', ...hospitalOnly, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  if (!isHospitalAdmin(req)) return res.status(403).json({ error: 'Only the hospital admin can change staff.' });
  const active = req.body?.active === true;
  if (req.params.id === req.user!.id) return res.status(400).json({ error: 'You cannot change your own account here.' });
  const t = db.prepare("SELECT id, status FROM users WHERE id = ? AND hospital_id = ? AND role = 'hospital'").get(req.params.id, req.user!.hospital_id ?? '') as { id: string; status: string } | undefined;
  if (!t) return res.status(404).json({ error: 'Staff member not found.' });
  db.prepare('UPDATE users SET status = ?, sessions_valid_after = ? WHERE id = ?').run(active ? 'active' : 'suspended', new Date().toISOString(), t.id);
  auditEvent({ actor: req.user!.id, action: active ? 'HOSPITAL_STAFF_ENABLED' : 'HOSPITAL_STAFF_DISABLED', subject: t.id, detail: req.user!.hospital_id ?? '', ip: req.ip });
  res.json({ ok: true });
});

router.get('/me', ...hospitalOnly, (req: AuthedRequest, res) => {
  const h = myHospital(req);
  if (!h) return res.status(404).json({ error: 'Hospital not found.' });
  const uploads = (db.prepare('SELECT COUNT(*) AS c FROM medical_documents WHERE source_hospital_id = ? AND deleted_at IS NULL').get(h.id) as { c: number }).c;
  expireDueAccess();
  const cnt = (sql: string, ...a: string[]) => (db.prepare(sql).get(...a) as { c: number }).c;
  const usage = {
    patients_with_uploads: cnt('SELECT COUNT(DISTINCT patient_id) AS c FROM medical_documents WHERE source_hospital_id = ? AND deleted_at IS NULL', h.id),
    requests_sent: cnt('SELECT COUNT(*) AS c FROM access_requests WHERE hospital_id = ?', h.id),
    waiting: cnt("SELECT COUNT(*) AS c FROM access_requests WHERE hospital_id = ? AND status = 'pending'", h.id),
    access_active: cnt("SELECT COUNT(*) AS c FROM access_requests WHERE hospital_id = ? AND status = 'approved'", h.id),
    declined: cnt("SELECT COUNT(*) AS c FROM access_requests WHERE hospital_id = ? AND status = 'denied'", h.id),
    ended: cnt("SELECT COUNT(*) AS c FROM access_requests WHERE hospital_id = ? AND status = 'revoked'", h.id),
  };
  res.json({ hospital: h, staff_name: req.user!.full_name, is_admin: isHospitalAdmin(req), total_uploads: uploads, usage });
});

export default router;
