// ---------------------------------------------------------------------------
// Administrator API. Operational view only: account status, QR session activity, access audit and
// support requests. Nothing here returns medical content (documents, conditions, medications).
// Every privileged action is written to the tamper-evident audit chain.
// ---------------------------------------------------------------------------
import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { db, UPLOAD_ROOT } from '../db.ts';
import { verifyAuditChain, auditEvent } from '../services/auditChain.ts';
import { queueStats } from '../services/jobs.ts';
import { alertsConfigured } from '../services/alerts.ts';
import { emailProvider } from '../services/email.ts';
import { mailProviderNote } from '../services/mailer.ts';
import { keys } from '../services/keyManagement.ts';
import { requireAuth, requireRole, type AuthedRequest } from '../middleware/auth.ts';
import { compressIdleDocuments } from '../services/compression.ts';
import { expireDueAccess } from '../services/consent.ts';

const router = Router();
const admin = [requireAuth, requireRole('super_admin')] as const;

router.get('/overview', ...admin, (_req: AuthedRequest, res) => {
  const n = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const now = new Date().toISOString();
  res.json({
    counts: {
      users: n("SELECT COUNT(*) AS c FROM users WHERE role = 'patient'"),
      active_users: n("SELECT COUNT(*) AS c FROM users WHERE role = 'patient' AND status = 'active'"),
      suspended_users: n("SELECT COUNT(*) AS c FROM users WHERE role = 'patient' AND status <> 'active'"),
      active_sessions: n(`SELECT COUNT(*) AS c FROM sharing_sessions WHERE revoked_at IS NULL AND expires_at > '${now}'`),
      total_sessions: n('SELECT COUNT(*) AS c FROM sharing_sessions'),
      viewer_accesses: n("SELECT COUNT(*) AS c FROM sharing_access_logs WHERE status = 'success'"),
      open_requests: n("SELECT COUNT(*) AS c FROM support_tickets WHERE status IN ('open','in_progress')"),
    },
  });
});

// Consent funnel for the whole system, straight from the request table. Counts only.
router.get('/consent-metrics', ...admin, (_req: AuthedRequest, res) => {
  expireDueAccess();
  const n = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  res.json({
    requested: n('SELECT COUNT(*) AS c FROM access_requests'),
    waiting: n("SELECT COUNT(*) AS c FROM access_requests WHERE status = 'pending'"),
    active_now: n("SELECT COUNT(*) AS c FROM access_requests WHERE status = 'approved'"),
    approved_ever: n("SELECT COUNT(*) AS c FROM consent_events WHERE event = 'approved'"),
    declined: n("SELECT COUNT(*) AS c FROM access_requests WHERE status = 'denied'"),
    stopped_by_patient: n("SELECT COUNT(*) AS c FROM access_requests WHERE status = 'revoked' AND end_reason = 'patient_revoked'"),
    ended_by_time: n("SELECT COUNT(*) AS c FROM access_requests WHERE status = 'revoked' AND end_reason = 'expired'"),
    record_list_opens: n("SELECT COUNT(*) AS c FROM consent_events WHERE event = 'records_viewed'"),
    audit_rows: n('SELECT COUNT(*) AS c FROM audit_chain'),
  });
});

// Audit export (CSV). Identifiers and event names only, never medical content. The head hash lets
// anyone re-check the chain later.
router.get('/audit-export', ...admin, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT seq, ts, actor_user_id, action, subject, detail, hash FROM audit_chain ORDER BY seq ASC').all() as Array<Record<string, unknown>>;
  const esc = (v: unknown) => { const t = String(v ?? ''); return /^[=+\-@]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const chain = verifyAuditChain();
  const lines = ['seq,time_utc,actor,action,subject,detail,hash', ...rows.map((r) => [r.seq, r.ts, r.actor_user_id, r.action, r.subject, r.detail, r.hash].map(esc).join(','))];
  auditEvent({ actor: req.user!.id, action: 'ADMIN_AUDIT_EXPORT', detail: `${rows.length} rows`, ip: req.ip });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="swasthya-audit.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(lines.join('\n') + `\n# chain ${chain.ok ? 'intact' : 'BROKEN'}; rows ${chain.rows}; head ${chain.head}\n`);
});

router.get('/hospitals', ...admin, (_req, res) => {
  const rows = db.prepare(`
    SELECT h.id, h.name, h.city, h.status, h.created_at, h.org_type, h.verification_status, h.hospital_code,
      (SELECT COUNT(*) FROM users u WHERE u.hospital_id = h.id) AS staff_count,
      (SELECT COUNT(*) FROM medical_documents d WHERE d.source_hospital_id = h.id AND d.deleted_at IS NULL) AS uploads
    FROM hospitals h ORDER BY h.created_at DESC LIMIT 200
  `).all();
  res.json({ hospitals: rows });
});

// Registration review: a hospital is only shown as approved after an administrator looks at it.
// This changes the label on the account, the confirmation email and the PDF; it never gates access
// that the hospital already has, so an existing demo hospital keeps working.
router.post('/hospitals/:id/verify', ...admin, (req: AuthedRequest, res) => {
  const decision = (req.body as { decision?: string }).decision;
  if (decision !== 'approved' && decision !== 'rejected' && decision !== 'pending') {
    return res.status(400).json({ error: 'decision must be approved, rejected or pending.' });
  }
  const r = db.prepare('UPDATE hospitals SET verification_status = ? WHERE id = ?').run(decision, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Hospital not found.' });
  auditEvent({ actor: req.user!.id, action: `HOSPITAL_${decision.toUpperCase()}`, subject: String(req.params.id), ip: req.ip });
  res.json({ ok: true, verification_status: decision });
});

router.patch('/hospitals/:id', ...admin, (req, res) => {
  const status = (req.body as { status?: string }).status;
  if (status !== 'active' && status !== 'suspended') return res.status(400).json({ error: 'status must be active or suspended.' });
  const r = db.prepare('UPDATE hospitals SET status = ? WHERE id = ?').run(status, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Hospital not found.' });
  res.json({ ok: true });
});

// Profile review. New profiles (self sign-up and hospital-made) wait here. This is a manual look by an
// administrator at the details given; it does NOT check the ID with any government service.
router.get('/profiles', ...admin, (req, res) => {
  const st = typeof req.query.status === 'string' ? req.query.status : 'pending';
  const rows = db.prepare(`
    SELECT p.id AS patient_id, u.full_name, p.date_of_birth, p.created_by, p.govt_id_type, p.govt_id_last4,
           p.profile_status, p.profile_requested_at, p.profile_reviewed_at, phi.health_id
    FROM patients p JOIN users u ON u.id = p.user_id
    LEFT JOIN patient_health_ids phi ON phi.patient_id = p.id AND phi.status = 'active'
    WHERE p.profile_status = ? ORDER BY p.profile_requested_at ASC LIMIT 200`).all(st);
  res.json({ profiles: rows });
});

router.post('/profiles/:patientId/decide', ...admin, (req: AuthedRequest, res) => {
  const decision = (req.body as { decision?: string }).decision;
  if (decision !== 'approved' && decision !== 'rejected') return res.status(400).json({ error: 'decision must be approved or rejected.' });
  const r = db.prepare("UPDATE patients SET profile_status = ?, profile_reviewed_at = ? WHERE id = ? AND profile_status = 'pending'")
    .run(decision, new Date().toISOString(), req.params.patientId);
  if (!r.changes) return res.status(404).json({ error: 'No pending profile with that id.' });
  auditEvent({ actor: req.user!.id, action: `PROFILE_${decision.toUpperCase()}`, subject: req.params.patientId, ip: req.ip });
  res.json({ ok: true, status: decision });
});

router.post('/compress-idle', ...admin, async (req, res) => {
  const days = Number((req.body as { idle_days?: number }).idle_days);
  const result = await compressIdleDocuments(Number.isFinite(days) && days >= 0 ? days : undefined);
  res.json(result);
});

router.get('/users', ...admin, (req: AuthedRequest, res) => {
  const q = typeof req.query.q === 'string' ? `%${req.query.q.trim().toLowerCase()}%` : '%';
  const rows = db.prepare(
    `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.is_verified, u.created_at, h.health_id
     FROM users u LEFT JOIN patients p ON p.user_id = u.id
     LEFT JOIN patient_health_ids h ON h.patient_id = p.id AND h.status = 'active'
     WHERE u.role = 'patient' AND (lower(u.full_name) LIKE ? OR lower(COALESCE(u.email,'')) LIKE ? OR lower(COALESCE(h.health_id,'')) LIKE ?)
     ORDER BY u.created_at DESC LIMIT 200`
  ).all(q, q, q);
  res.json({ users: rows });
});

router.patch('/users/:id/status', ...admin, (req: AuthedRequest, res) => {
  const parsed = z.object({ status: z.enum(['active', 'suspended']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Status must be active or suspended.' });
  const u = db.prepare("SELECT id, status FROM users WHERE id = ? AND role = 'patient'").get(req.params.id) as { id: string; status: string } | undefined;
  if (!u) return res.status(404).json({ error: 'User not found.' });
  if (u.status === 'deleted') return res.status(409).json({ error: 'This account was deleted by its owner and cannot be reactivated.' });
  db.prepare('UPDATE users SET status = ?, sessions_valid_after = ? WHERE id = ?').run(parsed.data.status, new Date().toISOString(), req.params.id);
  if (parsed.data.status === 'suspended') {
    db.prepare("UPDATE sharing_sessions SET revoked_at = ? WHERE revoked_at IS NULL AND patient_id IN (SELECT id FROM patients WHERE user_id = ?)").run(new Date().toISOString(), req.params.id);
  }
  auditEvent({ actor: req.user!.id, action: 'ADMIN_USER_STATUS', subject: String(req.params.id), detail: parsed.data.status, ip: req.ip });
  res.json({ updated: true, status: parsed.data.status });
});

// QR sessions: metadata only. No scopes content, no tokens.
router.get('/sessions', ...admin, (_req: AuthedRequest, res) => {
  const now = new Date().toISOString();
  const rows = db.prepare(
    `SELECT s.id, s.label, s.created_at, s.expires_at, s.revoked_at, s.access_count, s.last_accessed_at,
            h.health_id, (s.pin_hash IS NOT NULL) AS pin_protected
     FROM sharing_sessions s LEFT JOIN patient_health_ids h ON h.patient_id = s.patient_id AND h.status = 'active'
     ORDER BY s.created_at DESC LIMIT 200`
  ).all() as Array<{ revoked_at: string | null; expires_at: string }>;
  res.json({
    sessions: rows.map((r) => ({ ...r, state: r.revoked_at ? 'revoked' : r.expires_at <= now ? 'expired' : 'active' })),
  });
});

router.post('/sessions/:id/revoke', ...admin, (req: AuthedRequest, res) => {
  const r = db.prepare('UPDATE sharing_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'No active session found.' });
  auditEvent({ actor: req.user!.id, action: 'ADMIN_SESSION_REVOKED', subject: String(req.params.id), ip: req.ip });
  res.json({ revoked: true });
});

router.get('/access-logs', ...admin, (_req: AuthedRequest, res) => {
  const rows = db.prepare(
    `SELECT l.id, l.event_type, l.status, l.accessed_at, l.sharing_session_id, h.health_id
     FROM sharing_access_logs l LEFT JOIN patient_health_ids h ON h.patient_id = l.patient_id AND h.status = 'active'
     ORDER BY l.accessed_at DESC LIMIT 200`
  ).all();
  res.json({ logs: rows });
});

router.get('/support', ...admin, (_req: AuthedRequest, res) => {
  const rows = db.prepare(
    `SELECT t.id, t.category, t.subject, t.description, t.status, t.admin_notes, t.created_at, u.full_name AS user_name, u.email AS user_email
     FROM support_tickets t JOIN users u ON u.id = t.user_id ORDER BY t.created_at DESC LIMIT 200`
  ).all();
  const messages = db.prepare('SELECT id, name, email, message, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 100').all();
  res.json({ tickets: rows, messages });
});

router.patch('/support/:id', ...admin, (req: AuthedRequest, res) => {
  const parsed = z.object({
    status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
    admin_notes: z.string().max(2000).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid update.' });
  const r = db.prepare('UPDATE support_tickets SET status = ?, admin_notes = COALESCE(?, admin_notes) WHERE id = ?').run(parsed.data.status, parsed.data.admin_notes ?? null, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Request not found.' });
  auditEvent({ actor: req.user!.id, action: 'ADMIN_SUPPORT_UPDATE', subject: String(req.params.id), detail: parsed.data.status, ip: req.ip });
  res.json({ updated: true });
});

// True when the data folder sits on its own mounted volume (so a redeploy keeps it).
function persistentStorage(): boolean | null {
  try { return fs.statSync(UPLOAD_ROOT).dev !== fs.statSync('/').dev; } catch { return null; }
}

router.get('/system', ...admin, (_req: AuthedRequest, res) => {
  const docs = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(file_size_bytes),0) AS bytes FROM medical_documents WHERE deleted_at IS NULL').get() as { n: number; bytes: number };
  let free: number | null = null;
  try { const st = fs.statfsSync(UPLOAD_ROOT); free = Number(st.bavail) * Number(st.bsize); } catch { /* unsupported */ }
  res.json({
    database: 'ok',
    documents: { count: docs.n, total_bytes: docs.bytes },
    disk_free_bytes: free,
    job_queue: queueStats(),
    key_provider: { name: keys.name, production_grade: keys.production_grade },
    persistent_storage: persistentStorage(),
    email_provider: emailProvider(),
    email_provider_note: mailProviderNote(),
    error_alerts: alertsConfigured(),
    uptime_ping: Boolean(process.env.UPTIME_PING_URL),
    audit_chain: verifyAuditChain(),
    uptime_seconds: Math.round(process.uptime()),
  });
});

export default router;
