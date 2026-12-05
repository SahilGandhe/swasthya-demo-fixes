// Consent v2 flow: purpose + record types + duration on every request, patient narrows or declines,
// access ends by itself, append-only consent events, patient access history.
import { DatabaseSync } from 'node:sqlite';
const BASE = process.env.BASE_URL || 'http://localhost:3100';
let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('PASS ', name); } else { fail++; console.log('FAIL ', name); } };
async function api(path, { method = 'GET', token, json, form } = {}) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`;
  let body; if (form) body = form; else if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(BASE + path, { method, headers, body }); let data = null; try { data = await r.json(); } catch { /* empty */ }
  return { status: r.status, data };
}
const uniq = Date.now().toString(36);
const AADHAAR = '4' + String(Math.floor(1e10 + Math.random() * 9e10));
const login = async (e, p) => (await api('/api/auth/login', { method: 'POST', json: { identifier: e, password: p } })).data?.token;
const A = await login('admin@test.local', 'AdminPass-12345!');

await api('/api/hospital/register', { method: 'POST', json: { hospital_name: `Consent Hospital ${uniq}`, city: 'Gwalior', staff_name: 'Desk', email: `ch-${uniq}@test.local`, password: 'Hospital-Pass-91' } });
const H = await login(`ch-${uniq}@test.local`, 'Hospital-Pass-91');
await api('/api/insurer/register', { method: 'POST', json: { insurer_name: `Consent Insurer ${uniq}`, city: 'Pune', staff_name: 'Claims', email: `ci-${uniq}@test.local`, password: 'Insurer-Pass-91' } });
const I = await login(`ci-${uniq}@test.local`, 'Insurer-Pass-91');
const mk = await api('/api/hospital/patients', { method: 'POST', token: H, json: { full_name: 'Meena Rao', date_of_birth: '1990-02-02', gender: 'Female', blood_group: 'A+', govt_id_type: 'aadhaar', govt_id_number: AADHAAR, consent_confirmed: true } });
const HID = mk.data?.health_id;
const pend = (await api('/api/admin/profiles?status=pending', { token: A })).data?.profiles || [];
await api(`/api/admin/profiles/${pend.find((x) => x.health_id === HID)?.patient_id}/decide`, { method: 'POST', token: A, json: { decision: 'approved' } });
const up = async (title, category, body) => { const f = new FormData(); f.append('health_id', HID); f.append('title', title); f.append('category', category); f.append('file', new Blob([Buffer.from(`%PDF-1.4 ${body} %%EOF`)], { type: 'application/pdf' }), `${title}.pdf`); return api('/api/hospital/upload', { method: 'POST', token: H, form: f }); };
check('Setup: hospital uploads a lab report', (await up('CBC', 'lab_report', 'cbc content')).status === 201);
const claim = await api('/api/auth/claim', { method: 'POST', json: { health_id: HID, date_of_birth: '1990-02-02', email: `meena-${uniq}@test.local`, password: 'Claim-Pass-91' } });
const P = claim.data?.token;
check('Setup: patient claims profile', !!P);
// The patient's own uploads (so hospital has something beyond its own uploads to be shown or hidden)
const dbw = new DatabaseSync('data/swasthya.db');
const pid = dbw.prepare("SELECT patient_id FROM patient_health_ids WHERE health_id = ?").get(HID).patient_id;
const uid = dbw.prepare('SELECT user_id FROM patients WHERE id = ?').get(pid).user_id;
// A second hospital uploads a prescription: hospital 1 must only see it after approval.
await api('/api/hospital/register', { method: 'POST', json: { hospital_name: `Other Hospital ${uniq}`, city: 'Indore', staff_name: 'Desk2', email: `oh-${uniq}@test.local`, password: 'Hospital-Pass-91' } });
const H2 = await login(`oh-${uniq}@test.local`, 'Hospital-Pass-91');
{ const f = new FormData(); f.append('health_id', HID); f.append('title', 'Rx Metformin'); f.append('category', 'prescription'); f.append('file', new Blob([Buffer.from('%PDF-1.4 rx content %%EOF')], { type: 'application/pdf' }), 'rx.pdf'); check('Setup: other hospital uploads a prescription', (await api('/api/hospital/upload', { method: 'POST', token: H2, form: f })).status === 201); }

// Validation
const ask = (token, json) => api('/api/hospital/access-requests', { method: 'POST', token, json });
check('Bad duration rejected', (await ask(H, { health_id: HID, days: 3 })).status === 400);
check('Empty record types rejected', (await ask(H, { health_id: HID, categories: [] })).status === 400);
check('Unknown record type rejected', (await ask(H, { health_id: HID, categories: ['everything'] })).status === 400);
check('Unknown purpose rejected', (await ask(H, { health_id: HID, purpose: 'curiosity' })).status === 400);
check('"Other" needs a note', (await ask(H, { health_id: HID, purpose: 'other' })).status === 400);
check('Request with purpose, types and duration is accepted', (await ask(H, { health_id: HID, purpose: 'second_opinion', purpose_note: 'Dr Rao review', categories: ['lab_report', 'prescription'], days: 7 })).status === 201);

const list = (await api('/api/me/access-requests', { token: P })).data;
const r0 = list?.requests?.[0];
check('Patient sees purpose, note, record types and duration', r0?.purpose === 'second_opinion' && r0.purpose_note === 'Dr Rao review' && r0.categories.length === 2 && r0.requested_days === 7 && r0.status === 'pending');
const dec = (body) => api(`/api/me/access-requests/${r0.id}/decide`, { method: 'POST', token: P, json: body });
check('Cannot approve longer than asked', (await dec({ decision: 'approved', days: 30 })).status === 400);
check('Cannot approve with nothing selected', (await dec({ decision: 'approved', categories: [] })).status === 400);
check('Cannot approve a type that was not asked for', (await dec({ decision: 'approved', categories: ['radiology_dicom'] })).status === 400);
check('Hospital cannot decide for the patient', (await api(`/api/me/access-requests/${r0.id}/decide`, { method: 'POST', token: H, json: { decision: 'approved' } })).status === 403);
check('Still pending after bad attempts', (await api(`/api/hospital/patient/${HID}`, { token: H })).data?.access === 'pending');

const ok = await dec({ decision: 'approved', days: 1, categories: ['prescription'] });
check('Patient approves a narrower grant (1 day, prescriptions only)', ok.status === 200 && !!ok.data?.expires_at);
const v = (await api(`/api/hospital/patient/${HID}`, { token: H })).data;
check('Hospital sees only the prescription, not the lab report from itself in the "full" list', v?.access === 'approved' && v.all_documents.length === 1 && v.all_documents[0].category === 'prescription');
check('Hospital still sees its own upload under "reports from this hospital"', v?.my_uploads?.length === 1);
check('Grant details are shown to the hospital', v?.grant?.categories?.length === 1 && !!v.grant.expires_at);

const hist = (await api('/api/me/access-history', { token: P })).data;
const titles = (hist?.items || []).map((i) => i.title).join(' | ');
check('History shows the request', /asked for access/.test(titles));
check('History shows the approval', /access approved by you/.test(titles));
check('History shows the hospital opened the list', /opened your record list/.test(titles));
check('History shows the report another hospital added', /added a report/.test(titles));
check('Active list shows the grant', hist?.active?.organisations?.length === 1);
check('History needs a patient login', (await api('/api/me/access-history', { token: H })).status === 403);

// Expiry: move the end date into the past, as if the day had passed.
dbw.prepare("UPDATE access_requests SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), r0.id);
const v2 = (await api(`/api/hospital/patient/${HID}`, { token: H })).data;
check('Access ends by itself when time is up', v2?.access === 'own_only' && v2.all_documents.length === 0 && v2.last_request?.end_reason === 'expired');
const hist2 = (await api('/api/me/access-history', { token: P })).data;
check('History records the expiry', (hist2?.items || []).some((i) => /time ran out/.test(i.title)) && hist2.active.organisations.length === 0);
check('Hospital can ask again after expiry', (await ask(H, { health_id: HID, purpose: 'treatment', days: 30 })).status === 201);
const r1 = (await api('/api/me/access-requests', { token: P })).data.requests[0];
check('Patient declines', (await api(`/api/me/access-requests/${r1.id}/decide`, { method: 'POST', token: P, json: { decision: 'denied' } })).status === 200);
check('A declined request cannot be approved later', (await api(`/api/me/access-requests/${r1.id}/decide`, { method: 'POST', token: P, json: { decision: 'approved' } })).status === 400);

// Insurer: document list only, respects the same limits
check('Insurer request with purpose', (await api('/api/insurer/access-requests', { method: 'POST', token: I, json: { health_id: HID, purpose: 'insurance_claim', categories: ['lab_report'], days: 7 } })).status === 201);
const r2 = (await api('/api/me/access-requests', { token: P })).data.requests[0];
check('Patient approves insurer', (await api(`/api/me/access-requests/${r2.id}/decide`, { method: 'POST', token: P, json: { decision: 'approved' } })).status === 200);
const iv = (await api(`/api/insurer/patient/${HID}`, { token: I })).data;
check('Insurer sees only the lab report in the list', iv?.documents?.length === 1 && iv.documents[0].category === 'lab_report');
check('Patient stops sharing', (await api(`/api/me/access-requests/${r2.id}/decide`, { method: 'POST', token: P, json: { decision: 'revoked' } })).status === 200);
check('Insurer blind again', (await api(`/api/insurer/patient/${HID}`, { token: I })).data?.documents?.length === 0);

// Append-only consent events + audit chain
let blocked = false; try { dbw.prepare("UPDATE consent_events SET event = 'x' WHERE patient_id = ?").run(pid); } catch { blocked = true; }
check('Consent events cannot be edited', blocked);
blocked = false; try { dbw.prepare("DELETE FROM consent_events WHERE patient_id = ?").run(pid); } catch { blocked = true; }
check('Consent events cannot be deleted', blocked);
check('Audit chain still verifies', (await api('/api/admin/system', { token: A })).data?.audit_chain?.ok === true);
// Metrics, usage and export
const cm = (await api('/api/admin/consent-metrics', { token: A })).data;
check('Admin consent metrics are real counts', cm?.requested >= 3 && cm.declined >= 1 && cm.ended_by_time >= 1 && cm.approved_ever >= 2);
check('Hospital cannot read admin metrics', (await api('/api/admin/consent-metrics', { token: H })).status === 403);
const hm = (await api('/api/hospital/me', { token: H })).data;
check('Hospital usage numbers add up', hm?.usage?.requests_sent === 2 && hm.usage.patients_with_uploads === 1 && hm.usage.declined === 1 && hm.usage.ended === 1);
const csv = await fetch(BASE + '/api/admin/audit-export', { headers: { Authorization: `Bearer ${A}` } });
const csvText = await csv.text();
check('Admin audit export is a CSV with a chain footer', csv.status === 200 && /^seq,time_utc/.test(csvText) && /# chain intact/.test(csvText));
check('Audit export has no document titles', !/CBC|Rx Metformin/.test(csvText));
check('Hospital cannot export the audit log', (await fetch(BASE + '/api/admin/audit-export', { headers: { Authorization: `Bearer ${H}` } })).status === 403);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
