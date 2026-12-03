import { Router } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db, UPLOAD_ROOT } from '../db.ts';
import { requireAuth, requireApprovedProfile, rateLimit, type AuthedRequest } from '../middleware/auth.ts';
import { documentStream, touchAccessed } from '../services/compression.ts';
import { auditEvent } from '../services/auditChain.ts';
import { SERVABLE_MIME } from '../services/fileTypes.ts';

/**
 * Scoped, expirable, revocable QR sharing.
 * - The QR holds only an opaque 256-bit random token inside a URL. No health data.
 * - Only the SHA-256 of the token is stored.
 * - Each session lists exactly which categories (and which documents) may be seen.
 */
export const SCOPES = ['identity', 'emergency_contact', 'blood_group', 'allergies', 'conditions', 'medications', 'documents'] as const;
type Scope = (typeof SCOPES)[number];

const MIN_MINUTES = 5;
const MAX_MINUTES = 60 * 24 * 30;

export const patientRouter = Router();
export const accessRouter = Router();

function hashToken(token: string) {
  // Keyed hash: a leaked database alone is not enough to check guessed tokens.
  return crypto.createHmac('sha256', process.env.TOKEN_HASH_PEPPER || 'swasthya-token-hash').update(token).digest('hex');
}
function clientHash(ip: string | undefined) {
  return crypto.createHash('sha256').update(`${ip || ''}|swasthya-log`).digest('hex').slice(0, 16);
}
function publicBase(req: import('express').Request) {
  const env = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (env) return env;
  return `${req.protocol}://${req.get('host')}`;
}
function patientFor(req: AuthedRequest) {
  return db.prepare('SELECT id FROM patients WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
}
function logAccess(sessionId: string | null, patientId: string | null, eventType: string, status: string, req: import('express').Request) {
  db.prepare(
    `INSERT INTO sharing_access_logs (id, sharing_session_id, patient_id, event_type, status, client_hash, user_agent, accessed_at)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(`sal-${crypto.randomUUID()}`, sessionId, patientId, eventType, status, clientHash(req.ip), String(req.get('user-agent') || '').slice(0, 160), new Date().toISOString());
}

type SessionRow = {
  id: string; patient_id: string; label: string; purpose: string; scopes_json: string; document_ids_json: string;
  pin_hash: string | null; expires_at: string; revoked_at: string | null; created_at: string; access_count: number; last_accessed_at: string | null;
};
function statusOf(s: Pick<SessionRow, 'expires_at' | 'revoked_at'>): 'active' | 'expired' | 'revoked' {
  if (s.revoked_at) return 'revoked';
  return new Date(s.expires_at).getTime() <= Date.now() ? 'expired' : 'active';
}

const CreateSchema = z.object({
  label: z.string().trim().min(1).max(80),
  purpose: z.string().trim().max(200).default(''),
  scopes: z.array(z.enum(SCOPES)).min(1),
  document_ids: z.array(z.string().min(1).max(100)).max(20).default([]),
  expires_in_minutes: z.number().int().min(MIN_MINUTES).max(MAX_MINUTES),
  pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits').optional(),
  consent: z.literal(true),
});

patientRouter.post('/', requireAuth, requireApprovedProfile, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
  const patient = patientFor(req);
  if (!patient) return res.status(403).json({ error: 'Only patients can create sharing sessions.' });
  const parsed = CreateSchema.safeParse(req.body);
  if (!parsed.success) {
    const consentMissing = parsed.error.issues.some((i) => i.path[0] === 'consent');
    return res.status(400).json({ error: consentMissing ? 'You must confirm consent before sharing.' : parsed.error.issues[0]?.message || 'Invalid request.' });
  }
  const d = parsed.data;
  const scopes = [...new Set(d.scopes)];
  let docIds: string[] = [];
  if (scopes.includes('documents')) {
    docIds = [...new Set(d.document_ids)];
    if (docIds.length === 0) return res.status(400).json({ error: 'Choose at least one document, or remove "documents" from what you share.' });
    const owned = db
      .prepare(`SELECT id FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL AND id IN (${docIds.map(() => '?').join(',')})`)
      .all(patient.id, ...docIds) as { id: string }[];
    if (owned.length !== docIds.length) return res.status(400).json({ error: 'One or more selected documents were not found in your records.' });
  }
  const token = crypto.randomBytes(32).toString('base64url');
  const id = `shr-${crypto.randomUUID()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + d.expires_in_minutes * 60_000).toISOString();
  const pinHash = d.pin ? await bcrypt.hash(d.pin, 10) : null;
  db.prepare(
    `INSERT INTO sharing_sessions (id, patient_id, token_hash, label, purpose, scopes_json, document_ids_json, pin_hash, expires_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(id, patient.id, hashToken(token), d.label, d.purpose, JSON.stringify(scopes), JSON.stringify(docIds), pinHash, expiresAt, now.toISOString());
  db.prepare('INSERT INTO sharing_consents (id, patient_id, sharing_session_id, consent_type, created_at) VALUES (?,?,?,?,?)')
    .run(`con-${crypto.randomUUID()}`, patient.id, id, 'patient_authorised_sharing', now.toISOString());
  auditEvent({ actor: req.user!.id, action: 'sharing.created', subject: id, ip: req.ip });
  const url = `${publicBase(req)}/health-access/${token}`;
  const qr = await QRCode.toDataURL(url, { width: 360, margin: 2, color: { dark: '#0B2545', light: '#FFFFFF' } });
  res.status(201).json({
    id, label: d.label, scopes, expires_at: expiresAt, pin_protected: !!pinHash,
    url, qr_data_url: qr,
    note: 'This link is shown once. It is not stored in readable form. Revoke it any time.',
  });
});

patientRouter.get('/', requireAuth, (req: AuthedRequest, res) => {
  const patient = patientFor(req);
  if (!patient) return res.status(403).json({ error: 'Only patients have sharing sessions.' });
  const rows = db.prepare('SELECT * FROM sharing_sessions WHERE patient_id = ? ORDER BY created_at DESC LIMIT 100').all(patient.id) as SessionRow[];
  res.json({
    sessions: rows.map((s) => ({
      id: s.id, label: s.label, purpose: s.purpose, scopes: JSON.parse(s.scopes_json), document_count: (JSON.parse(s.document_ids_json) as string[]).length,
      pin_protected: !!s.pin_hash, status: statusOf(s), expires_at: s.expires_at, revoked_at: s.revoked_at, created_at: s.created_at,
      access_count: s.access_count, last_accessed_at: s.last_accessed_at,
    })),
  });
});

patientRouter.post('/:id/revoke', requireAuth, rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const patient = patientFor(req);
  if (!patient) return res.status(403).json({ error: 'Only patients can revoke sharing sessions.' });
  const row = db.prepare('SELECT id, revoked_at FROM sharing_sessions WHERE id = ? AND patient_id = ?').get(req.params.id, patient.id) as { id: string; revoked_at: string | null } | undefined;
  if (!row) return res.status(404).json({ error: 'Sharing session not found.' });
  if (!row.revoked_at) {
    db.prepare('UPDATE sharing_sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    logAccess(row.id, patient.id, 'revoked_by_patient', 'ok', req);
    auditEvent({ actor: req.user!.id, action: 'sharing.revoked', subject: row.id, ip: req.ip });
  }
  res.json({ ok: true, status: 'revoked' });
});

patientRouter.post('/revoke-all', requireAuth, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const patient = patientFor(req);
  if (!patient) return res.status(403).json({ error: 'Only patients can revoke sharing sessions.' });
  const r = db.prepare('UPDATE sharing_sessions SET revoked_at = ? WHERE patient_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), patient.id);
  auditEvent({ actor: req.user!.id, action: 'sharing.revoked_all', subject: patient.id, ip: req.ip });
  res.json({ ok: true, revoked: Number(r.changes) });
});

patientRouter.get('/history', requireAuth, (req: AuthedRequest, res) => {
  const patient = patientFor(req);
  if (!patient) return res.status(403).json({ error: 'Only patients have access history.' });
  const rows = db
    .prepare(
      `SELECT l.id, l.event_type, l.status, l.accessed_at, l.user_agent, s.label AS session_label
       FROM sharing_access_logs l LEFT JOIN sharing_sessions s ON s.id = l.sharing_session_id
       WHERE l.patient_id = ? ORDER BY l.accessed_at DESC LIMIT 200`
    )
    .all(patient.id);
  res.json({ events: rows });
});

patientRouter.get('/documents', requireAuth, (req: AuthedRequest, res) => {
  const patient = patientFor(req);
  if (!patient) return res.status(403).json({ error: 'Only patients have documents.' });
  res.json({
    documents: db.prepare('SELECT id, title, category, document_date FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL ORDER BY document_date DESC LIMIT 200').all(patient.id),
  });
});

/* ----------------------------- Viewer (no account) ----------------------------- */

const GENERIC_INVALID = 'This sharing link is not valid.';

type Resolved =
  | { ok: true; session: SessionRow }
  | { ok: false; status: number; code: 'invalid' | 'expired' | 'revoked' | 'pin_required' | 'pin_wrong'; message: string; sessionId?: string; patientId?: string };

function resolveSession(req: import('express').Request, token: unknown, pin: unknown): Resolved {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return { ok: false, status: 404, code: 'invalid', message: GENERIC_INVALID };
  }
  const s = db.prepare('SELECT * FROM sharing_sessions WHERE token_hash = ?').get(hashToken(token)) as SessionRow | undefined;
  if (!s) return { ok: false, status: 404, code: 'invalid', message: GENERIC_INVALID };
  const st = statusOf(s);
  if (st === 'revoked') return { ok: false, status: 410, code: 'revoked', message: 'The patient has revoked this link. No information is available.', sessionId: s.id, patientId: s.patient_id };
  if (st === 'expired') return { ok: false, status: 410, code: 'expired', message: 'This link has expired. Ask the patient for a new one.', sessionId: s.id, patientId: s.patient_id };
  if (s.pin_hash) {
    if (typeof pin !== 'string' || pin === '') return { ok: false, status: 401, code: 'pin_required', message: 'Enter the PIN the patient gave you.', sessionId: s.id, patientId: s.patient_id };
    if (!bcrypt.compareSync(pin, s.pin_hash)) return { ok: false, status: 401, code: 'pin_wrong', message: 'That PIN is not correct.', sessionId: s.id, patientId: s.patient_id };
  }
  return { ok: true, session: s };
}

function failure(req: import('express').Request, res: import('express').Response, r: Extract<Resolved, { ok: false }>, event: string) {
  logAccess(r.sessionId ?? null, r.patientId ?? null, event, r.code, req);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(r.status).json({ error: r.message, code: r.code });
}

accessRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

accessRouter.post('/open', rateLimit(30, 60_000), (req, res) => {
  const r = resolveSession(req, req.body?.token, req.body?.pin);
  if (!r.ok) return failure(req, res, r, 'open_denied');
  const s = r.session;
  const scopes = JSON.parse(s.scopes_json) as Scope[];
  const docIds = JSON.parse(s.document_ids_json) as string[];
  const out: Record<string, unknown> = {
    session: { label: s.label, purpose: s.purpose, expires_at: s.expires_at, scopes },
    notice: 'Shown with the patient\u2019s permission. This information is entered by the patient and has not been verified by Swasthya or a clinician. Do not copy or share it further.',
  };
  const base = db
    .prepare(
      `SELECT p.id, p.date_of_birth, p.gender, p.blood_group, p.emergency_contact_name, p.emergency_contact_phone, u.full_name, h.health_id
       FROM patients p JOIN users u ON u.id = p.user_id JOIN patient_health_ids h ON h.patient_id = p.id AND h.status = 'active' WHERE p.id = ?`
    )
    .get(s.patient_id) as Record<string, string | null> | undefined;
  if (!base) return failure(req, res, { ok: false, status: 404, code: 'invalid', message: GENERIC_INVALID, sessionId: s.id, patientId: s.patient_id }, 'open_denied');
  // The patient's name is always the identity context; other identity fields need the scope.
  out.patient = { full_name: base.full_name };
  if (scopes.includes('identity')) Object.assign(out.patient as object, { health_id: base.health_id, date_of_birth: base.date_of_birth, gender: base.gender });
  if (scopes.includes('blood_group')) out.blood_group = base.blood_group;
  if (scopes.includes('emergency_contact')) out.emergency_contact = { name: base.emergency_contact_name, phone: base.emergency_contact_phone };
  if (scopes.includes('allergies') || scopes.includes('conditions')) {
    const prof = db.prepare('SELECT chronic_conditions_json, allergies_json FROM patient_profiles WHERE patient_id = ?').get(s.patient_id) as { chronic_conditions_json: string; allergies_json: string } | undefined;
    if (scopes.includes('allergies')) out.allergies = prof ? JSON.parse(prof.allergies_json) : [];
    if (scopes.includes('conditions')) out.conditions = prof ? JSON.parse(prof.chronic_conditions_json) : [];
  }
  if (scopes.includes('medications')) {
    out.medications = db.prepare("SELECT drug_name, dose, frequency FROM medications WHERE patient_id = ? AND status = 'active' ORDER BY drug_name").all(s.patient_id);
  }
  if (scopes.includes('documents') && docIds.length) {
    out.documents = db
      .prepare(`SELECT id, title, category, document_date FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL AND id IN (${docIds.map(() => '?').join(',')})`)
      .all(s.patient_id, ...docIds);
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE sharing_sessions SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?').run(now, s.id);
  logAccess(s.id, s.patient_id, 'viewed', 'granted', req);
  out.accessed_at = now;
  res.json(out);
});

accessRouter.post('/document', rateLimit(30, 60_000), (req, res) => {
  const r = resolveSession(req, req.body?.token, req.body?.pin);
  if (!r.ok) return failure(req, res, r, 'document_denied');
  const s = r.session;
  const scopes = JSON.parse(s.scopes_json) as Scope[];
  const docIds = JSON.parse(s.document_ids_json) as string[];
  const docId = String(req.body?.document_id || '');
  if (!scopes.includes('documents') || !docIds.includes(docId)) {
    logAccess(s.id, s.patient_id, 'document_denied', 'not_in_scope', req);
    return res.status(403).json({ error: 'That document was not shared with you.' });
  }
  const doc = db.prepare('SELECT * FROM medical_documents WHERE id = ? AND patient_id = ? AND deleted_at IS NULL').get(docId, s.patient_id) as
    | { id: string; storage_path: string; mime_type: string; title: string; compressed: number; enc_version: number; wrapped_dek: string | null; kek_id: string | null; file_size_bytes: number } | undefined;
  if (!doc) return res.status(404).json({ error: 'Document is unavailable.' });
  const resolved = path.resolve(doc.storage_path);
  if (!resolved.startsWith(path.resolve(UPLOAD_ROOT) + path.sep) || !fs.existsSync(resolved)) return res.status(404).json({ error: 'Document file is unavailable.' });
  logAccess(s.id, s.patient_id, 'document_viewed', 'granted', req);
  const mime = SERVABLE_MIME.has(doc.mime_type) ? doc.mime_type : 'application/octet-stream';
  res.setHeader('Content-Type', mime === 'text/plain' ? 'text/plain; charset=utf-8' : mime);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', `inline; filename="${doc.title.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'document'}"`);
  if (doc.enc_version === 1 && doc.wrapped_dek && doc.kek_id) {
    res.setHeader('Content-Length', String(doc.file_size_bytes));
    touchAccessed(doc.id);
    const src = documentStream({ ...doc, compressed: (doc as any).compressed } as any, resolved);
    src.on('error', () => res.destroy());
    return src.pipe(res);
  }
  fs.createReadStream(resolved).pipe(res);
});
