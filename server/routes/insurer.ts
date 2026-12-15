// Insurer portal. An insurer can only ask. Nothing is visible until the patient approves that
// insurer from their own login (same access_requests flow as hospitals). Approved access is read-only:
// the list of the patient's documents (title, type, date). Insurers do not upload.
// There is no check that an insurer is genuine beyond the account being registered here; the admin
// can suspend any insurer. Do not describe insurers as verified.
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.ts';
import { requireAuth, requireRole, rateLimit, type AuthedRequest } from '../middleware/auth.ts';
import { hashPassword } from '../services/passwords.ts';
import { auditEvent } from '../services/auditChain.ts';
import { RequestDetailsSchema, activeGrant, expireDueAccess, recordConsentEvent, logRecordsViewed, parseCats } from '../services/consent.ts';
import { issueHospitalCode } from '../services/healthId.ts';
import { queueRegistrationEmail } from '../services/emailOnboarding.ts';

const router = Router();
const insurerOnly = [requireAuth, requireRole('insurer')] as const;

function myOrg(req: AuthedRequest) {
  const id = req.user!.hospital_id;
  if (!id) return null;
  return db.prepare("SELECT id, name, city, status FROM hospitals WHERE id = ? AND org_type = 'insurer'").get(id) as { id: string; name: string; city: string; status: string } | undefined ?? null;
}

const RegisterSchema = z.object({
  insurer_name: z.string().min(3).max(120),
  city: z.string().min(2).max(80),
  staff_name: z.string().min(2).max(120),
  email: z.string().email().max(200),
  password: z.string().min(10).max(200),
});

router.post('/register', rateLimit(10, 60_000), async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid details', details: parsed.error.flatten() });
  const d = parsed.data;
  const email = d.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'An account with this email already exists.' });
  const now = new Date().toISOString();
  const orgId = `ins-${crypto.randomUUID()}`;
  const userId = `usr-${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(d.password);
  db.exec('BEGIN');
  let orgCode = '';
  try {
    db.prepare("INSERT INTO hospitals (id, name, city, status, created_at, org_type, verification_status) VALUES (?, ?, ?, 'active', ?, 'insurer', 'pending')").run(orgId, d.insurer_name.trim(), d.city.trim(), now);
    db.prepare(`INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at, hospital_id)
      VALUES (?, ?, NULL, ?, ?, 'insurer', 'en', 0, 1, 'active', ?, ?)`).run(userId, email, passwordHash, d.staff_name.trim(), now, orgId);
    orgCode = issueHospitalCode(orgId);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  auditEvent({ actor: userId, action: 'INSURER_REGISTERED', subject: orgId, detail: d.insurer_name, ip: req.ip });
  queueRegistrationEmail({
    accountType: 'insurer',
    userId,
    email,
    name: d.insurer_name.trim(),
    hospitalId: orgId,
    hospitalName: d.insurer_name.trim(),
    hospitalCode: orgCode,
    city: d.city.trim(),
    orgType: 'insurer',
    staffName: d.staff_name.trim(),
    verificationStatus: 'pending',
    registeredAt: now,
  });
  res.status(201).json({ ok: true, organization_code: orgCode, verification_status: 'pending' });
});

function find(healthId: string) {
  return db.prepare(`
    SELECT p.id AS patient_id, p.user_id, p.profile_status, u.full_name, phi.health_id
    FROM patient_health_ids phi JOIN patients p ON p.id = phi.patient_id JOIN users u ON u.id = p.user_id
    WHERE phi.health_id = ? AND phi.status = 'active'
  `).get(healthId.trim().toUpperCase()) as any;
}
function status(orgId: string, patientId: string): string {
  expireDueAccess();
  const r = db.prepare("SELECT status FROM access_requests WHERE hospital_id = ? AND patient_id = ? AND status IN ('pending','approved')").get(orgId, patientId) as { status: string } | undefined;
  return r?.status ?? 'none';
}

router.get('/patient/:healthId', ...insurerOnly, (req: AuthedRequest, res) => {
  const o = myOrg(req); if (!o) return res.status(404).json({ error: 'Insurer not found.' });
  const p = find(req.params.healthId);
  if (!p) return res.status(404).json({ error: 'No SWASTHYA profile found for this Health ID.' });
  const access = status(o.id, p.patient_id);
  const grant = access === 'approved' && p.profile_status === 'approved' ? activeGrant(o.id, p.patient_id) : null;
  const docs = grant
    ? (db.prepare('SELECT id, title, category, document_date, facility_name FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL ORDER BY document_date DESC').all(p.patient_id) as any[]).filter((d) => grant.categories.includes(d.category))
    : [];
  if (grant) logRecordsViewed({ patientId: p.patient_id, orgId: o.id, actorUserId: req.user!.id, actorRole: 'insurer', grant, count: docs.length, ip: req.ip });
  const last = db.prepare('SELECT status, purpose, categories_json, requested_days, expires_at, end_reason FROM access_requests WHERE hospital_id = ? AND patient_id = ? ORDER BY created_at DESC LIMIT 1').get(o.id, p.patient_id) as any;
  res.json({ health_id: p.health_id, full_name: p.full_name, profile_status: p.profile_status, access, documents: docs,
    grant: grant ? { purpose: grant.purpose, categories: grant.categories, expires_at: grant.expires_at } : null,
    last_request: last ? { status: last.status, purpose: last.purpose, categories: parseCats(last.categories_json), days: last.requested_days, end_reason: last.end_reason, expires_at: last.expires_at } : null });
});

router.post('/access-requests', ...insurerOnly, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const o = myOrg(req); if (!o) return res.status(404).json({ error: 'Insurer not found.' });
  if (o.status !== 'active') return res.status(403).json({ error: 'This insurer account is suspended.' });
  const { health_id } = req.body as { health_id?: string };
  if (!health_id) return res.status(400).json({ error: 'health_id is required.' });
  const det = RequestDetailsSchema.safeParse(req.body);
  if (!det.success) return res.status(400).json({ error: det.error.issues[0]?.message || 'Check the purpose, record types and duration.' });
  if (det.data.purpose === 'other' && det.data.purpose_note.length < 5) return res.status(400).json({ error: 'Add a short note when the purpose is "Other".' });
  if (det.data.categories.length === 0) return res.status(400).json({ error: 'Choose at least one record type.' });
  const p = find(health_id);
  if (!p) return res.status(404).json({ error: 'No SWASTHYA profile found for this Health ID.' });
  if (p.profile_status !== 'approved') return res.status(409).json({ code: 'profile_pending', error: 'This profile is waiting for review (usually within 24 hours).' });
  const ex = status(o.id, p.patient_id);
  if (ex !== 'none') return res.status(409).json({ error: ex === 'approved' ? 'You already have access.' : 'A request is already pending with the patient.' });
  const now = new Date().toISOString();
  const arId = `ar-${crypto.randomUUID()}`;
  db.prepare("INSERT INTO access_requests (id, hospital_id, patient_id, requested_by_user_id, status, created_at, purpose, purpose_note, categories_json, requested_days) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)")
    .run(arId, o.id, p.patient_id, req.user!.id, now, det.data.purpose, det.data.purpose_note, JSON.stringify(det.data.categories), det.data.days);
  recordConsentEvent({ patient_id: p.patient_id, org_id: o.id, access_request_id: arId, actor_user_id: req.user!.id, actor_role: 'insurer', event: 'requested', purpose: det.data.purpose, detail: `${det.data.categories.length} record type(s), ${det.data.days} day(s)`, ip: req.ip });
  db.prepare("INSERT INTO notifications (id, user_id, channel, title, message, is_read, created_at) VALUES (?, ?, 'in_app', ?, ?, 0, ?)")
    .run(`ntf-${crypto.randomUUID()}`, p.user_id ?? null, `${o.name} requests access`, `${o.name} (insurer) asks to see your list of documents. Open Approvals to allow or deny.`, now);
  res.status(201).json({ ok: true });
});

router.get('/me', ...insurerOnly, (req: AuthedRequest, res) => {
  const o = myOrg(req); if (!o) return res.status(404).json({ error: 'Insurer not found.' });
  expireDueAccess();
  const rows = db.prepare(`
    SELECT ar.id, ar.status, ar.created_at, ar.purpose, ar.requested_days, ar.expires_at, ar.end_reason, u.full_name, phi.health_id
    FROM access_requests ar JOIN patients p ON p.id = ar.patient_id JOIN users u ON u.id = p.user_id
    JOIN patient_health_ids phi ON phi.patient_id = p.id AND phi.status = 'active'
    WHERE ar.hospital_id = ? ORDER BY ar.created_at DESC LIMIT 100`).all(o.id);
  res.json({ insurer: o, staff_name: req.user!.full_name, requests: rows });
});

export default router;
