// ---------------------------------------------------------------------------
// The signed-in patient's own profile, medications, health card data and support requests.
// ---------------------------------------------------------------------------
import { storageFor } from '../services/compression.ts';
import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { db, UPLOAD_ROOT } from '../db.ts';
import { verifyPassword } from '../services/passwords.ts';
import { auditEvent } from '../services/auditChain.ts';
import { expireDueAccess, recordConsentEvent, parseCats, PURPOSES, CATEGORIES, DURATIONS } from '../services/consent.ts';
import { requireAuth, requireRole, rateLimit, endSession, type AuthedRequest } from '../middleware/auth.ts';

const router = Router();
router.use(requireAuth, requireRole('patient'));

interface PatientRow {
  id: string; date_of_birth: string; gender: string; blood_group: string;
  emergency_contact_name: string | null; emergency_contact_phone: string | null; created_at: string;
}

function patientFor(userId: string): PatientRow | undefined {
  return db.prepare('SELECT * FROM patients WHERE user_id = ?').get(userId) as PatientRow | undefined;
}

function parseList(raw: unknown): string[] {
  try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

function buildProfile(userId: string) {
  const p = patientFor(userId);
  if (!p) return null;
  const user = db.prepare('SELECT full_name, email, phone, created_at FROM users WHERE id = ?').get(userId) as { full_name: string; email: string | null; phone: string | null; created_at: string };
  const hid = db.prepare("SELECT health_id, issued_at FROM patient_health_ids WHERE patient_id = ? AND status = 'active'").get(p.id) as { health_id: string; issued_at: string } | undefined;
  const prof = db.prepare('SELECT chronic_conditions_json, allergies_json, baseline_notes FROM patient_profiles WHERE patient_id = ?').get(p.id) as { chronic_conditions_json: string; allergies_json: string; baseline_notes: string } | undefined;
  const meds = db.prepare("SELECT id, drug_name, dose, frequency, status FROM medications WHERE patient_id = ? ORDER BY status ASC, started_at DESC").all(p.id);
  const active = db.prepare("SELECT COUNT(*) AS c FROM sharing_sessions WHERE patient_id = ? AND revoked_at IS NULL AND expires_at > ?").get(p.id, new Date().toISOString()) as { c: number };
  const docs = db.prepare('SELECT COUNT(*) AS c FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL').get(p.id) as { c: number };
  return {
    patient_id: p.id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    health_id: hid?.health_id ?? null,
    health_id_issued_at: hid?.issued_at ?? p.created_at,
    date_of_birth: p.date_of_birth,
    gender: p.gender,
    blood_group: p.blood_group,
    emergency_contact_name: p.emergency_contact_name ?? '',
    emergency_contact_phone: p.emergency_contact_phone ?? '',
    allergies: parseList(prof?.allergies_json),
    conditions: parseList(prof?.chronic_conditions_json),
    notes: prof?.baseline_notes ?? '',
    medications: meds,
    active_sharing_sessions: active.c,
    document_count: docs.c,
  };
}

// Hospital and insurer access requests: the patient approves, narrows or declines. Nothing without
// patient permission. Approved access ends by itself on its expiry date.
router.get('/access-requests', (req: AuthedRequest, res) => {
  const patient = patientFor(req.user!.id);
  if (!patient) return res.status(404).json({ error: 'Patient not found.' });
  expireDueAccess();
  const rows = (db.prepare(`
    SELECT ar.id, ar.status, ar.created_at, ar.decided_at, ar.purpose, ar.purpose_note, ar.categories_json, ar.granted_categories_json,
           ar.requested_days, ar.expires_at, ar.end_reason, h.name AS hospital_name, h.city AS hospital_city, h.org_type
    FROM access_requests ar JOIN hospitals h ON h.id = ar.hospital_id
    WHERE ar.patient_id = ? ORDER BY ar.created_at DESC LIMIT 100
  `).all(patient.id) as any[]).map((r) => ({
    id: r.id, status: r.status, created_at: r.created_at, decided_at: r.decided_at, hospital_name: r.hospital_name, hospital_city: r.hospital_city, org_type: r.org_type,
    purpose: r.purpose, purpose_label: PURPOSES[r.purpose] ?? r.purpose, purpose_note: r.purpose_note,
    categories: parseCats(r.categories_json), granted_categories: r.granted_categories_json ? parseCats(r.granted_categories_json) : null,
    requested_days: r.requested_days, expires_at: r.expires_at, end_reason: r.end_reason,
  }));
  res.json({ requests: rows, purposes: PURPOSES, durations: DURATIONS });
});

router.post('/access-requests/:id/decide', rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const patient = patientFor(req.user!.id);
  if (!patient) return res.status(404).json({ error: 'Patient not found.' });
  expireDueAccess();
  const body = req.body as { decision?: string; days?: number; categories?: string[] };
  const decision = body.decision;
  if (decision !== 'approved' && decision !== 'denied' && decision !== 'revoked') {
    return res.status(400).json({ error: 'decision must be approved, denied or revoked.' });
  }
  const row = db.prepare('SELECT id, status, hospital_id, purpose, categories_json, requested_days FROM access_requests WHERE id = ? AND patient_id = ?')
    .get(req.params.id, patient.id) as { id: string; status: string; hospital_id: string; purpose: string; categories_json: string; requested_days: number } | undefined;
  if (!row) return res.status(404).json({ error: 'Request not found.' });
  if (row.status === 'pending' && decision === 'revoked') return res.status(400).json({ error: 'Only granted access can be revoked.' });
  if (row.status === 'approved' && decision !== 'revoked') return res.status(400).json({ error: 'Access already granted; revoke it instead.' });
  if (row.status === 'denied' || row.status === 'revoked') return res.status(400).json({ error: 'This request is already closed. The organisation must ask again.' });
  const now = new Date();
  if (decision === 'approved') {
    const asked = parseCats(row.categories_json);
    const askedSet = asked.length ? asked : [...CATEGORIES];
    const chosen = Array.isArray(body.categories) ? body.categories.filter((c) => askedSet.includes(c)) : askedSet;
    if (chosen.length === 0) return res.status(400).json({ error: 'Choose at least one record type to share, or decline.' });
    const days = body.days === undefined ? row.requested_days : Number(body.days);
    if (!(DURATIONS as readonly number[]).includes(days) || days > row.requested_days) return res.status(400).json({ error: 'Pick a duration that is not longer than what was asked.' });
    const expires = new Date(now.getTime() + days * 86_400_000).toISOString();
    db.prepare("UPDATE access_requests SET status = 'approved', decided_at = ?, expires_at = ?, granted_categories_json = ? WHERE id = ?")
      .run(now.toISOString(), expires, JSON.stringify(chosen), row.id);
    recordConsentEvent({ patient_id: patient.id, org_id: row.hospital_id, access_request_id: row.id, actor_user_id: req.user!.id, actor_role: 'patient', event: 'approved', purpose: row.purpose, detail: `${chosen.length} of ${askedSet.length} record type(s), ${days} day(s)`, ip: req.ip });
    return res.json({ ok: true, status: 'approved', expires_at: expires });
  }
  db.prepare('UPDATE access_requests SET status = ?, decided_at = ?, end_reason = ? WHERE id = ?')
    .run(decision, now.toISOString(), decision === 'revoked' ? 'patient_revoked' : 'patient_declined', row.id);
  recordConsentEvent({ patient_id: patient.id, org_id: row.hospital_id, access_request_id: row.id, actor_user_id: req.user!.id, actor_role: 'patient', event: decision === 'denied' ? 'declined' : 'revoked', purpose: row.purpose, ip: req.ip });
  res.json({ ok: true, status: decision });
});

// Access history: one plain list of everything that touched this patient's records or sharing.
router.get('/access-history', (req: AuthedRequest, res) => {
  const patient = patientFor(req.user!.id);
  if (!patient) return res.status(404).json({ error: 'Patient not found.' });
  expireDueAccess();
  const items: Array<{ ts: string; kind: string; title: string; detail: string; result: 'ok' | 'blocked' | 'info' }> = [];
  const ev = db.prepare(`SELECT ce.ts, ce.event, ce.purpose, ce.detail, ce.actor_role, h.name AS org FROM consent_events ce LEFT JOIN hospitals h ON h.id = ce.org_id
    WHERE ce.patient_id = ? ORDER BY ce.ts DESC LIMIT 300`).all(patient.id) as any[];
  const EV: Record<string, string> = { requested: 'asked for access', approved: 'access approved by you', declined: 'request declined by you', revoked: 'access taken back by you', expired: 'access ended (time ran out)', records_viewed: 'opened your record list' };
  for (const e of ev) items.push({ ts: e.ts, kind: 'organisation', title: `${e.org ?? 'An organisation'}: ${EV[e.event] ?? e.event}`, detail: [PURPOSES[e.purpose] ?? '', e.detail].filter(Boolean).join(' · '), result: 'info' });
  const logs = db.prepare(`SELECT l.accessed_at, l.event_type, l.status, s.label FROM sharing_access_logs l LEFT JOIN sharing_sessions s ON s.id = l.sharing_session_id
    WHERE l.patient_id = ? ORDER BY l.accessed_at DESC LIMIT 300`).all(patient.id) as any[];
  for (const l of logs) {
    const good = l.status === 'ok' || l.status === 'granted';
    const what = l.event_type === 'revoked_by_patient' ? 'stopped by you' : l.event_type === 'document_viewed' ? 'a document was opened' : l.event_type === 'viewed' ? 'opened' : good ? 'opened' : 'blocked';
    items.push({ ts: l.accessed_at, kind: 'qr', title: `QR link "${l.label ?? 'removed link'}": ${what}`, detail: good ? '' : `Reason: ${String(l.status).replace(/_/g, ' ')}`, result: l.event_type === 'revoked_by_patient' ? 'info' : good ? 'ok' : 'blocked' });
  }
  const added = db.prepare(`SELECT created_at, title, facility_name FROM medical_documents WHERE patient_id = ? AND source_hospital_id IS NOT NULL ORDER BY created_at DESC LIMIT 100`).all(patient.id) as any[];
  for (const d of added) items.push({ ts: d.created_at, kind: 'upload', title: `${d.facility_name} added a report`, detail: d.title, result: 'info' });
  items.sort((a, b) => (a.ts < b.ts ? 1 : -1));
  const now = new Date().toISOString();
  const grants = db.prepare(`SELECT ar.id, ar.purpose, ar.expires_at, ar.categories_json, ar.granted_categories_json, h.name AS org FROM access_requests ar JOIN hospitals h ON h.id = ar.hospital_id
    WHERE ar.patient_id = ? AND ar.status = 'approved'`).all(patient.id) as any[];
  const qr = db.prepare('SELECT id, label, expires_at FROM sharing_sessions WHERE patient_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY expires_at').all(patient.id, now) as any[];
  res.json({
    items: items.slice(0, 200),
    active: {
      organisations: grants.map((g) => ({ id: g.id, org: g.org, purpose: PURPOSES[g.purpose] ?? g.purpose, expires_at: g.expires_at, categories: parseCats(g.granted_categories_json ?? g.categories_json) })),
      qr_links: qr,
    },
  });
});

// Honest storage usage for the UI (no inflated per-user claims).
router.get('/storage', (req: AuthedRequest, res) => {
  const patient = patientFor(req.user!.id);
  if (!patient) return res.status(404).json({ error: 'Patient not found.' });
  const quota = Number(process.env.PATIENT_QUOTA_BYTES || 1024 ** 3);
  res.json({ quota_bytes: quota, ...storageFor(patient.id) });
});

router.get('/profile', (req: AuthedRequest, res) => {
  const profile = buildProfile(req.user!.id);
  if (!profile) return res.status(404).json({ error: 'Patient profile not found.' });
  res.json(profile);
});

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];
const ProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD.').refine((d) => {
    const t = Date.parse(d); return !Number.isNaN(t) && t <= Date.now() && t > Date.parse('1900-01-01');
  }, 'Enter a valid date of birth.'),
  gender: z.string().trim().min(1).max(30),
  blood_group: z.enum(BLOOD as [string, ...string[]]),
  emergency_contact_name: z.string().trim().max(120).default(''),
  emergency_contact_phone: z.string().trim().max(25).regex(/^[0-9+()\-\s]*$/, 'Emergency phone has invalid characters.').default(''),
  allergies: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  conditions: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  notes: z.string().max(2000).default(''),
});

router.put('/profile', rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const p = patientFor(req.user!.id);
  if (!p) return res.status(404).json({ error: 'Patient profile not found.' });
  const parsed = ProfileSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile.' });
  const d = parsed.data;
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(d.full_name, req.user!.id);
  db.prepare('UPDATE patients SET date_of_birth = ?, gender = ?, blood_group = ?, emergency_contact_name = ?, emergency_contact_phone = ? WHERE id = ?')
    .run(d.date_of_birth, d.gender, d.blood_group, d.emergency_contact_name || null, d.emergency_contact_phone || null, p.id);
  const exists = db.prepare('SELECT id FROM patient_profiles WHERE patient_id = ?').get(p.id);
  if (exists) {
    db.prepare('UPDATE patient_profiles SET chronic_conditions_json = ?, allergies_json = ?, baseline_notes = ?, updated_at = ? WHERE patient_id = ?')
      .run(JSON.stringify(d.conditions), JSON.stringify(d.allergies), d.notes, now, p.id);
  } else {
    db.prepare('INSERT INTO patient_profiles (id, patient_id, chronic_conditions_json, allergies_json, baseline_notes, updated_at) VALUES (?,?,?,?,?,?)')
      .run(`prof-${crypto.randomUUID()}`, p.id, JSON.stringify(d.conditions), JSON.stringify(d.allergies), d.notes, now);
  }
  auditEvent({ actor: req.user!.id, action: 'PROFILE_UPDATED', subject: p.id, ip: req.ip });
  res.json(buildProfile(req.user!.id));
});

const MedSchema = z.object({
  drug_name: z.string().trim().min(1).max(120),
  dose: z.string().trim().max(60).default(''),
  frequency: z.string().trim().max(120).default(''),
});

router.post('/medications', rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const p = patientFor(req.user!.id);
  if (!p) return res.status(404).json({ error: 'Patient profile not found.' });
  const parsed = MedSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter the medicine name (dose and how often are optional).' });
  const id = `med-${crypto.randomUUID()}`;
  db.prepare(`INSERT INTO medications (id, patient_id, document_id, drug_name, dose, route, frequency, duration, prescribed_by, started_at, status)
              VALUES (?, ?, NULL, ?, ?, 'Oral', ?, '', 'Added by patient', ?, 'active')`)
    .run(id, p.id, parsed.data.drug_name, parsed.data.dose, parsed.data.frequency, new Date().toISOString().slice(0, 10));
  res.status(201).json({ id });
});

router.patch('/medications/:id', rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const p = patientFor(req.user!.id);
  const parsed = z.object({ status: z.enum(['active', 'stopped']) }).safeParse(req.body);
  if (!p || !parsed.success) return res.status(400).json({ error: 'Invalid request.' });
  const r = db.prepare('UPDATE medications SET status = ? WHERE id = ? AND patient_id = ?').run(parsed.data.status, req.params.id, p.id);
  if (!r.changes) return res.status(404).json({ error: 'Medicine not found.' });
  res.json({ updated: true });
});

router.delete('/medications/:id', rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const p = patientFor(req.user!.id);
  if (!p) return res.status(404).json({ error: 'Patient profile not found.' });
  const r = db.prepare('DELETE FROM medications WHERE id = ? AND patient_id = ?').run(req.params.id, p.id);
  if (!r.changes) return res.status(404).json({ error: 'Medicine not found.' });
  res.json({ deleted: true });
});

// Support and account requests (read by the administrator, who never sees medical content).
const SupportSchema = z.object({
  category: z.enum(['help', 'bug', 'privacy', 'account_deletion']).default('help'),
  subject: z.string().trim().min(3).max(150),
  description: z.string().trim().min(5).max(3000),
});

router.post('/support', rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const parsed = SupportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Add a short subject and a few words about what you need.' });
  const id = `tkt-${crypto.randomUUID()}`;
  db.prepare('INSERT INTO support_tickets (id, user_id, category, subject, description, status, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, req.user!.id, parsed.data.category, parsed.data.subject, parsed.data.description, 'open', new Date().toISOString());
  auditEvent({ actor: req.user!.id, action: 'SUPPORT_REQUEST', subject: id, detail: parsed.data.category, ip: req.ip });
  res.status(201).json({ id });
});

router.get('/support', (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT id, category, subject, status, created_at FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.user!.id);
  res.json({ requests: rows });
});

// ---------------------------------------------------------------------------
// Your data: download everything the app holds about you, or delete the account yourself.
// ---------------------------------------------------------------------------
router.get('/export', rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const profile = buildProfile(req.user!.id);
  if (!profile) return res.status(404).json({ error: 'Patient profile not found.' });
  const pid = profile.patient_id;
  const documents = db.prepare(
    'SELECT title, category, document_date, mime_type, file_size_bytes, sha256_hash, created_at FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL ORDER BY document_date DESC'
  ).all(pid);
  const sharing_sessions = db.prepare(
    'SELECT label, purpose, scopes_json, expires_at, revoked_at, created_at, access_count, last_accessed_at FROM sharing_sessions WHERE patient_id = ? ORDER BY created_at DESC'
  ).all(pid).map((r) => { const x = r as Record<string, unknown>; const { scopes_json, ...rest } = x; return { ...rest, shared_fields: parseList(scopes_json) }; });
  const access_history = db.prepare(
    'SELECT event_type, status, accessed_at FROM sharing_access_logs WHERE patient_id = ? ORDER BY accessed_at DESC LIMIT 5000'
  ).all(pid);
  const support_requests = db.prepare('SELECT category, subject, description, status, created_at FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  auditEvent({ actor: req.user!.id, action: 'DATA_EXPORTED', subject: pid, ip: req.ip });
  res.setHeader('Content-Disposition', 'attachment; filename="swasthya-my-data.json"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({
    exported_at: new Date().toISOString(),
    note: 'Your uploaded files are not inside this file. Download them one by one from My Records before deleting your account.',
    profile, documents, sharing_sessions, access_history, support_requests,
  });
});

// Self-service account deletion. Signing in again is required (password), then everything personal
// is removed at once: files are erased (key destroyed and file removed), profile data is deleted,
// all QR links stop working and the account can no longer sign in. Only the minimum (an anonymous
// stub row plus the tamper-evident audit trail, which holds no medical content) stays.
router.post('/delete-account', rateLimit(5, 10 * 60_000), async (req: AuthedRequest, res) => {
  const password = String(req.body?.password || '');
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string } | undefined;
  if (!row || !password || !(await verifyPassword(password, row.password_hash))) {
    return res.status(403).json({ error: 'Password is incorrect.' });
  }
  const p = patientFor(req.user!.id);
  const now = new Date().toISOString();
  const files: string[] = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    if (p) {
      const docs = db.prepare('SELECT id, storage_path FROM medical_documents WHERE patient_id = ?').all(p.id) as Array<{ id: string; storage_path: string }>;
      for (const d of docs) files.push(d.storage_path);
      db.prepare("UPDATE medical_documents SET deleted_at = COALESCE(deleted_at, ?), wrapped_dek = NULL, raw_extracted_text = '[erased]', title = 'Deleted', facility_name = '' WHERE patient_id = ?").run(now, p.id);
      for (const t of ['medical_records', 'clinical_observations', 'diagnoses', 'medications', 'sharing_consents']) {
        db.prepare(`DELETE FROM ${t} WHERE patient_id = ?`).run(p.id);
      }
      db.prepare('UPDATE sharing_sessions SET revoked_at = COALESCE(revoked_at, ?), label = ?, purpose = ?, pin_hash = NULL WHERE patient_id = ?').run(now, 'Deleted', '', p.id);
      db.prepare("UPDATE patient_profiles SET chronic_conditions_json = '[]', allergies_json = '[]', baseline_notes = '', updated_at = ? WHERE patient_id = ?").run(now, p.id);
      db.prepare("UPDATE patients SET date_of_birth = '1900-01-01', gender = '', blood_group = 'Unknown', emergency_contact_name = NULL, emergency_contact_phone = NULL, govt_id_type = NULL, govt_id_last4 = NULL, govt_id_hash = NULL WHERE id = ?").run(p.id);
      db.prepare("UPDATE patient_health_ids SET status = 'closed' WHERE patient_id = ?").run(p.id);
    }
    db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(req.user!.id);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(req.user!.id);
    db.prepare("UPDATE support_tickets SET description = '[removed]', subject = 'Removed', status = CASE WHEN status IN ('open','in_progress') THEN 'closed' ELSE status END WHERE user_id = ?").run(req.user!.id);
    db.prepare(
      "UPDATE users SET status = 'deleted', email = NULL, phone = NULL, full_name = 'Deleted account', password_hash = ?, totp_enabled = 0, totp_secret_wrapped = NULL, sessions_valid_after = ? WHERE id = ?"
    ).run(`$deleted$${crypto.randomUUID()}`, now, req.user!.id);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    console.error('[delete-account] failed:', e instanceof Error ? e.name : 'error');
    return res.status(500).json({ error: 'Could not delete the account. Nothing was changed. Please try again.' });
  }
  const root = path.resolve(UPLOAD_ROOT) + path.sep;
  for (const f of files) {
    const abs = path.resolve(f);
    if (abs.startsWith(root)) fs.rmSync(abs, { force: true });
  }
  auditEvent({ actor: req.user!.id, action: 'ACCOUNT_DELETED_BY_USER', subject: req.user!.id, ip: req.ip });
  endSession(req, res);
  res.json({ deleted: true });
});

export default router;
