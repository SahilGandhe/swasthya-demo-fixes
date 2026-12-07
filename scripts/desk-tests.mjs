// Appointments, hospital staff, patients list and analytics. Runs against BASE_URL (default localhost:3100).
const BASE = process.env.BASE_URL || 'http://localhost:3100';
const ADMIN = { identifier: process.env.ADMIN_EMAIL || 'admin@test.local', password: process.env.ADMIN_PASSWORD || 'AdminPass-12345!' };
let pass = 0, fail = 0;
const check = (n, c) => { if (c) { pass++; console.log('PASS ', n); } else { fail++; console.log('FAIL ', n); } };
async function api(path, { method = 'GET', token, json } = {}) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`;
  let body; if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(BASE + path, { method, headers, body }); let data = null; try { data = await r.json(); } catch { /* empty */ }
  return { status: r.status, data };
}
const tok = async (identifier, password) => (await api('/api/auth/login', { method: 'POST', json: { identifier, password } })).data?.token;
const u = Date.now().toString(36);
const days = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const A = await tok(ADMIN.identifier, ADMIN.password);
for (const [n, e] of [['One', `d1-${u}@t.local`], ['Two', `d2-${u}@t.local`]]) await api('/api/hospital/register', { method: 'POST', json: { hospital_name: `Desk ${n} ${u}`, city: 'Bhopal', staff_name: `Staff ${n}`, email: e, password: 'Hospital-Pass-91' } });
const H1 = await tok(`d1-${u}@t.local`, 'Hospital-Pass-91'), H2 = await tok(`d2-${u}@t.local`, 'Hospital-Pass-91');
const aadhaar = '6' + String(Math.floor(1e10 + Math.random() * 9e10));
const mk = await api('/api/hospital/patients', { method: 'POST', token: H1, json: { full_name: 'Desk Patient', date_of_birth: '1991-01-02', gender: 'Male', blood_group: 'O+', govt_id_type: 'aadhaar', govt_id_number: aadhaar, consent_confirmed: true } });
const HID = mk.data?.health_id;
const pend = (await api('/api/admin/profiles?status=pending', { token: A })).data?.profiles ?? [];
await api(`/api/admin/profiles/${pend.find((x) => x.health_id === HID)?.patient_id}/decide`, { method: 'POST', token: A, json: { decision: 'approved' } });
const P = (await api('/api/auth/claim', { method: 'POST', json: { health_id: HID, date_of_birth: '1991-01-02', email: `dp-${u}@t.local`, password: 'Patient-Pass-12345' } })).data?.token;
check('patient claimed', !!P);

const hs = (await api('/api/appointments/hospitals', { token: P })).data?.hospitals ?? [];
const h1 = hs.find((h) => h.name === `Desk One ${u}`);
check('hospital list has registered hospital', !!h1);
check('hospital cannot list hospitals as patient route', (await api('/api/appointments/hospitals', { token: H1 })).status === 403);
check('book ok', (await api('/api/appointments', { method: 'POST', token: P, json: { hospital_id: h1.id, date: days(2), time: '10:30', reason: 'Checkup' } })).status === 201);
check('duplicate slot rejected', (await api('/api/appointments', { method: 'POST', token: P, json: { hospital_id: h1.id, date: days(2), time: '10:30', reason: '' } })).status >= 400);
check('past date rejected', (await api('/api/appointments', { method: 'POST', token: P, json: { hospital_id: h1.id, date: '2020-01-01', time: '10:30' } })).status >= 400);
check('bad time rejected', (await api('/api/appointments', { method: 'POST', token: P, json: { hospital_id: h1.id, date: days(3), time: '25:99' } })).status === 400);
check('unknown hospital rejected', (await api('/api/appointments', { method: 'POST', token: P, json: { hospital_id: 'nope-nope', date: days(3), time: '11:00' } })).status >= 400);
check('unauthenticated rejected', (await api('/api/appointments/mine')).status === 401);
const mine = (await api('/api/appointments/mine', { token: P })).data?.appointments ?? [];
check('patient sees own booking', mine.length === 1 && mine[0].status === 'requested');
const h1list = (await api('/api/appointments/hospital', { token: H1 })).data?.appointments ?? [];
check('hospital sees request', h1list.length === 1 && h1list[0].health_id === HID);
check('other hospital sees nothing', ((await api('/api/appointments/hospital', { token: H2 })).data?.appointments ?? []).length === 0);
check('other hospital cannot decide', (await api(`/api/appointments/${h1list[0].id}/decide`, { method: 'POST', token: H2, json: { decision: 'confirm' } })).status === 404);
check('patient cannot decide', (await api(`/api/appointments/${h1list[0].id}/decide`, { method: 'POST', token: P, json: { decision: 'confirm' } })).status === 403);
check('confirm', (await api(`/api/appointments/${h1list[0].id}/decide`, { method: 'POST', token: H1, json: { decision: 'confirm' } })).status === 200);
check('status confirmed', ((await api('/api/appointments/mine', { token: P })).data?.appointments ?? [])[0]?.status === 'confirmed');
check('patient cancels', (await api(`/api/appointments/${mine[0].id}/cancel`, { method: 'POST', token: P })).status === 200);
check('cancelled cannot be confirmed', (await api(`/api/appointments/${h1list[0].id}/decide`, { method: 'POST', token: H1, json: { decision: 'confirm' } })).status >= 400);

const pts = (await api('/api/hospital/patients', { token: H1 })).data?.patients ?? [];
check('patients list has patient', pts.some((p) => p.health_id === HID));
check('other hospital patients list empty', ((await api('/api/hospital/patients', { token: H2 })).data?.patients ?? []).length === 0);
const an = (await api('/api/hospital/analytics', { token: H1 })).data;
check('analytics shape', Array.isArray(an?.uploads_by_month) && an.appointments_by_status.some((x) => x.status === 'cancelled'));
check('analytics blocked for patient', (await api('/api/hospital/analytics', { token: P })).status === 403);

const st = (await api('/api/hospital/staff', { token: H1 })).data;
check('admin sees staff and is_admin', st?.is_admin === true && st.staff.length === 1);
const add = await api('/api/hospital/staff', { method: 'POST', token: H1, json: { full_name: 'New Desk', email: `nd-${u}@t.local`, password: 'Desk-Pass-12345' } });
check('admin adds staff', add.status === 201);
check('weak password rejected', (await api('/api/hospital/staff', { method: 'POST', token: H1, json: { full_name: 'Weak', email: `w-${u}@t.local`, password: 'short' } })).status === 400);
check('duplicate email rejected', (await api('/api/hospital/staff', { method: 'POST', token: H1, json: { full_name: 'Dup', email: `nd-${u}@t.local`, password: 'Desk-Pass-12345' } })).status === 409);
const D = await tok(`nd-${u}@t.local`, 'Desk-Pass-12345');
check('new staff logs in', !!D);
check('desk staff cannot add staff', (await api('/api/hospital/staff', { method: 'POST', token: D, json: { full_name: 'Z Z', email: `z-${u}@t.local`, password: 'Desk-Pass-12345' } })).status === 403);
check('desk staff sees same hospital patients', ((await api('/api/hospital/patients', { token: D })).data?.patients ?? []).some((p) => p.health_id === HID));
const newId = (await api('/api/hospital/staff', { token: H1 })).data.staff.find((s) => !s.you).id;
check('other hospital cannot disable staff', (await api(`/api/hospital/staff/${newId}/status`, { method: 'POST', token: H2, json: { active: false } })).status >= 400);
check('admin disables staff', (await api(`/api/hospital/staff/${newId}/status`, { method: 'POST', token: H1, json: { active: false } })).status === 200);
check('disabled staff old session rejected', (await api('/api/hospital/me', { token: D })).status === 401);
check('disabled staff cannot log in', !(await tok(`nd-${u}@t.local`, 'Desk-Pass-12345')));
check('admin cannot disable self', (await api(`/api/hospital/staff/${st.staff[0].id}/status`, { method: 'POST', token: H1, json: { active: false } })).status === 400);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
