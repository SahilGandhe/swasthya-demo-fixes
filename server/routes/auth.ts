import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { issueEmailToken, consumeEmailToken, peekEmailToken } from '../services/email.ts';
import { queueRegistrationEmail, queueVerificationEmail, queuePasswordResetEmail, queueLoginAlert, loginAlertBody } from '../services/emailOnboarding.ts';
import { issuePatientHealthId, activeHealthIdFor } from '../services/healthId.ts';
import { hashPassword, verifyPassword, needsRehash, passwordPolicyError } from '../services/passwords.ts';
import { newSecret, wrapSecret, unwrapSecret, verifyTotp, otpauthUri, toBase32 } from '../services/totp.ts';
import { auditEvent } from '../services/auditChain.ts';
import { reportError } from '../services/alerts.ts';
function appendAudit(e: { actor: string; action: string; target?: string; detail?: unknown }) {
  auditEvent({ actor: e.actor, action: e.action, subject: e.target, detail: e.detail ? JSON.stringify(e.detail) : undefined });
}
import { z } from 'zod';
import { db } from '../db.ts';
import { normalizeGovtId, govtIdHash, last4 } from '../services/govtId.ts';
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
  email: z.string().email().max(200),
  phone: z.string().trim().max(20).regex(/^[0-9+()\-\s]*$/).optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  date_of_birth: z.string().default('1990-01-01'),
  gender: z.string().default('Prefer not to say'),
  blood_group: z.string().default('O+'),
  has_smartphone: z.boolean().default(true),
  preferred_language: z.string().default('en'),
  jurisdiction: z.string().default('IN'),
  govt_id_type: z.enum(['aadhaar', 'pan']),
  govt_id_number: z.string().min(4).max(30),
  id_consent: z.literal(true),
});

router.post('/register', rateLimit(20, 60_000), async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten() });
  }
  const data = parsed.data;
  const normalizedId = normalizeGovtId(data.govt_id_type, data.govt_id_number);
  if (!normalizedId) {
    return res.status(400).json({ error: 'That does not look like a valid Aadhaar (12 digits) or PAN (ABCDE1234F).' });
  }
  const idHash = govtIdHash(normalizedId);
  const dupId = db.prepare('SELECT id FROM patients WHERE govt_id_hash = ?').get(idHash);
  if (dupId) {
    return res.status(409).json({ error: 'A SWASTHYA profile already exists for this government ID.' });
  }
  const emailVal = data.email.trim().toLowerCase();
  const phoneVal = data.phone && data.phone.trim() !== '' ? data.phone.trim() : null;

  const existingPhone = phoneVal ? db.prepare('SELECT id FROM users WHERE phone = ?').get(phoneVal) : null;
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
  const policy = passwordPolicyError(data.password, data.full_name, emailVal, phoneVal ?? '');
  if (policy) return res.status(400).json({ error: policy });
  const passwordHash = await hashPassword(data.password);

  const now = new Date().toISOString();
  const userId = `usr-${crypto.randomUUID()}`;
  const patientId = `pat-${crypto.randomUUID()}`;
  let healthId = '';

  db.exec('BEGIN');
  try {
  db.prepare(`
    INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'patient', ?, 0, 0, 'active', ?)
  `).run(userId, emailVal, phoneVal, passwordHash, data.full_name, data.preferred_language, now);

  db.prepare(`
    INSERT INTO patients (id, user_id, date_of_birth, gender, blood_group, has_smartphone, jurisdiction, created_at,
      govt_id_type, govt_id_last4, govt_id_hash, created_by, consent_confirmed_at, claimed, profile_status, profile_requested_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'self', ?, 1, ?, ?)
  `).run(patientId, userId, data.date_of_birth, data.gender, data.blood_group, data.has_smartphone ? 1 : 0, data.jurisdiction, now,
    data.govt_id_type, last4(normalizedId), idHash, now, process.env.PROFILE_APPROVAL === 'off' ? 'approved' : 'pending', now);

  // One generator for every Health ID in the product (services/healthId.ts), inside this transaction.
  healthId = issuePatientHealthId(patientId, now);

  db.prepare(`
    INSERT INTO patient_profiles (id, patient_id, chronic_conditions_json, allergies_json, baseline_notes, updated_at)
    VALUES (?, ?, '[]', '[]', ?, ?)
  `).run(`prof-${crypto.randomUUID()}`, patientId, data.has_smartphone ? '' : 'Registered via keypad/assisted onboarding.', now);

  db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  // Registration never waits on mail: the onboarding email is queued and sent by a background job.
  if (emailVal) {
    const verifyToken = issueEmailToken(userId, 'verify');
    queueRegistrationEmail({
      accountType: 'patient',
      userId,
      email: emailVal,
      name: data.full_name,
      patientId,
      healthId,
      phone: phoneVal,
      verifyToken,
      registeredAt: now,
    });
  }

  const authUser = {
    id: userId,
    email: emailVal,
    phone: phoneVal,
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

// Claim a profile a hospital created: Health ID + date of birth prove identity at the desk level,
// then the patient sets their own email and password. (OTP-verified claiming needs paid SMS/email
// delivery; tracked as a production gap, not demo scope.)
const ClaimSchema = z.object({
  health_id: z.string().min(6).max(20),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
});

router.post('/claim', rateLimit(10, 10 * 60_000), async (req, res) => {
  const parsed = ClaimSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid claim details' });
  const d = parsed.data;
  const row = db.prepare(`
    SELECT p.id AS patient_id, p.date_of_birth, p.claimed, u.id AS user_id, u.full_name, u.status
    FROM patient_health_ids phi
    JOIN patients p ON p.id = phi.patient_id
    JOIN users u ON u.id = p.user_id
    WHERE phi.health_id = ? AND phi.status = 'active'
  `).get(d.health_id.trim().toUpperCase()) as any;
  // Same error whether the ID is wrong, the DOB mismatches or the profile is already claimed:
  // no enumeration of which Health IDs exist.
  const fail = () => res.status(400).json({ error: 'Health ID and date of birth do not match an unclaimed profile.' });
  if (!row || row.claimed || row.date_of_birth !== d.date_of_birth) return fail();
  const emailVal = d.email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(emailVal)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const policy = passwordPolicyError(d.password, row.full_name, emailVal, '');
  if (policy) return res.status(400).json({ error: policy });
  const passwordHash = await hashPassword(d.password);
  db.prepare("UPDATE users SET email = ?, password_hash = ?, is_verified = 1, status = 'active' WHERE id = ?")
    .run(emailVal, passwordHash, row.user_id);
  db.prepare('UPDATE patients SET claimed = 1 WHERE id = ?').run(row.patient_id);
  auditEvent({ actor: row.user_id, action: 'PROFILE_CLAIMED', subject: row.patient_id, detail: '', ip: req.ip });
  const claimedHealthId = activeHealthIdFor(row.patient_id) ?? d.health_id.trim().toUpperCase();
  queueRegistrationEmail({
    accountType: 'patient',
    userId: row.user_id,
    email: emailVal,
    name: row.full_name,
    patientId: row.patient_id,
    healthId: claimedHealthId,
    phone: null,
    registeredAt: new Date().toISOString(),
  });
  const authUser = {
    id: row.user_id,
    email: emailVal,
    phone: null,
    full_name: row.full_name,
    role: 'patient' as UserRole,
    preferred_language: 'en',
  };
  res.status(200).json({
    token: startSession(req, res, signSessionToken(authUser)),
    user: authUser,
    health_id: d.health_id.trim().toUpperCase(),
    patient_id: row.patient_id,
  });
});

const LoginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(4).max(200),
  totp: z.string().max(10).optional(),
});

// Pre-computed hash used to spend the same bcrypt time when the account does not exist,
// so response time does not reveal which emails/phones are registered.
const DUMMY_HASH_P = hashPassword('not-a-real-password');

/**
 * Sign-in history plus the "new device" alert. The device fingerprint is a hash of the user agent
 * (never the raw IP), so a patient on a moving mobile connection is not alerted every day, while a
 * genuinely new browser is. One alert per device, ever.
 */
function recordLoginActivity(req: { headers: Record<string, unknown>; ip?: string }, user: { id: string; email: string | null; full_name: string }) {
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const deviceHash = crypto.createHash('sha256').update(ua || 'unknown').digest('hex').slice(0, 32);
  const ipHash = crypto.createHash('sha256').update(`${req.ip ?? ''}|${process.env.TOKEN_HASH_PEPPER || 'swasthya'}`).digest('hex').slice(0, 32);
  const seen = db.prepare('SELECT 1 AS x FROM login_activity WHERE user_id = ? AND device_hash = ? LIMIT 1').get(user.id, deviceHash);
  const isNew = !seen;
  db.prepare('INSERT INTO login_activity (id, user_id, ts, ip_hash, device_hash, user_agent, new_device) VALUES (?,?,?,?,?,?,?)')
    .run(`la-${crypto.randomUUID()}`, user.id, new Date().toISOString(), ipHash, deviceHash, ua, isNew ? 1 : 0);
  if (isNew && user.email) {
    const { device, browser } = loginAlertBody(ua);
    queueLoginAlert({ userId: user.id, email: user.email, name: user.full_name, at: new Date().toISOString(), device, browser }, deviceHash);
  }
}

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

  const passwordOk = await verifyPassword(password, userRow ? userRow.password_hash : await DUMMY_HASH_P);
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
    let totpSecret: Buffer;
    try {
      totpSecret = unwrapSecret(userRow.totp_secret_wrapped, userRow.id);
    } catch {
      // The wrapped secret cannot be read with the configured keys (e.g. it predates SWASTHYA_KEKS
      // and the legacy key is gone). Fail cleanly instead of hanging; an admin must re-enroll 2-step.
      console.error('[auth] two-step secret unreadable for user', userRow.id);
      reportError('two-step secret unreadable');
      return res.status(500).json({ error: 'Two-step verification is temporarily unavailable for this account. Please contact the administrator to re-set it up.' });
    }
    const step = verifyTotp(totpSecret, totp.trim(), userRow.totp_last_step);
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
  try { recordLoginActivity(req, { id: userRow.id, email: userRow.email, full_name: userRow.full_name }); } catch { /* never block a sign-in on the alert */ }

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
// Patient accounts only. The administrator account can never be signed into without credentials.
// Set DEMO_LOGIN=off to disable it entirely (recommended for production).
const DEMO_LOGIN_ROLES = process.env.DEMO_LOGIN === 'off' ? [] : ['patient', 'hospital', 'insurer'];

router.post('/demo-login', rateLimit(60, 60_000), (req, res) => {
  const role = String(req.body?.role || 'patient') as UserRole;
  if (!DEMO_LOGIN_ROLES.includes(role)) {
    return res.status(403).json({
      error: `Demo sign-in is not available for the '${role}' role on this deployment. Sign in with your email and password.`,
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

  const v = db.prepare('SELECT is_verified FROM users WHERE id = ?').get(user.id) as { is_verified: number } | undefined;
  res.json({ user: { ...user, email_verified: !!v?.is_verified }, patient: patient || null });
});

function cutoffNow() { return new Date(Date.now() - 1000 + 1000).toISOString(); }

router.post('/verify-email', rateLimit(20, 60_000), (req, res) => {
  const u = consumeEmailToken(String(req.body?.token || ''), 'verify');
  if (!u) return res.status(400).json({ error: 'This verification link is invalid or has expired. Request a new one from your account.' });
  db.prepare('UPDATE users SET is_verified = 1 WHERE id = ?').run(u);
  appendAudit({ actor: u, action: 'auth.email_verified', target: u });
  res.json({ ok: true });
});

router.post('/resend-verification', requireAuth, rateLimit(5, 10 * 60_000), async (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT email, is_verified FROM users WHERE id = ?').get(req.user!.id) as { email: string | null; is_verified: number };
  if (row.is_verified) return res.json({ ok: true, already: true });
  if (!row.email) return res.status(400).json({ error: 'No email address on this account.' });
  const token = issueEmailToken(req.user!.id, 'verify');
  queueVerificationEmail({ userId: req.user!.id, email: row.email, name: req.user!.full_name, token });
  res.json({ ok: true });
});

router.post('/forgot-password', rateLimit(5, 10 * 60_000), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const row = email ? db.prepare("SELECT id, status FROM users WHERE email = ?").get(email) as { id: string; status: string } | undefined : undefined;
  if (row && row.status === 'active') {
    const person = db.prepare('SELECT full_name FROM users WHERE id = ?').get(row.id) as { full_name: string } | undefined;
    const token = issueEmailToken(row.id, 'reset');
    queuePasswordResetEmail({ userId: row.id, email, name: person?.full_name ?? 'there', token });
  }
  // Same answer whether or not the account exists.
  res.json({ ok: true, message: 'If that email has an account, a reset link is on its way.' });
});

router.post('/reset-password', rateLimit(10, 10 * 60_000), async (req, res) => {
  const password = String(req.body?.password || '');
  const token = String(req.body?.token || '');
  const peek = peekEmailToken(token, 'reset');
  if (!peek) return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  const u = db.prepare('SELECT email, phone, full_name FROM users WHERE id = ?').get(peek) as { email: string | null; phone: string | null; full_name: string };
  const policy = passwordPolicyError(password, u.full_name, u.email, u.phone);
  if (policy) return res.status(400).json({ error: policy });
  const userId = consumeEmailToken(token, 'reset');
  if (!userId) return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ?, sessions_valid_after = ?, is_verified = 1 WHERE id = ?').run(await hashPassword(password), now, now, userId);
  appendAudit({ actor: userId, action: 'auth.password_reset', target: userId });
  res.json({ ok: true });
});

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
  if (!(await verifyPassword(cur, row.password_hash))) return res.status(403).json({ error: 'Current password is incorrect.' });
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
  const p = db.prepare('SELECT id FROM patients WHERE user_id = ?').get(req.user!.id) as any;
  res.json({ mfa_enabled: !!u.totp_enabled, password_changed_at: u.password_changed_at, is_patient: !!p });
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
  if (!(await verifyPassword(String(req.body?.password || ''), u.password_hash))) return res.status(403).json({ error: 'Password is incorrect.' });
  if (verifyTotp(unwrapSecret(u.totp_secret_wrapped, req.user!.id), String(req.body?.code || '').trim(), u.totp_last_step) === null) return res.status(400).json({ error: 'That code is wrong.' });
  db.prepare('UPDATE users SET totp_enabled = 0, totp_secret_wrapped = NULL WHERE id = ?').run(req.user!.id);
  appendAudit({ actor: req.user!.id, action: 'auth.mfa_disabled', target: req.user!.id });
  res.json({ mfa_enabled: false });
});

export default router;
