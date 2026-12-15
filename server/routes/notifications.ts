// Notification preferences and sign-in history for the signed-in person, whatever their role.
// The switches here decide which automatic mail a person receives; security mail about a password
// change or a new device cannot be switched off from here (it is the only warning they get).
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { requireAuth, rateLimit, type AuthedRequest } from '../middleware/auth.ts';
import { auditEvent } from '../services/auditChain.ts';

const router = Router();
router.use(requireAuth);

type Prefs = { onboarding_email: number; login_alerts: number; security_alerts: number; product_updates: number };

function prefsFor(userId: string): Prefs {
  const row = db.prepare('SELECT onboarding_email, login_alerts, security_alerts, product_updates FROM notification_prefs WHERE user_id = ?').get(userId) as Prefs | undefined;
  return row ?? { onboarding_email: 1, login_alerts: 1, security_alerts: 1, product_updates: 0 };
}

router.get('/prefs', (req: AuthedRequest, res) => {
  const p = prefsFor(req.user!.id);
  res.json({
    onboarding_email: p.onboarding_email === 1,
    login_alerts: p.login_alerts === 1,
    security_alerts: p.security_alerts === 1,
    product_updates: p.product_updates === 1,
  });
});

const PrefsSchema = z.object({
  onboarding_email: z.boolean().optional(),
  login_alerts: z.boolean().optional(),
  product_updates: z.boolean().optional(),
});

router.put('/prefs', rateLimit(30, 60_000), (req: AuthedRequest, res) => {
  const parsed = PrefsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send true or false for each preference.' });
  const current = prefsFor(req.user!.id);
  const next = {
    onboarding_email: parsed.data.onboarding_email === undefined ? current.onboarding_email : parsed.data.onboarding_email ? 1 : 0,
    login_alerts: parsed.data.login_alerts === undefined ? current.login_alerts : parsed.data.login_alerts ? 1 : 0,
    security_alerts: current.security_alerts,
    product_updates: parsed.data.product_updates === undefined ? current.product_updates : parsed.data.product_updates ? 1 : 0,
  };
  db.prepare(`
    INSERT INTO notification_prefs (user_id, onboarding_email, login_alerts, security_alerts, product_updates, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET onboarding_email = excluded.onboarding_email, login_alerts = excluded.login_alerts,
      product_updates = excluded.product_updates, updated_at = excluded.updated_at
  `).run(req.user!.id, next.onboarding_email, next.login_alerts, next.security_alerts, next.product_updates, new Date().toISOString());
  auditEvent({ actor: req.user!.id, action: 'NOTIFICATION_PREFS_UPDATED', subject: req.user!.id, detail: `login_alerts=${next.login_alerts}`, ip: req.ip });
  res.json({
    onboarding_email: next.onboarding_email === 1,
    login_alerts: next.login_alerts === 1,
    security_alerts: next.security_alerts === 1,
    product_updates: next.product_updates === 1,
  });
});

/** Recent sign-ins for the signed-in person: device label and time, never an IP address. */
router.get('/sign-ins', (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT ts, user_agent, new_device FROM login_activity WHERE user_id = ? ORDER BY ts DESC LIMIT 20').all(req.user!.id) as Array<{ ts: string; user_agent: string; new_device: number }>;
  res.json({
    sign_ins: rows.map((r) => {
      const ua = r.user_agent || '';
      const device = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android device' : /Macintosh/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows PC' : /Linux/i.test(ua) ? 'Linux computer' : 'Unknown device';
      const browser = /Edg\//i.test(ua) ? 'Microsoft Edge' : /Chrome\//i.test(ua) ? 'Google Chrome' : /Firefox\//i.test(ua) ? 'Mozilla Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'Unknown browser';
      return { at: r.ts, device, browser, first_time: r.new_device === 1 };
    }),
  });
});

export default router;
