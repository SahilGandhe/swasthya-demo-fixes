// Appointments: a patient asks a hospital for a day and time, the hospital confirms or declines.
// Only identifiers go into the audit log. The reason text is written by the patient for that hospital.
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.ts';
import { requireAuth, requireRole, rateLimit, type AuthedRequest } from '../middleware/auth.ts';
import { auditEvent } from '../services/auditChain.ts';

const router = Router();
const today = () => new Date().toISOString().slice(0, 10);

const Book = z.object({
  hospital_id: z.string().min(4).max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  reason: z.string().max(200).default(''),
});

// ---- patient side ----
router.get('/hospitals', requireAuth, requireRole('patient'), (_req, res) => {
  res.json({ hospitals: db.prepare("SELECT id, name, city FROM hospitals WHERE status = 'active' ORDER BY name").all() });
});

router.get('/mine', requireAuth, requireRole('patient'), (req: AuthedRequest, res) => {
  const p = db.prepare('SELECT id FROM patients WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
  if (!p) return res.json({ appointments: [] });
  res.json({ appointments: db.prepare(`SELECT a.id, a.requested_date, a.requested_time, a.reason, a.status, a.hospital_note, a.created_at, h.name AS hospital_name, h.city
    FROM appointments a JOIN hospitals h ON h.id = a.hospital_id WHERE a.patient_id = ? ORDER BY a.requested_date DESC, a.requested_time DESC LIMIT 100`).all(p.id) });
});

router.post('/', requireAuth, requireRole('patient'), rateLimit(20, 60_000), (req: AuthedRequest, res) => {
  const d = Book.safeParse(req.body);
  if (!d.success) return res.status(400).json({ error: 'Choose a hospital, a date and a time.' });
  const p = db.prepare('SELECT id, profile_status FROM patients WHERE user_id = ?').get(req.user!.id) as { id: string; profile_status: string } | undefined;
  if (!p) return res.status(404).json({ error: 'Patient profile not found.' });
  const max = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  if (d.data.date < today() || d.data.date > max) return res.status(400).json({ error: 'Pick a date from today up to 90 days ahead.' });
  if (d.data.date === today() && d.data.time <= new Date().toTimeString().slice(0, 5)) return res.status(400).json({ error: 'That time has already passed today.' });
  const h = db.prepare("SELECT id FROM hospitals WHERE id = ? AND status = 'active'").get(d.data.hospital_id);
  if (!h) return res.status(404).json({ error: 'Hospital not found.' });
  const open = (db.prepare("SELECT COUNT(*) AS c FROM appointments WHERE patient_id = ? AND status IN ('requested','confirmed') AND requested_date >= ?").get(p.id, today()) as { c: number }).c;
  if (open >= 10) return res.status(409).json({ error: 'You already have 10 upcoming appointments. Cancel one first.' });
  const dup = db.prepare("SELECT id FROM appointments WHERE patient_id = ? AND hospital_id = ? AND requested_date = ? AND requested_time = ? AND status IN ('requested','confirmed')").get(p.id, d.data.hospital_id, d.data.date, d.data.time);
  if (dup) return res.status(409).json({ error: 'You already asked for this slot.' });
  const id = `apt-${crypto.randomUUID()}`;
  db.prepare('INSERT INTO appointments (id, patient_id, hospital_id, requested_date, requested_time, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, p.id, d.data.hospital_id, d.data.date, d.data.time, d.data.reason.trim(), 'requested', new Date().toISOString());
  auditEvent({ actor: req.user!.id, action: 'APPOINTMENT_REQUESTED', subject: id, detail: d.data.hospital_id, ip: req.ip });
  res.status(201).json({ ok: true, id });
});

router.post('/:id/cancel', requireAuth, requireRole('patient'), rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const p = db.prepare('SELECT id FROM patients WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
  const a = p && db.prepare('SELECT id, status FROM appointments WHERE id = ? AND patient_id = ?').get(req.params.id, p.id) as { id: string; status: string } | undefined;
  if (!a) return res.status(404).json({ error: 'Appointment not found.' });
  if (!['requested', 'confirmed'].includes(a.status)) return res.status(409).json({ error: 'This appointment is already closed.' });
  db.prepare("UPDATE appointments SET status = 'cancelled', decided_at = ? WHERE id = ?").run(new Date().toISOString(), a.id);
  auditEvent({ actor: req.user!.id, action: 'APPOINTMENT_CANCELLED', subject: a.id, detail: 'by patient', ip: req.ip });
  res.json({ ok: true });
});

// ---- hospital side ----
router.get('/hospital', requireAuth, requireRole('hospital'), (req: AuthedRequest, res) => {
  const hid = req.user!.hospital_id;
  if (!hid) return res.json({ appointments: [] });
  res.json({ appointments: db.prepare(`SELECT a.id, a.requested_date, a.requested_time, a.reason, a.status, a.hospital_note, u.full_name, phi.health_id
    FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN users u ON u.id = p.user_id
    JOIN patient_health_ids phi ON phi.patient_id = p.id AND phi.status = 'active'
    WHERE a.hospital_id = ? ORDER BY a.requested_date DESC, a.requested_time DESC LIMIT 200`).all(hid) });
});

router.post('/:id/decide', requireAuth, requireRole('hospital'), rateLimit(60, 60_000), (req: AuthedRequest, res) => {
  const body = z.object({ decision: z.enum(['confirm', 'decline', 'complete']), note: z.string().max(200).default('') }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Choose confirm, decline or complete.' });
  const a = db.prepare('SELECT a.id, a.status, a.patient_id, p.user_id FROM appointments a JOIN patients p ON p.id = a.patient_id WHERE a.id = ? AND a.hospital_id = ?').get(String(req.params.id), req.user!.hospital_id ?? '') as { id: string; status: string; patient_id: string; user_id: string } | undefined;
  if (!a) return res.status(404).json({ error: 'Appointment not found.' });
  const d = body.data.decision;
  const ok = (d === 'complete' && a.status === 'confirmed') || (d !== 'complete' && a.status === 'requested');
  if (!ok) return res.status(409).json({ error: 'This appointment cannot be changed that way now.' });
  const status = d === 'confirm' ? 'confirmed' : d === 'decline' ? 'declined' : 'completed';
  const now = new Date().toISOString();
  db.prepare('UPDATE appointments SET status = ?, hospital_note = ?, decided_at = ?, decided_by = ? WHERE id = ?').run(status, body.data.note.trim(), now, req.user!.id, a.id);
  auditEvent({ actor: req.user!.id, action: `APPOINTMENT_${status.toUpperCase()}`, subject: a.id, detail: 'by hospital', ip: req.ip });
  if (d !== 'complete') {
    const h = db.prepare('SELECT name FROM hospitals WHERE id = ?').get(req.user!.hospital_id ?? '') as { name: string };
    db.prepare("INSERT INTO notifications (id, user_id, channel, title, message, is_read, created_at) VALUES (?, ?, 'in_app', ?, ?, 0, ?)")
      .run(`ntf-${crypto.randomUUID()}`, a.user_id, `Appointment ${status}`, `${h.name} ${status} your appointment request. Open Appointments for details.`, now);
  }
  res.json({ ok: true, status });
});

export default router;
