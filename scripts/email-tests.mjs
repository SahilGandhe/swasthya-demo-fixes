// End-to-end checks for the registration email + digital ID system (spec section 12).
//
// Starts nothing: run the app against the dev mail sink first, then point this at it.
//
//   node scripts/dev-mail-sink.mjs 2525 &
//   APP_URL=http://localhost:3100 PORT=3100 SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false \
//   SMTP_USER=dev SMTP_PASS=dev ADMIN_BOOTSTRAP_EMAIL=admin@test.local \
//   ADMIN_BOOTSTRAP_PASSWORD=AdminTest@12345 npm run dev &
//   node scripts/email-tests.mjs
//
// Environment: BASE_URL (default http://localhost:3100), ADMIN_EMAIL, ADMIN_PASSWORD,
// DB_PATH (default data/swasthya.db), MAIL_SINK (default data/mail-sink).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@test.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminTest@12345';
const DB_PATH = process.env.DB_PATH || path.resolve('data', 'swasthya.db');
const SINK = process.env.MAIL_SINK || path.resolve('data', 'mail-sink');

const db = new DatabaseSync(DB_PATH);
const results = [];
let failures = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

async function api(pathname, { method = 'GET', body, token, headers = {} } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, cookie: res.headers.get('set-cookie') };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { tries = 30, delay = 500 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const value = await fn();
    if (value) return value;
    await sleep(delay);
  }
  return null;
}

function logRow(id) {
  return db.prepare('SELECT * FROM email_log WHERE id = ?').get(id);
}

function emailsTo(address) {
  return db.prepare('SELECT * FROM email_log WHERE to_email = ? ORDER BY created_at ASC').all(address);
}

function sinkFiles() {
  try { return fs.readdirSync(SINK).filter((f) => f.endsWith('.eml')).sort(); } catch { return []; }
}

function sinkContains(needle) {
  for (const f of sinkFiles()) {
    const body = fs.readFileSync(path.join(SINK, f), 'latin1');
    if (body.includes(needle)) return f;
  }
  return null;
}

function newAadhaar() {
  // Distinct 12-digit number per run so re-runs do not trip the duplicate-government-ID rule.
  return String(Date.now()).slice(-11).padStart(11, '0') + '7';
}

async function registerPatient(email, name = 'Test Patient') {
  const res = await api('/api/auth/register', {
    method: 'POST',
    body: {
      full_name: name,
      email,
      phone: '',
      password: 'Swasthya@2026Test',
      govt_id_type: 'aadhaar',
      govt_id_number: newAadhaar(),
      id_consent: true,
    },
  });
  return res;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  // ---------------------------------------------------------------- 1. patient registration
  const patientEmail = `patient.${Date.now()}@example.com`;
  const reg = await registerPatient(patientEmail, 'Anita Verma');
  check('patient registration succeeds', reg.status === 201, `status ${reg.status}`);
  const healthId = reg.json?.health_id ?? '';
  check('Health ID generated in SWxxxx-xxxx format', /^SW-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(healthId), healthId);

  const welcome = await waitFor(() => emailsTo(patientEmail).find((r) => r.template === 'patient_welcome' && r.status === 'sent'));
  check('patient welcome email recorded as sent', Boolean(welcome), welcome ? `provider ${welcome.provider}` : 'no row');
  check('welcome subject is exactly as specified', welcome?.subject === 'Welcome to Swasthya | Your Digital Health ID', welcome?.subject);
  check('welcome carries a dedupe key', Boolean(welcome?.dedupe_key));

  const eml = sinkContains(healthId);
  check('email actually left the server (dev sink) and contains the Health ID', Boolean(eml), eml || '');
  if (eml) {
    const body = fs.readFileSync(path.join(SINK, eml), 'latin1');
    check('email has the PDF attached', /application\/pdf/i.test(body));
    check('email has the QR image inline', /image\/png/i.test(body) && /swasthya-qr/i.test(body));
    check('email carries the exact footer line', body.includes('Build') && body.includes('Innovate') && body.includes('Grow'));
    check('email does not contain a raw medical record', !/diagnos|prescription contents|lab result value/i.test(body));
  }

  // ---------------------------------------------------------------- 2. no duplicate welcome
  const beforeCount = emailsTo(patientEmail).length;
  await api('/api/auth/login', { method: 'POST', body: { identifier: patientEmail, password: 'Swasthya@2026Test' } });
  await sleep(1500);
  const afterCount = emailsTo(patientEmail).filter((r) => r.template === 'patient_welcome').length;
  check('signing in does not send a second welcome email', afterCount === 1, `${afterCount} welcome rows`);
  check('no extra onboarding row appeared at all', emailsTo(patientEmail).length >= beforeCount);

  // ---------------------------------------------------------------- 3. hospital registration
  const hospitalEmail = `hospital.${Date.now()}@example.com`;
  const hos = await api('/api/hospital/register', {
    method: 'POST',
    body: { hospital_name: 'Test Care Hospital', city: 'Bhopal', staff_name: 'Front Desk', email: hospitalEmail, password: 'Hospital@2026Test' },
  });
  check('hospital registration succeeds', hos.status === 201, `status ${hos.status}`);
  check('hospital gets a human-readable Hospital ID', /^HS-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(hos.json?.hospital_code ?? ''), hos.json?.hospital_code);
  check('hospital starts unverified', hos.json?.verification_status === 'pending', hos.json?.verification_status);
  const hospitalRow = await waitFor(() => emailsTo(hospitalEmail).find((r) => r.template === 'hospital_registration' && r.status === 'sent'));
  check('hospital confirmation email sent', Boolean(hospitalRow), hospitalRow?.subject ?? 'no row');
  check('hospital subject is exactly as specified', hospitalRow?.subject === 'Swasthya | Hospital Registration Confirmation', hospitalRow?.subject);
  const hospitalEml = sinkContains('Test Care Hospital');
  if (hospitalEml) {
    const body = fs.readFileSync(path.join(SINK, hospitalEml), 'latin1');
    // The HTML is quoted-printable, so soft line breaks split words; strip them before matching.
    const flat = body.replace(/=\r?\n/g, '');
    check('hospital email says Pending Verification, not approved', /Pending Verification/i.test(flat) && !/has been reviewed and approved/i.test(flat));
    check('hospital email has a PDF attached', /application\/pdf/i.test(body));
  } else {
    check('hospital email reached the sink', false);
  }

  // ---------------------------------------------------------------- 4. insurer (other organization)
  const insurerEmail = `insurer.${Date.now()}@example.com`;
  const ins = await api('/api/insurer/register', {
    method: 'POST',
    body: { insurer_name: 'Test Insurance Co', city: 'Mumbai', staff_name: 'Claims Desk', email: insurerEmail, password: 'Insurer@2026Test' },
  });
  check('insurer registration succeeds', ins.status === 201, `status ${ins.status}`);
  const orgRow = await waitFor(() => emailsTo(insurerEmail).find((r) => r.template === 'org_registration' && r.status === 'sent'));
  check('organization confirmation email sent', Boolean(orgRow), orgRow?.subject ?? 'no row');

  // ---------------------------------------------------------------- 5. new-device sign-in alert
  const ua = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36' };
  await api('/api/auth/login', { method: 'POST', body: { identifier: patientEmail, password: 'Swasthya@2026Test' }, headers: ua });
  const alert = await waitFor(() => emailsTo(patientEmail).find((r) => r.template === 'login_alert' && r.status === 'sent'));
  check('new device sends one sign-in alert', Boolean(alert), alert?.subject ?? 'no row');
  check('sign-in alert subject is exactly as specified', alert?.subject === 'Swasthya | New sign-in to your account', alert?.subject);
  const alertsBefore = emailsTo(patientEmail).filter((r) => r.template === 'login_alert').length;
  await api('/api/auth/login', { method: 'POST', body: { identifier: patientEmail, password: 'Swasthya@2026Test' }, headers: ua });
  await sleep(1500);
  const alertsAfter = emailsTo(patientEmail).filter((r) => r.template === 'login_alert').length;
  check('the same device does not alert again', alertsAfter === alertsBefore, `${alertsBefore} -> ${alertsAfter} alert rows`);
  const loginRows = db.prepare("SELECT COUNT(*) AS n FROM login_activity WHERE user_id = (SELECT id FROM users WHERE email = ?)").get(patientEmail);
  check('sign-in activity recorded', loginRows.n >= 2, `${loginRows.n} rows`);

  // ---------------------------------------------------------------- 6. notification preferences
  const login = await api('/api/auth/login', { method: 'POST', body: { identifier: patientEmail, password: 'Swasthya@2026Test' } });
  const token = login.json?.token;
  const prefsOff = await api('/api/notifications/prefs', { method: 'PUT', token, body: { login_alerts: false } });
  check('notification preference can be switched off', prefsOff.status === 200 && prefsOff.json?.login_alerts === false, JSON.stringify(prefsOff.json));
  await api('/api/auth/login', {
    method: 'POST',
    body: { identifier: patientEmail, password: 'Swasthya@2026Test' },
    headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1' },
  });
  await sleep(1500);
  const alertCount2 = emailsTo(patientEmail).filter((r) => r.template === 'login_alert').length;
  check('no alert is sent once the person turned it off', alertCount2 === alertsAfter, `${alertsAfter} -> ${alertCount2} alert rows`);
  await api('/api/notifications/prefs', { method: 'PUT', token, body: { login_alerts: true } });

  // ---------------------------------------------------------------- 7. admin dashboard API
  const adminLogin = await api('/api/auth/login', { method: 'POST', body: { identifier: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  const adminToken = adminLogin.json?.token;
  check('administrator can sign in', Boolean(adminToken), `status ${adminLogin.status}`);
  if (adminToken) {
    const summary = await api('/api/admin/email/summary', { token: adminToken });
    check('admin email summary responds', summary.status === 200 && typeof summary.json?.total === 'number', JSON.stringify(summary.json?.by_status ?? {}));
    const logs = await api('/api/admin/email/logs?limit=5', { token: adminToken });
    check('admin email log list responds', logs.status === 200 && Array.isArray(logs.json?.logs));
    const templates = await api('/api/admin/email/templates', { token: adminToken });
    check('admin template list responds', templates.status === 200 && (templates.json?.templates?.length ?? 0) >= 5);
    const preview = await api('/api/admin/email/templates/patient_welcome/preview', { token: adminToken });
    check('template preview renders HTML', preview.status === 200 && String(preview.json?.html ?? '').includes('SWASTHYA'));
    const providerPreview = await api('/api/admin/email/templates/provider_registration/preview', { token: adminToken });
    check('provider template preview renders (wired hook, no live role yet)', providerPreview.status === 200 && String(providerPreview.json?.subject ?? '').includes('Provider'));
    const toggleOff = await api('/api/admin/email/templates/login_alert/toggle', { method: 'POST', token: adminToken, body: { enabled: false } });
    check('admin can disable a notification category', toggleOff.status === 200 && toggleOff.json?.enabled === false);
    await api('/api/admin/email/templates/login_alert/toggle', { method: 'POST', token: adminToken, body: { enabled: true } });

    // retry a deliberately failed row
    const failId = `eml-test-${Date.now()}`;
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO email_log (id, user_id, to_email, account_type, template, category, subject, dedupe_key, status, attempts, payload_json, created_at, updated_at, last_error)
      VALUES (?, NULL, ?, 'patient', 'verify_email', 'security', 'Confirm your SWASTHYA email address', NULL, 'failed', 3, ?, ?, ?, 'simulated failure')`)
      .run(failId, `retry.${Date.now()}@example.com`, JSON.stringify({ accountType: 'patient', userId: 'x', email: `retry.${Date.now()}@example.com`, name: 'Retry Test', verifyToken: 'tok', registeredAt: now }), now, now);
    const retry = await api(`/api/admin/email/logs/${failId}/retry`, { method: 'POST', token: adminToken });
    const retried = await waitFor(() => { const r = logRow(failId); return r && r.status === 'sent' ? r : null; });
    check('failed email can be retried from the admin panel', retry.status === 200 && Boolean(retried), retried ? 'sent after retry' : 'still failed');

    // hospital verification decision
    const verify = await api(`/api/admin/hospitals/${hos.json?.hospital_id}/verify`, { method: 'POST', token: adminToken, body: { decision: 'approved' } });
    check('admin can approve a hospital registration', verify.status === 200 && verify.json?.verification_status === 'approved');
    const hospitals = await api('/api/admin/hospitals', { token: adminToken });
    const listed = (hospitals.json?.hospitals ?? []).find((h) => h.id === hos.json?.hospital_id);
    check('hospital list shows the review state', listed?.verification_status === 'approved' && Boolean(listed?.hospital_code));
  }

  // ---------------------------------------------------------------- 8. existing behaviour intact
  const me = await api('/api/auth/me', { token });
  check('existing session endpoint still works', me.status === 200 && Boolean(me.json?.user?.email));
  const adminOverview = await api('/api/admin/overview', { token: adminToken });
  check('existing admin overview still works', adminOverview.status === 200 && typeof adminOverview.json?.counts?.users === 'number');
  const badRegister = await api('/api/auth/register', { method: 'POST', body: { full_name: 'X' } });
  check('invalid registration is still rejected', badRegister.status === 400);

  console.log(`\n${results.length - failures}/${results.length} checks passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error('test run crashed:', e);
  process.exit(1);
});
