/**
 * SWASTHYA - account, profile, role and admin tests (synthetic data only).
 * Run against a live server started with ADMIN_BOOTSTRAP_EMAIL=admin@test.local
 * and ADMIN_BOOTSTRAP_PASSWORD='AdminPass-12345!':  BASE_URL=http://localhost:3100 node scripts/app-tests.mjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:3100';
let pass = 0, fail = 0;
function check(name, ok, detail = '') { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`); }
async function api(path, { method = 'GET', token, json } = {}) {
  const h = { 'X-Requested-With': 'swasthya-web' }; if (token) h.Authorization = `Bearer ${token}`;
  let body; if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const res = await fetch(BASE + path, { method, headers: h, body });
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data, headers: res.headers };
}
const cookieToken = (r) => (r.headers.get('set-cookie') || '').match(/swasthya_session=([^;]+)/)?.[1];
async function loginRaw(identifier, password) {
  const res = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'swasthya-web' }, body: JSON.stringify({ identifier, password }) });
  return { status: res.status, data: await res.json().catch(() => ({})), token: cookieToken(res) };
}

// Registration
const email = `test${Date.now()}@example.com`;
const reg = { full_name: 'Test Person', email, password: 'Correct-Horse-91', date_of_birth: '1990-04-02', gender: 'Female', blood_group: 'O+', govt_id_type: 'aadhaar', govt_id_number: '234567890123', id_consent: true };
const r1 = await api('/api/auth/register', { method: 'POST', json: reg });
check('Registration succeeds', r1.status === 201, r1.status);
{ // new profiles wait for admin review; approve this one so the rest of the suite can upload
  const a = await loginRaw('admin@test.local', 'AdminPass-12345!');
  const pend = await api('/api/admin/profiles', { token: a.token });
  const row = (pend.data?.profiles || []).find((x) => x.health_id === r1.data?.health_id);
  check('New profile is pending review', !!row && row.profile_status === 'pending');
  check('Admin approves it', (await api(`/api/admin/profiles/${row?.patient_id}/decide`, { method: 'POST', token: a.token, json: { decision: 'approved' } })).status === 200);
}
check('Health ID has SW-XXXX-XXXX format', /^SW-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r1.data?.health_id || ''), r1.data?.health_id);
check('Duplicate email is rejected', (await api('/api/auth/register', { method: 'POST', json: reg })).status === 409);
check('Missing email is rejected', (await api('/api/auth/register', { method: 'POST', json: { ...reg, email: undefined } })).status === 400);
check('Invalid email is rejected', (await api('/api/auth/register', { method: 'POST', json: { ...reg, email: 'nope' } })).status === 400);
check('Short password is rejected', (await api('/api/auth/register', { method: 'POST', json: { ...reg, email: `b${email}`, password: 'abc', govt_id_number: '111111111112' } })).status === 400);
check('Common password is rejected', (await api('/api/auth/register', { method: 'POST', json: { ...reg, email: `c${email}`, password: 'password123', govt_id_number: '111111111113' } })).status === 400);
check('Registration cannot choose a role', (await api('/api/auth/register', { method: 'POST', json: { ...reg, email: `d${email}`, role: 'super_admin', govt_id_number: '111111111114' } })).data?.user?.role === 'patient');

// Login
const bad = await loginRaw(email, 'wrong-password-1');
check('Wrong password is rejected', bad.status === 401);
const good = await loginRaw(email, reg.password);
check('Login succeeds with cookie session', good.status === 200 && !!good.token);
const T = good.token;
check('Unauthenticated profile is rejected', (await api('/api/me/profile')).status === 401);

// Profile
const me = await api('/api/me/profile', { token: T });
check('Profile loads with Health ID', me.status === 200 && me.data.health_id === r1.data.health_id);
const put = { full_name: 'Test Person', date_of_birth: '1990-04-02', gender: 'Female', blood_group: 'A+', emergency_contact_name: 'Sam', emergency_contact_phone: '+91 98000 11111', allergies: ['Penicillin'], conditions: ['Asthma'], notes: '' };
const up = await api('/api/me/profile', { method: 'PUT', token: T, json: put });
check('Profile update saves', up.status === 200 && up.data.blood_group === 'A+' && up.data.allergies[0] === 'Penicillin');
check('Future date of birth is rejected', (await api('/api/me/profile', { method: 'PUT', token: T, json: { ...put, date_of_birth: '2999-01-01' } })).status === 400);
check('Bad blood group is rejected', (await api('/api/me/profile', { method: 'PUT', token: T, json: { ...put, blood_group: 'Z9' } })).status === 400);
check('Bad phone characters are rejected', (await api('/api/me/profile', { method: 'PUT', token: T, json: { ...put, emergency_contact_phone: '<script>' } })).status === 400);

// Medications
const m = await api('/api/me/medications', { method: 'POST', token: T, json: { drug_name: 'Cetirizine', dose: '10 mg', frequency: 'Daily' } });
check('Medicine can be added', m.status === 201);
check('Empty medicine name is rejected', (await api('/api/me/medications', { method: 'POST', token: T, json: { drug_name: '' } })).status === 400);
const demoRes = await fetch(BASE + '/api/auth/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'swasthya-web' }, body: JSON.stringify({ role: 'patient', email: 'aarav.sharma@demo.swasthya.in' }) });
const demoA = { token: cookieToken(demoRes) };
check("Another patient cannot delete my medicine", (await api(`/api/me/medications/${m.data.id}`, { method: 'DELETE', token: demoA.token })).status === 404);
check('Medicine can be stopped', (await api(`/api/me/medications/${m.data.id}`, { method: 'PATCH', token: T, json: { status: 'stopped' } })).status === 200);
check('Medicine can be removed', (await api(`/api/me/medications/${m.data.id}`, { method: 'DELETE', token: T })).status === 200);

// Support and public contact
check('Support request can be sent', (await api('/api/me/support', { method: 'POST', token: T, json: { category: 'help', subject: 'Question', description: 'How does sharing work?' } })).status === 201);
const exp = await api('/api/me/export', { token: T });
check('Patient can download their own data', exp.status === 200 && !!exp.data?.profile?.health_id && Array.isArray(exp.data?.documents), exp.status);
check('Export is not cached', (exp.headers.get('cache-control') || '').includes('no-store'));
check('Contact form validates input', (await api('/api/public/contact', { method: 'POST', json: { name: 'A', email: 'x', message: '' } })).status === 400);
check('Contact form accepts valid input', (await api('/api/public/contact', { method: 'POST', json: { name: 'Visitor', email: 'v@example.com', message: 'Hello there' } })).status === 201);

// Roles
check('Patient cannot open admin overview', (await api('/api/admin/overview', { token: T })).status === 403);
check('Patient cannot list admin users', (await api('/api/admin/users', { token: T })).status === 403);
check('Admin cannot be demo-logged-in', (await api('/api/auth/demo-login', { method: 'POST', json: { role: 'super_admin' } })).status === 403);
check('Removed routes are gone', (await api('/api/ai/summary', { token: T })).status === 404 && (await api('/api/billing', { token: T })).status === 404);

const adm = await loginRaw('admin@test.local', 'AdminPass-12345!');
check('Admin can sign in', adm.status === 200 && adm.data.user?.role === 'super_admin');
const A = adm.token;
check('Admin sees overview counts', (await api('/api/admin/overview', { token: A })).data?.counts?.users >= 1);
check('Admin cannot use patient profile', (await api('/api/me/profile', { token: A })).status === 403);
const users = ((await api('/api/admin/users?q=' + encodeURIComponent(email), { token: A })).data?.users || []).filter((u) => u.email === email);
check('Admin can search users', users.length === 1, String(users.length));
check('Admin user list holds no medical fields', users.length === 1 && !('allergies' in users[0]) && !('blood_group' in users[0]));
check('Admin can suspend a user', (await api(`/api/admin/users/${users[0].id}/status`, { method: 'PATCH', token: A, json: { status: 'suspended' } })).status === 200);
check('Suspended user cannot sign in', (await loginRaw(email, reg.password)).status !== 200);
check('Admin can reactivate a user', (await api(`/api/admin/users/${users[0].id}/status`, { method: 'PATCH', token: A, json: { status: 'active' } })).status === 200);
check('Bad status is rejected', (await api(`/api/admin/users/${users[0].id}/status`, { method: 'PATCH', token: A, json: { status: 'banana' } })).status === 400);
const sup = (await api('/api/admin/support', { token: A })).data;
check('Admin sees support requests and contact messages', sup?.tickets?.length >= 1 && sup?.messages?.length >= 1);
const sys = (await api('/api/admin/system', { token: A })).data;
check('System health reports audit chain intact', sys?.audit_chain?.ok === true);


// Email verification and password reset (links are read from the dev server log; set SERVER_LOG to enable)
if (process.env.SERVER_LOG) {
  const fs = await import('node:fs');
  const links = (kind) => [...fs.readFileSync(process.env.SERVER_LOG, 'utf8').matchAll(new RegExp(`Link: \\S+/${kind}\\?token=(\\S+)`, 'g'))].map((m) => m[1]);
  const vTok = links('verify-email').pop();
  check('Registration writes a verification link', !!vTok);
  check('Bad verification token is rejected', (await api('/api/auth/verify-email', { method: 'POST', json: { token: 'nope' } })).status === 400);
  check('Verification link works', (await api('/api/auth/verify-email', { method: 'POST', json: { token: vTok } })).status === 200);
  check('Verification link works only once', (await api('/api/auth/verify-email', { method: 'POST', json: { token: vTok } })).status === 400);
  const fp1 = await api('/api/auth/forgot-password', { method: 'POST', json: { email } });
  const fp2 = await api('/api/auth/forgot-password', { method: 'POST', json: { email: 'nobody@nowhere.test' } });
  check('Forgot-password answers the same for unknown emails', fp1.status === 200 && fp2.status === 200 && fp1.data.message === fp2.data.message);
  const rTok = links('reset-password').pop();
  check('Reset link is written', !!rTok);
  check('Weak reset password is rejected', (await api('/api/auth/reset-password', { method: 'POST', json: { token: rTok, password: 'password123' } })).status === 400);
  const newPw = 'Fresh-Pass-98765!';
  check('Reset works', (await api('/api/auth/reset-password', { method: 'POST', json: { token: rTok, password: newPw } })).status === 200);
  check('Reset link works only once', (await api('/api/auth/reset-password', { method: 'POST', json: { token: rTok, password: newPw } })).status === 400);
  check('Old password no longer works', (await loginRaw(email, reg.password)).status !== 200);
  check('New password works', (await loginRaw(email, newPw)).status === 200);
}

// Self-service account deletion (own throwaway account)
{
  const e2 = `del${Date.now()}@example.com`;
  const rr = await api('/api/auth/register', { method: 'POST', json: { ...reg, email: e2, govt_id_number: '987654321098' } });
  { const a = await loginRaw('admin@test.local', 'AdminPass-12345!'); const row = ((await api('/api/admin/profiles', { token: a.token })).data?.profiles || []).find((x) => x.health_id === rr.data?.health_id); await api(`/api/admin/profiles/${row?.patient_id}/decide`, { method: 'POST', token: a.token, json: { decision: 'approved' } }); }
  const L = await loginRaw(e2, reg.password); const T2 = L.token;
  const sh = await api('/api/sharing', { method: 'POST', token: T2, json: { label: 'Visit', purpose: 'Test', scopes: ['identity'], expires_in_minutes: 60, consent: true } });
  check('Wrong password does not delete and does not sign out', (await api('/api/me/delete-account', { method: 'POST', token: T2, json: { password: 'nope-nope-1' } })).status === 403 && (await api('/api/me/profile', { token: T2 })).status === 200);
  check('Account can be deleted with the password', (await api('/api/me/delete-account', { method: 'POST', token: T2, json: { password: reg.password } })).status === 200);
  check('Deleted account cannot sign in', (await loginRaw(e2, reg.password)).status !== 200);
  check('Deleted account session no longer works', (await api('/api/me/profile', { token: T2 })).status === 401);
  check('Deleted account email can register again', (await api('/api/auth/register', { method: 'POST', json: { ...reg, email: e2, govt_id_number: '987654321098' } })).status === 201);
  const tok = sh.data?.url?.split('/health-access/')[1];
  const o = await api('/api/access/open', { method: 'POST', json: { token: tok } });
  check('QR link of a deleted account stops working', !!tok && o.status >= 400, o.status);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
