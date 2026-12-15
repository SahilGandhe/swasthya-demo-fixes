// Administrator view of the registration email system: what was sent, to whom, with what result,
// plus retry, resend, per-category switches and template previews.
// Counts, addresses and statuses only. No email body content is ever returned except the rendered
// preview of a template, which is built from sample or already-sent identifiers.
import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { requireAuth, requireRole, rateLimit, type AuthedRequest } from '../middleware/auth.ts';
import { auditEvent } from '../services/auditChain.ts';
import { retryEmailLog, emailLogStats, renderTemplate } from '../services/emailOnboarding.ts';
import { TEMPLATE_LABELS, TEMPLATE_SUBJECTS, type TemplateKey } from '../services/emailTemplates.ts';
import { enqueue } from '../services/jobs.ts';
import { sendMail, mailProvider, mailProviderNote } from '../services/mailer.ts';

const router = Router();
router.use(requireAuth, requireRole('super_admin'));

/** Sends one real message to an address the administrator chooses: the production smoke test. */
router.post('/test-send', rateLimit(5, 10 * 60_000), async (req: AuthedRequest, res) => {
  const to = String(req.body?.to || req.user!.email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return res.status(400).json({ error: 'Give a valid email address to send the test to.' });
  try {
    const result = await sendMail({
      to,
      subject: 'Swasthya | Email delivery test',
      text: 'This is a delivery test from SWASTHYA. If you are reading it, outgoing mail is working.\n\nSwasthya\nPowered by OriginStack.ai\nBuild • Innovate • Grow',
      html: '<div style="font-family:Arial,sans-serif;font-size:14px;color:#123047"><p>This is a delivery test from <b>SWASTHYA</b>. If you are reading it, outgoing mail is working.</p><p style="color:#64748B;font-size:12px">Swasthya<br/>Powered by OriginStack.ai<br/>Build • Innovate • Grow</p></div>',
    });
    auditEvent({ actor: req.user!.id, action: 'ADMIN_EMAIL_TEST', subject: to, detail: result.provider, ip: req.ip });
    res.json({ ok: true, provider: result.provider, message_id: result.messageId });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : 'The mail provider refused the message.' });
  }
});

router.get('/summary', (_req, res) => {
  const stats = emailLogStats();
  const recent = db.prepare(`
    SELECT id, to_email, account_type, template, status, created_at, sent_at, last_error
    FROM email_log ORDER BY created_at DESC LIMIT 10
  `).all();
  res.json({ ...stats, provider_note: mailProviderNote(), recent });
});

router.get('/logs', (req, res) => {
  const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
  const accountType = typeof req.query.account_type === 'string' && req.query.account_type ? req.query.account_type : null;
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? `%${req.query.q.trim().toLowerCase()}%` : null;
  const limit = Math.min(Number(req.query.limit) || 100, 300);
  const rows = db.prepare(`
    SELECT id, to_email, account_type, template, category, subject, status, attempts, provider, provider_message_id,
           last_error, created_at, sent_at
    FROM email_log
    WHERE (? IS NULL OR status = ?)
      AND (? IS NULL OR account_type = ?)
      AND (? IS NULL OR lower(to_email) LIKE ? OR lower(subject) LIKE ? OR lower(template) LIKE ?)
    ORDER BY created_at DESC LIMIT ?
  `).all(status, status, accountType, accountType, q, q, q, q, limit);
  res.json({ logs: rows });
});

router.post('/logs/:id/retry', rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const result = retryEmailLog(req.params.id);
  if (!result.queued) return res.status(409).json({ error: 'That email is already queued, sending, or not found.' });
  auditEvent({ actor: req.user!.id, action: 'ADMIN_EMAIL_RETRY', subject: req.params.id, ip: req.ip });
  res.json({ ok: true });
});

/** Sends the same message again as a brand new log row, so the original history stays intact. */
router.post('/logs/:id/resend', rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT id, user_id, to_email, account_type, template, subject, payload_json FROM email_log WHERE id = ?')
    .get(req.params.id) as
    | { id: string; user_id: string | null; to_email: string; account_type: string; template: string; subject: string; payload_json: string }
    | undefined;
  if (!row) return res.status(404).json({ error: 'Email log entry not found.' });
  const now = new Date().toISOString();
  const id = `eml-${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO email_log (id, user_id, to_email, account_type, template, category, subject, dedupe_key, status, attempts, payload_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'onboarding', ?, NULL, 'queued', 0, ?, ?, ?)
  `).run(id, row.user_id, row.to_email, row.account_type, row.template, row.subject, row.payload_json, now, now);
  enqueue('email.send', { email_log_id: id });
  auditEvent({ actor: req.user!.id, action: 'ADMIN_EMAIL_RESEND', subject: id, detail: row.template, ip: req.ip });
  res.json({ ok: true, id });
});

router.get('/templates', (_req, res) => {
  const settings = db.prepare('SELECT template, enabled FROM email_template_settings').all() as Array<{ template: string; enabled: number }>;
  const state = new Map(settings.map((s) => [s.template, s.enabled === 1]));
  res.json({
    templates: (Object.keys(TEMPLATE_SUBJECTS) as TemplateKey[]).map((key) => ({
      key,
      label: TEMPLATE_LABELS[key],
      subject: TEMPLATE_SUBJECTS[key],
      enabled: state.has(key) ? state.get(key) : true,
    })),
  });
});

router.post('/templates/:key/toggle', rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const key = req.params.key as TemplateKey;
  if (!(key in TEMPLATE_SUBJECTS)) return res.status(404).json({ error: 'Unknown template.' });
  const enabled = req.body?.enabled === true;
  db.prepare(`
    INSERT INTO email_template_settings (template, enabled, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(template) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at
  `).run(key, enabled ? 1 : 0, new Date().toISOString());
  auditEvent({ actor: req.user!.id, action: 'ADMIN_EMAIL_TEMPLATE_TOGGLE', subject: key, detail: enabled ? 'enabled' : 'disabled', ip: req.ip });
  res.json({ ok: true, key, enabled });
});

router.get('/templates/:key/preview', async (req, res) => {
  const key = req.params.key as TemplateKey;
  if (!(key in TEMPLATE_SUBJECTS)) return res.status(404).json({ error: 'Unknown template.' });
  // Prefer a real recent payload of that template so the preview shows real formatting, and fall
  // back to a sample when nothing has been sent yet.
  const last = db.prepare('SELECT payload_json FROM email_log WHERE template = ? ORDER BY created_at DESC LIMIT 1').get(key) as { payload_json: string } | undefined;
  const sample = last ? JSON.parse(last.payload_json) : {
    accountType: 'patient', userId: 'preview', email: 'sample@example.com', name: 'Anita Verma',
    healthId: 'SW-8K29-X7P4', patientId: 'preview', hospitalName: 'Sample City Hospital', hospitalCode: 'HS-4K2M-9XQ7',
    city: 'Bhopal', orgType: 'hospital', staffName: 'Front Desk', verificationStatus: 'pending',
    providerName: 'Dr. Sample', providerCode: 'PV-7XQ2-4K2M', device: 'Chrome on Windows', browser: 'Google Chrome',
    at: new Date().toISOString(), registeredAt: new Date().toISOString(), verifyToken: 'preview-token',
  };
  try {
    const rendered = await renderTemplate(key, sample);
    res.json({ subject: rendered.subject, html: rendered.html, attachments: rendered.attachments.map((a) => ({ filename: a.filename, bytes: a.content.length, contentType: a.contentType })) });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : 'Could not render the template.' });
  }
});

export default router;
