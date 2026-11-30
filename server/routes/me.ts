// ---------------------------------------------------------------------------
// The signed-in patient's own profile, medications, health card data and support requests.
// ---------------------------------------------------------------------------
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.ts';
import { auditEvent } from '../services/auditChain.ts';
import { requireAuth, requireRole, rateLimit, type AuthedRequest } from '../middleware/auth.ts';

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

router.post('/delete-request', rateLimit(5, 60_000), (req: AuthedRequest, res) => {
  const open = db.prepare("SELECT id FROM support_tickets WHERE user_id = ? AND category = 'account_deletion' AND status IN ('open','in_progress')").get(req.user!.id);
  if (open) return res.status(409).json({ error: 'You already have an account deletion request open.' });
  const id = `tkt-${crypto.randomUUID()}`;
  db.prepare('INSERT INTO support_tickets (id, user_id, category, subject, description, status, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, req.user!.id, 'account_deletion', 'Account deletion request', 'The user asked for their account and records to be deleted.', 'open', new Date().toISOString());
  auditEvent({ actor: req.user!.id, action: 'ACCOUNT_DELETION_REQUESTED', subject: id, ip: req.ip });
  res.status(201).json({ id });
});

export default router;
