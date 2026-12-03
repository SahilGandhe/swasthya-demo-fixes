// Hospital portal flow: register hospital -> create patient profile (govt ID masked) ->
// upload report -> scoping (sees only own uploads) -> access request -> patient approves ->
// full view -> claim profile. Runs against BASE_URL (default localhost:3100).
const BASE = process.env.BASE_URL || 'http://localhost:3100';
let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name); } };
async function api(path, { method = 'GET', token, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (form) { body = form; }
  else if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(BASE + path, { method, headers, body });
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  return { status: r.status, data };
}
const uniq = Date.now().toString(36);
const AADHAAR = '5' + String(Math.floor(1e10 + Math.random() * 9e10));
const PAN = 'ZZZZZ' + String(Math.floor(1000 + Math.random() * 9000)) + 'Z';

// 1. Hospital registers
const hosp = await api('/api/hospital/register', { method: 'POST', json: {
  hospital_name: `Test City Hospital ${uniq}`, city: 'Gwalior', staff_name: 'Desk One',
  email: `hosp-${uniq}@test.local`, password: 'Hospital-Pass-91' } });
check('Hospital registers', hosp.status === 201);

const hlogin = await api('/api/auth/login', { method: 'POST', json: { identifier: `hosp-${uniq}@test.local`, password: 'Hospital-Pass-91' } });
check('Hospital staff logs in', hlogin.status === 200);
const H = hlogin.data?.token;

// 2. Front desk creates a patient profile (govt ID captured, consent recorded)
const created = await api('/api/hospital/patients', { method: 'POST', token: H, json: {
  full_name: 'Ramesh Kumar', date_of_birth: '1985-06-15', gender: 'Male', blood_group: 'B+',
  govt_id_type: 'aadhaar', govt_id_number: AADHAAR, consent_confirmed: true } });
check('Hospital creates patient profile, gets SW- ID', created.status === 201 && /^SW-/.test(created.data?.health_id || ''));
const HID = created.data?.health_id;

check('Duplicate govt ID rejected with existing Health ID',
  (await api('/api/hospital/patients', { method: 'POST', token: H, json: {
    full_name: 'Ramesh Kumar', date_of_birth: '1985-06-15', gender: 'Male', blood_group: 'B+',
    govt_id_type: 'aadhaar', govt_id_number: AADHAAR, consent_confirmed: true } })).status === 409);

check('Invalid Aadhaar rejected', (await api('/api/hospital/patients', { method: 'POST', token: H, json: {
  full_name: 'X Y', date_of_birth: '1985-06-15', gender: 'Male',
  govt_id_type: 'aadhaar', govt_id_number: '123', consent_confirmed: true } })).status === 400);

check('Consent required', (await api('/api/hospital/patients', { method: 'POST', token: H, json: {
  full_name: 'X Y', date_of_birth: '1985-06-15', gender: 'Male',
  govt_id_type: 'pan', govt_id_number: PAN, consent_confirmed: false } })).status === 400);

// 2b. New profiles wait for admin review: no uploads until approved
const adminLogin = await api('/api/auth/login', { method: 'POST', json: { identifier: 'admin@test.local', password: 'AdminPass-12345!' } });
const A = adminLogin.data?.token;
const approveByHid = async (hid, decision = 'approved') => {
  const pend = await api('/api/admin/profiles?status=pending', { token: A });
  const row = (pend.data?.profiles || []).find((x) => x.health_id === hid);
  if (!row) return { status: 404 };
  return api(`/api/admin/profiles/${row.patient_id}/decide`, { method: 'POST', token: A, json: { decision } });
};
const pdf0 = Buffer.from('%PDF-1.4 early upload %%EOF');
const f0 = new FormData(); f0.append('health_id', HID); f0.append('title', 'Too early'); f0.append('category', 'lab_report'); f0.append('file', new Blob([pdf0], { type: 'application/pdf' }), 'x.pdf');
check('New profile starts pending: hospital upload blocked', (await api('/api/hospital/upload', { method: 'POST', token: H, form: f0 })).status === 409);
check('Pending profile is listed for admin', ((await api('/api/admin/profiles', { token: A })).data?.profiles || []).some((x) => x.health_id === HID));
check('Hospital cannot approve profiles', (await api('/api/admin/profiles/x/decide', { method: 'POST', token: H, json: { decision: 'approved' } })).status === 403);
check('Admin approves the profile', (await approveByHid(HID)).status === 200);

// 3. Hospital uploads a report
const pdf = Buffer.from('%PDF-1.4 fake report content for scoping test %%EOF');
const form = new FormData();
form.append('health_id', HID);
form.append('title', 'Blood Test');
form.append('category', 'lab_report');
form.append('document_date', '2026-12-03');
form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'blood.pdf');
const up = await api('/api/hospital/upload', { method: 'POST', token: H, form });
check('Hospital uploads report', up.status === 201);

// 4. Scoping: hospital sees only its own uploads before approval
const view1 = await api(`/api/hospital/patient/${HID}`, { token: H });
check('Lookup works, govt ID shown masked only', view1.status === 200 && /\*\*\*\*\d{4}/.test(view1.data?.govt_id_on_file || ''));
check('Before approval: own upload visible', view1.data?.my_uploads?.length === 1);
check('Before approval: no full history', (view1.data?.all_documents || []).length === 0);

// patient self-uploads one record (as a second, self-registered patient would) - use demo patient? No:
// register a self patient and upload to OWN profile, then check hospital cannot see it.
const self = await api('/api/auth/register', { method: 'POST', json: {
  full_name: 'Self Person', email: `self-${uniq}@test.local`, password: 'Correct-Horse-91',
  date_of_birth: '1992-01-01', gender: 'Female', blood_group: 'O+',
  govt_id_type: 'pan', govt_id_number: PAN, id_consent: true } });
check('Patient self-registers with PAN', self.status === 201 && /^SW-/.test(self.data?.health_id || ''));

// hospital views the self-registered patient: zero documents (nothing uploaded by this hospital)
const view2 = await api(`/api/hospital/patient/${self.data.health_id}`, { token: H });
check('Self-registered profile is pending too', view2.data?.profile_status === 'pending');
check('Pending patient cannot start an upload', (await api('/api/uploads', { method: 'POST', token: self.data.token, json: { patient_id: 'x', title: 't', category: 'lab_report', filename: 'a.pdf', size: 10 } })).status === 403);
check('Other patient visible but no documents without approval',
  view2.status === 200 && view2.data?.my_uploads?.length === 0 && (view2.data?.all_documents || []).length === 0);

// 5. Access request + patient approval
const reqR = await api('/api/hospital/access-requests', { method: 'POST', token: H, json: { health_id: HID } });
check('Access request created', reqR.status === 201);
check('Duplicate request blocked', (await api('/api/hospital/access-requests', { method: 'POST', token: H, json: { health_id: HID } })).status === 409);

// patient claims the profile first (needed to approve)
const claim = await api('/api/auth/claim', { method: 'POST', json: {
  health_id: HID, date_of_birth: '1985-06-15', email: `ramesh-${uniq}@test.local`, password: 'Claim-Pass-91' } });
check('Patient claims hospital-created profile', claim.status === 200 && claim.data?.token);
check('Wrong DOB cannot claim', (await api('/api/auth/claim', { method: 'POST', json: {
  health_id: HID, date_of_birth: '1985-06-16', email: `x-${uniq}@test.local`, password: 'Claim-Pass-91' } })).status === 400);
const P = claim.data?.token;

const list = await api('/api/me/access-requests', { token: P });
check('Patient sees the request', list.status === 200 && list.data?.requests?.[0]?.status === 'pending');
const arid = list.data?.requests?.[0]?.id;
check('Patient approves', (await api(`/api/me/access-requests/${arid}/decide`, { method: 'POST', token: P, json: { decision: 'approved' } })).status === 200);

const view3 = await api(`/api/hospital/patient/${HID}`, { token: H });
check('After approval: full history visible', view3.data?.access === 'approved' && (view3.data?.all_documents || []).length === 1);

check('Patient revokes', (await api(`/api/me/access-requests/${arid}/decide`, { method: 'POST', token: P, json: { decision: 'revoked' } })).status === 200);
const view4 = await api(`/api/hospital/patient/${HID}`, { token: H });
check('After revoke: back to own uploads only', view4.data?.access === 'own_only' && (view4.data?.all_documents || []).length === 0);

// 6. Patient storage usage endpoint honest numbers
const stor = await api('/api/me/storage', { token: P });
check('Storage usage reported', stor.status === 200 && stor.data?.quota_bytes === 1024 ** 3 && stor.data?.used_bytes > 0);

// 6b. Idle compression: lossless, real saving, exact bytes back
const text = 'Haemoglobin 13.5 g/dL, WBC 6.2, platelets 250. '.repeat(8000);
const bigPdf = Buffer.from('%PDF-1.4\n' + text + '\n%%EOF');
const fc = new FormData(); fc.append('health_id', HID); fc.append('title', 'Big text report'); fc.append('category', 'lab_report'); fc.append('file', new Blob([bigPdf], { type: 'application/pdf' }), 'big.pdf');
check('Compressible report uploads', (await api('/api/hospital/upload', { method: 'POST', token: H, form: fc })).status === 201);
const before = (await api('/api/me/storage', { token: P })).data;
const comp = await api('/api/admin/compress-idle', { method: 'POST', token: A, json: { idle_days: 0 } });
check('Compression run reports a real saving', comp.status === 200 && comp.data?.compressed >= 1 && comp.data?.saved_bytes > 100000);
const after = (await api('/api/me/storage', { token: P })).data;
check('Storage shows less space used, original size unchanged', after.used_bytes < before.used_bytes && after.original_bytes === before.original_bytes && after.saved_bytes > 100000);
const pid = (await api('/api/auth/me', { token: P })).data?.patient?.id;
const docs = (await api(`/api/records?patient_id=${pid}`, { token: P })).data?.documents || [];
const big = docs.find((d) => d.title === 'Big text report');
const got = big ? Buffer.from(await (await fetch(BASE + big.signed_preview_url)).arrayBuffer()) : Buffer.alloc(0);
check('Compressed document comes back byte-for-byte identical', got.equals(bigPdf));

// 6c. Insurer: asks, patient approves per request, read-only list
const ins = await api('/api/insurer/register', { method: 'POST', json: { insurer_name: `Test Insurance ${uniq}`, city: 'Pune', staff_name: 'Claims One', email: `ins-${uniq}@test.local`, password: 'Insurer-Pass-91' } });
check('Insurer registers', ins.status === 201);
const I = (await api('/api/auth/login', { method: 'POST', json: { identifier: `ins-${uniq}@test.local`, password: 'Insurer-Pass-91' } })).data?.token;
const iv1 = await api(`/api/insurer/patient/${HID}`, { token: I });
check('Insurer sees no documents before approval', iv1.status === 200 && iv1.data?.access === 'none' && iv1.data?.documents.length === 0);
check('Insurer cannot use hospital APIs', (await api('/api/hospital/me', { token: I })).status === 403);
check('Hospital cannot use insurer APIs', (await api('/api/insurer/me', { token: H })).status === 403);
check('Insurer requests access', (await api('/api/insurer/access-requests', { method: 'POST', token: I, json: { health_id: HID } })).status === 201);
const il = (await api('/api/me/access-requests', { token: P })).data?.requests || [];
const insReq = il.find((r) => r.org_type === 'insurer' && r.status === 'pending');
check('Patient sees insurer request labelled as insurer', !!insReq);
check('Patient approves insurer', (await api(`/api/me/access-requests/${insReq.id}/decide`, { method: 'POST', token: P, json: { decision: 'approved' } })).status === 200);
const iv2 = await api(`/api/insurer/patient/${HID}`, { token: I });
check('Insurer sees document list after approval', iv2.data?.access === 'approved' && iv2.data?.documents.length >= 2);
check('Insurer upload is not possible', (await api('/api/hospital/upload', { method: 'POST', token: I, form: new FormData() })).status === 403);
check('Patient revokes insurer', (await api(`/api/me/access-requests/${insReq.id}/decide`, { method: 'POST', token: P, json: { decision: 'revoked' } })).status === 200);
check('Insurer blind again after revoke', (await api(`/api/insurer/patient/${HID}`, { token: I })).data?.documents.length === 0);

// 7. Role walls
check('Hospital cannot use patient APIs', (await api('/api/me/profile', { token: H })).status === 403);
check('Patient cannot use hospital APIs', (await api('/api/hospital/me', { token: P })).status === 403);
check('Hospital register validates input', (await api('/api/hospital/register', { method: 'POST', json: {} })).status === 400);
check('Admin sees hospitals and insurers', ((await api('/api/admin/hospitals', { token: A })).data?.hospitals || []).some((h) => h.org_type === 'insurer'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
