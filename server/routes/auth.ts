import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { hashPassword, verifyPassword, needsRehash, passwordPolicyError } from '../services/passwords.ts';
import { newSecret, wrapSecret, unwrapSecret, verifyTotp, otpauthUri, toBase32 } from '../services/totp.ts';
import { auditEvent } from '../services/auditChain.ts';
function appendAudit(e: { actor: string; action: string; target?: string; detail?: unknown }) {
  auditEvent({ actor: e.actor, action: e.action, subject: e.target, detail: e.detail ? JSON.stringify(e.detail) : undefined });
}
import { z } from 'zod';
import { db } from '../db.ts';
import {
  requireAuth,
  signSessionToken,
  startSession,
  endSession,
  revokeRequestSession,
  rateLimit,
  loginThrottled,
  recordLoginFailure,
  clearLoginFailures,
  type AuthedRequest,
  type UserRole,
} from '../middleware/auth.ts';

const router = Router();

const RegisterSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().min(8).max(20),
  password: z.string().min(8).max(128),
  date_of_birth: z.string().default('1990-01-01'),
  gender: z.string().default('Prefer not to say'),
  blood_group: z.string().default('O+'),
  has_smartphone: z.boolean().default(true),
  preferred_language: z.string().default('en'),
  jurisdiction: z.string().default('IN'),
});

function generateUniqueHealthId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = (len: number) =>
    Array.from({ length: len }, () => chars[crypto.randomInt(0, chars.length)]).join('');
  return `SW-${part(4)}-${part(4)}`;
}

router.post('/register', rateLimit(20, 60_000), async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten() });
  }
  const data = parsed.data;
  const emailVal = data.email && data.email.trim() !== '' ? data.email.trim().toLowerCase() : null;

  const existingPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(data.phone);
  if (existingPhone) {
    return res.status(409).json({ error: 'An account with this mobile number already exists.' });
  }
  if (emailVal) {
    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(emailVal);
    if (existingEmail) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
  }

  // Async hashing keeps the event loop free while bcrypt runs.
  const policy = passwordPolicyError(data.password, data.full_name, emailVal, data.phone);
  if (policy) return res.status(400).json({ error: policy });
  const passwordHash = await hashPassword(data.password);

  const now = new Date().toISOString();
  const userId = `usr-${crypto.randomUUID()}`;
  const patientId = `pat-${crypto.randomUUID()}`;
  const healthId = generateUniqueHealthId();
  

  db.prepare(`
    INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'patient', ?, 0, 1, 'active', ?)
  `).run(userId, emailVal, data.phone, passwordHash, data.full_name, data.preferred_language, now);

  db.prepare(`
    INSERT INTO patients (id, user_id, date_of_birth, gender, blood_group, has_smartphone, abha_linked, jurisdiction, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(patientId, userId, data.date_of_birth, data.gender, data.blood_group, data.has_smartphone ? 1 : 0, data.jurisdiction, now);

  db.prepare(`
    INSERT INTO patient_health_ids (id, patient_id, health_id, qr_token_secret, status, issued_at)
    VALUES (?, ?, ?, ?, 'active', ?)
  `).run(`hid-${crypto.randomUUID()}`, patientId, healthId, crypto.randomBytes(16).toString('hex'), now);

  db.prepare(`
    INSERT INTO patient_profiles (id, patient_id, chronic_conditions_json, allergies_json, baseline_notes, updated_at)
    VALUES (?, ?, '[]', '[]', ?, ?)
  `).run(`prof-${crypto.randomUUID()}`, patientId, data.has_smartphone ? '' : 'Registered via keypad/assisted onboarding.', now);

  const authUser = {
    id: userId,
    email: emailVal,
    phone: data.phone,
    full_name: data.full_name,
    role: 'patient' as UserRole,
    preferred_language: data.preferred_language,
  };

  res.status(201).json({
    token: startSession(req, res, signSessionToken(authUser)),
    user: authUser,
    health_id: healthId,
    patient_id: patientId,
  });
});

const LoginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(4).max(200),
  totp: z.string().max(10).optional(),
});

// Pre-computed hash used to spend the same bcrypt time when the account does not exist,
// so response time does not reveal which emails/phones are registered.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

router.post('/login', rateLimit(30, 60_000), async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Provide email or mobile number and password.' });
  }
  const { identifier, password, totp } = parsed.data;
  if (loginThrottled(req.ip, identifier)) {
    return res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait a few minutes and try again.' });
  }
  const userRow = db
    .prepare(
      `SELECT id, email, phone, password_hash, full_name, role, preferred_language, status, totp_enabled, totp_secret_wrapped, totp_last_step
       FROM users WHERE lower(email) = lower(?) OR phone = ?`
    )
    .get(identifier.trim(), identifier.trim()) as
    | {
        id: string;
        email: string | null;
        phone: string | null;
        password_hash: string;
        full_name: string;
        role: UserRole;
        preferred_language: string;
        status: string;
        totp_enabled: number;
        totp_secret_wrapped: string | null;
        totp_last_step: number;
      }
    | undefined;

  const passwordOk = await verifyPassword(password, userRow ? userRow.password_hash : DUMMY_HASH);
  if (!userRow || !passwordOk) {
    recordLoginFailure(req.ip, identifier);
    return res.status(401).json({ error: 'Invalid credentials.' });
  }
  if (userRow.status !== 'active') {
    clearLoginFailures(req.ip, identifier);
    return res.status(403).json({ error: 'Account is suspended or inactive.' });
  }
  if (userRow.totp_enabled && userRow.totp_secret_wrapped) {
    if (!totp) return res.status(401).json({ error: 'Enter the 6-digit code from your authenticator app.', mfa_required: true });
    const step = verifyTotp(unwrapSecret(userRow.totp_secret_wrapped, userRow.id), totp.trim(), userRow.totp_last_step);
    if (step === null) {
      recordLoginFailure(req.ip, identifier);
      return res.status(401).json({ error: 'That code is wrong or already used.', mfa_required: true });
    }
    db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, userRow.id);
  }
  clearLoginFailures(req.ip, identifier);
  if (needsRehash(userRow.password_hash)) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), userRow.id);
  }
  appendAudit({ actor: userRow.id, action: 'auth.login', target: userRow.id, detail: { ip: req.ip } });

  const authUser = {
    id: userRow.id,
    email: userRow.email,
    phone: userRow.phone,
    full_name: userRow.full_name,
    role: userRow.role,
    preferred_language: userRow.preferred_language,
  };

  res.json({
    token: startSession(req, res, signSessionToken(authUser)),
    user: authUser,
  });
});

// Passwordless demo sign-in for synthetic demo profiles.
// Privileged roles (super_admin) are NOT demo-loginable by default: a public demo
// deployment must not hand out platform-wide access without credentials. Override
// the allowed role list with DEMO_LOGIN_ROLES='patient,doctor,...' if a closed,
// time-boxed demo environment genuinely needs more.
const DEMO_LOGIN_ROLES = (process.env.DEMO_LOGIN_ROLES || 'patient,doctor,hospital_admin,lab_admin')
  .split(',')
  .map((r) => r.trim())
  .filter(Boolean);

router.post('/demo-login', rateLimit(60, 60_000), (req, res) => {
  const role = String(req.body?.role || 'patient') as UserRole;
  if (!DEMO_LOGIN_ROLES.includes(role)) {
    return res.status(403).json({
      error: `Demo sign-in is not available for the '${role}' role on this deployment. Sign in with real credentials, or set DEMO_LOGIN_ROLES in a closed demo environment.`,
    });
  }
  // Optional email picks a specific synthetic demo profile (e.g. the keypad-phone
  // patient); without it, the first active user of the role is used.
  const email = typeof req.body?.email === 'string' && req.body.email.trim() ? req.body.email.trim().toLowerCase() : null;
  const userRow = (
    email
      ? db
          .prepare(
            `SELECT id, email, phone, full_name, role, preferred_language
             FROM users WHERE role = ? AND lower(email) = ? AND status = 'active'`
          )
          .get(role, email)
      : db
          .prepare(
            `SELECT id, email, phone, full_name, role, preferred_language
             FROM users WHERE role = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1`
          )
          .get(role)
  ) as
    | {
        id: string;
        email: string | null;
        phone: string | null;
        full_name: string;
        role: UserRole;
        preferred_language: string;
      }
    | undefined;

  if (userRow && db.prepare('SELECT totp_enabled FROM users WHERE id = ?').get(userRow.id)?.totp_enabled) {
    return res.status(403).json({ error: 'This account has MFA on. Sign in with password and code.' });
  }
  if (!userRow) {
    return res.status(404).json({ error: `Demo user for role '${role}' not found.` });
  }

  res.json({
    token: startSession(req, res, signSessionToken(userRow)),
    user: userRow,
    demo_mode: true,
  });
});

router.post('/logout', (req, res) => {
  // Revoke the presented session server-side, so a copied token stops working
  // at logout instead of staying valid until its 12h expiry.
  revokeRequestSession(req);
  endSession(req, res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const patient = db
    .prepare(
      `SELECT p.*, h.health_id FROM patients p
       JOIN patient_health_ids h ON h.patient_id = p.id AND h.status = 'active'
       WHERE p.user_id = ?`
    )
    .get(user.id);

  const doctor = db
    .prepare(
      `SELECT d.*, h.name as hospital_name FROM doctors d
       LEFT JOIN hospitals h ON h.id = d.hospital_id
       WHERE d.user_id = ?`
    )
    .get(user.id);

  const staff = db
    .prepare(
      `SELECT s.*, h.name as hospital_name FROM hospital_staff s
       JOIN hospitals h ON h.id = s.hospital_id
       WHERE s.user_id = ?`
    )
    .get(user.id);

  res.json({ user, patient: patient || null, doctor: doctor || null, staff: staff || null });
});

router.patch('/language', requireAuth, (req: AuthedRequest, res) => {
  const lang = z.string().min(2).max(10).safeParse(req.body?.language);
  if (!lang.success) {
    return res.status(400).json({ error: 'Invalid language code.' });
  }
  db.prepare('UPDATE users SET preferred_language = ? WHERE id = ?').run(lang.data, req.user!.id);
  res.json({ preferred_language: lang.data });
});

router.post('/abha-link', requireAuth, (req: AuthedRequest, res) => {
  const abhaInput = String(req.body?.abha_number || '').replace(/\s+/g, '');
  if (!/^\d{14}$|^\d{2}-\d{4}-\d{4}-\d{4}$/.test(abhaInput)) {
    return res.status(400).json({ error: 'Enter a valid 14-digit ABHA number (e.g. 91-1234-5678-9012).' });
  }
  const clean = abhaInput.replace(/-/g, '');
  const masked = `${clean.slice(0, 2)}-${clean.slice(2, 6)}-XXXX-${clean.slice(10, 14)}`;
  db.prepare('UPDATE patients SET abha_linked = 1, abha_number_masked = ? WHERE user_id = ?').run(
    masked,
    req.user!.id
  );
  res.json({ abha_linked: true, abha_number_masked: masked });
});

function cutoffNow() { return new Date(Date.now() - 1000 + 1000).toISOString(); }

router.post('/logout-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE users SET sessions_valid_after = ? WHERE id = ?').run(cutoffNow(), req.user!.id);
  appendAudit({ actor: req.user!.id, action: 'auth.logout_all', target: req.user!.id });
  endSession(req, res);
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, rateLimit(10, 60_000), async (req: AuthedRequest, res) => {
  const cur = String(req.body?.current_password || '');
  const next = String(req.body?.new_password || '');
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
  if (!(await verifyPassword(cur, row.password_hash))) return res.status(401).json({ error: 'Current password is incorrect.' });
  const policy = passwordPolicyError(next, req.user!.full_name, req.user!.email, req.user!.phone);
  if (policy) return res.status(400).json({ error: policy });
  if (next === cur) return res.status(400).json({ error: 'Choose a password different from the current one.' });
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ?, sessions_valid_after = ? WHERE id = ?').run(await hashPassword(next), now, now, req.user!.id);
  appendAudit({ actor: req.user!.id, action: 'auth.password_changed', target: req.user!.id });
  // The cutoff just invalidated this session too; issue a fresh one for the device that changed it.
  await new Promise((r) => setTimeout(r, 1100));
  const token = startSession(req, res, signSessionToken(req.user!));
  res.json({ ok: true, token });
});

router.get('/security', requireAuth, (req: AuthedRequest, res) => {
  const u = db.prepare('SELECT totp_enabled, password_changed_at FROM users WHERE id = ?').get(req.user!.id) as any;
  const p = db.prepare('SELECT ai_consent_at FROM patients WHERE user_id = ?').get(req.user!.id) as any;
  res.json({ mfa_enabled: !!u.totp_enabled, password_changed_at: u.password_changed_at, ai_consent_at: p?.ai_consent_at ?? null, is_patient: !!p });
});

router.post('/mfa/setup', requireAuth, rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const u = db.prepare('SELECT totp_enabled FROM users WHERE id = ?').get(req.user!.id) as any;
  if (u.totp_enabled) return res.status(409).json({ error: 'MFA is already on.' });
  const secret = newSecret();
  db.prepare('UPDATE users SET totp_secret_wrapped = ?, totp_last_step = 0 WHERE id = ?').run(wrapSecret(secret, req.user!.id), req.user!.id);
  res.json({ secret: toBase32(secret), otpauth_uri: otpauthUri(secret, req.user!.email || req.user!.phone || req.user!.id) });
});

router.post('/mfa/enable', requireAuth, rateLimit(10, 60_000), (req: AuthedRequest, res) => {
  const u = db.prepare('SELECT totp_secret_wrapped, totp_enabled FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!u.totp_secret_wrapped || u.totp_enabled) return res.status(400).json({ error: 'Start MFA setup first.' });
  const step = verifyTotp(unwrapSecret(u.totp_secret_wrapped, req.user!.id), String(req.body?.code || '').trim());
  if (step === null) return res.status(400).json({ error: 'That code is wrong. Check the time on your phone and try again.' });
  db.prepare('UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?').run(step, req.user!.id);
  appendAudit({ actor: req.user!.id, action: 'auth.mfa_enabled', target: req.user!.id });
  res.json({ mfa_enabled: true });
});

router.post('/mfa/disable', requireAuth, rateLimit(10, 60_000), async (req: AuthedRequest, res) => {
  const u = db.prepare('SELECT password_hash, totp_secret_wrapped, totp_enabled, totp_last_step FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!u.totp_enabled) return res.status(400).json({ error: 'MFA is not on.' });
  if (!(await verifyPassword(String(req.body?.password || ''), u.password_hash))) return res.status(401).json({ error: 'Password is incorrect.' });
  if (verifyTotp(unwrapSecret(u.totp_secret_wrapped, req.user!.id), String(req.body?.code || '').trim(), u.totp_last_step) === null) return res.status(400).json({ error: 'That code is wrong.' });
  db.prepare('UPDATE users SET totp_enabled = 0, totp_secret_wrapped = NULL WHERE id = ?').run(req.user!.id);
  appendAudit({ actor: req.user!.id, action: 'auth.mfa_disabled', target: req.user!.id });
  res.json({ mfa_enabled: false });
});

router.post('/ai-consent', requireAuth, (req: AuthedRequest, res) => {
  const p = db.prepare('SELECT id FROM patients WHERE user_id = ?').get(req.user!.id) as any;
  if (!p) return res.status(403).json({ error: 'Only patients can manage AI consent.' });
  if (req.body?.granted === false) {
    db.prepare('UPDATE patients SET ai_consent_at = NULL, ai_consent_by = NULL WHERE id = ?').run(p.id);
    appendAudit({ actor: req.user!.id, action: 'ai.consent_withdrawn', target: p.id });
    return res.json({ ai_consent_at: null });
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE patients SET ai_consent_at = ?, ai_consent_by = ? WHERE id = ?').run(now, req.user!.id, p.id);
  appendAudit({ actor: req.user!.id, action: 'ai.consent_granted', target: p.id });
  res.json({ ai_consent_at: now });
});

export default router;
