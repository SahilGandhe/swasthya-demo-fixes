/**
 * SWASTHYA - QR sharing tests (synthetic demo data only).
 * Run against a live server: BASE_URL=http://localhost:3100 node scripts/sharing-tests.mjs
 */
const BASE = process.env.BASE_URL || 'http://localhost:3100';
let pass = 0, fail = 0;
function check(name, ok, detail = '') { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`); }
async function api(path, { method = 'GET', token, json } = {}) {
  const h = {}; if (token) h.Authorization = `Bearer ${token}`;
  let body; if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const res = await fetch(BASE + path, { method, headers: h, body });
  const buf = Buffer.from(await res.arrayBuffer()); let data = null;
  try { data = JSON.parse(buf.toString('utf8')); } catch {}
  return { status: res.status, data, headers: res.headers, buf };
}
const tokenOf = (url) => url.split('/health-access/')[1];
const open = (token, pin) => api('/api/access/open', { method: 'POST', json: { token, pin } });

const demo = (await api('/api/auth/demo-login', { method: 'POST', json: { role: 'patient', email: 'aarav.sharma@demo.swasthya.in' } })).data;
const T = demo.token;
const other = (await api('/api/auth/demo-login', { method: 'POST', json: { role: 'patient', email: 'kamla.devi@demo.swasthya.in' } })).data;

// auth
check('Creating a share requires login', (await api('/api/sharing', { method: 'POST', json: {} })).status === 401);
check('Listing shares requires login', (await api('/api/sharing')).status === 401);

// validation
const base = { label: 'ER visit', purpose: 'Emergency', scopes: ['identity', 'blood_group'], expires_in_minutes: 60, consent: true };
check('Missing consent is rejected', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, consent: false } })).status === 400);
check('Empty scopes rejected', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, scopes: [] } })).status === 400);
check('Unknown scope rejected', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, scopes: ['everything'] } })).status === 400);
check('Expiry under 5 minutes rejected', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, expires_in_minutes: 1 } })).status === 400);
check('Documents scope without documents rejected', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, scopes: ['documents'] } })).status === 400);
check('Document id from someone else rejected', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, scopes: ['documents'], document_ids: ['doc-not-mine'] } })).status === 400);

// create + scope
const c = await api('/api/sharing', { method: 'POST', token: T, json: base });
check('Share created', c.status === 201 && c.data?.url?.includes('/health-access/') && c.data?.qr_data_url?.startsWith('data:image/png'));
const token = tokenOf(c.data.url);
check('Token is long and URL-safe (256-bit)', /^[A-Za-z0-9_-]{43}$/.test(token));
const v = await open(token);
check('Viewer opens without an account', v.status === 200);
check('Granted fields visible (identity, blood group)', !!v.data?.patient?.health_id && !!v.data?.blood_group);
check('Ungranted fields absent (allergies, conditions, meds, emergency contact, docs)',
  !('allergies' in v.data) && !('conditions' in v.data) && !('medications' in v.data) && !('emergency_contact' in v.data) && !('documents' in v.data));
check('No database ids or phone leak in viewer payload', !JSON.stringify(v.data).includes('pat-') && !JSON.stringify(v.data).includes('usr-') && !JSON.stringify(v.data).includes('+91'));
check('Viewer response is no-store', (v.headers.get('cache-control') || '').includes('no-store'));

// list never returns token
const list = await api('/api/sharing', { token: T });
check('List shows the session, never the token or URL', list.status === 200 && !JSON.stringify(list.data).includes(token) && list.data.sessions.some((s) => s.id === c.data.id && s.status === 'active'));
check('Another patient cannot see this session', !JSON.stringify((await api('/api/sharing', { token: other.token })).data).includes(c.data.id));
check('Another patient cannot revoke it', (await api(`/api/sharing/${c.data.id}/revoke`, { method: 'POST', token: other.token })).status === 404);

// wider scope
const wide = await api('/api/sharing', { method: 'POST', token: T, json: { ...base, label: 'Full', scopes: ['identity', 'emergency_contact', 'allergies', 'conditions', 'medications', 'blood_group'] } });
const wv = await open(tokenOf(wide.data.url));
check('Wider scope returns those fields', wv.status === 200 && 'allergies' in wv.data && 'conditions' in wv.data && 'medications' in wv.data && 'emergency_contact' in wv.data);

// documents scope
const docs = (await api('/api/sharing/documents', { token: T })).data.documents;
if (docs.length) {
  const dsh = await api('/api/sharing', { method: 'POST', token: T, json: { ...base, label: 'Docs', scopes: ['documents'], document_ids: [docs[0].id] } });
  const dt = tokenOf(dsh.data.url);
  const dv = await open(dt);
  check('Shared document listed', dv.data?.documents?.length === 1);
  const okDoc = await api('/api/access/document', { method: 'POST', json: { token: dt, document_id: docs[0].id } });
  check('Shared document can be opened inline', okDoc.status === 200 && (okDoc.headers.get('content-disposition') || '').startsWith('inline'));
  if (docs.length > 1) check('Unshared document is refused', (await api('/api/access/document', { method: 'POST', json: { token: dt, document_id: docs[1].id } })).status === 403);
  check('Document from a token without documents scope is refused', (await api('/api/access/document', { method: 'POST', json: { token, document_id: docs[0].id } })).status === 403);
} else console.log('SKIP  no demo documents');

// PIN
const pin = await api('/api/sharing', { method: 'POST', token: T, json: { ...base, label: 'PIN', pin: '4821' } });
const pt = tokenOf(pin.data.url);
check('PIN link without PIN is refused and reveals nothing', (await open(pt)).status === 401 && !(await open(pt)).data.patient);
check('Wrong PIN refused', (await open(pt, '0000')).status === 401);
check('Correct PIN opens', (await open(pt, '4821')).status === 200);
check('Bad PIN format rejected at creation', (await api('/api/sharing', { method: 'POST', token: T, json: { ...base, pin: 'abc' } })).status === 400);

// revoke
const rv = await api(`/api/sharing/${c.data.id}/revoke`, { method: 'POST', token: T });
check('Revoke succeeds', rv.status === 200);
const after = await open(token);
check('Revoked link returns 410 and no patient data', after.status === 410 && after.data?.code === 'revoked' && !JSON.stringify(after.data).includes('health_id') && !after.data.patient);

// unknown + garbage tokens
const unk = await open('A'.repeat(43));
check('Unknown token gives generic 404', unk.status === 404 && unk.data?.code === 'invalid');
check('Short/garbage token gives generic 404', (await open('x')).status === 404 && (await open('../../etc/passwd')).status === 404 && (await open(null)).status === 404);

// expiry: back-date a session directly in the local test database
try {
  const { DatabaseSync } = await import('node:sqlite');
  const dbx = new DatabaseSync(process.env.DB_PATH || 'data/swasthya.db');
  const ex = await api('/api/sharing', { method: 'POST', token: T, json: { ...base, label: 'Expiry' } });
  const et = tokenOf(ex.data.url);
  check('Fresh link opens before expiry', (await open(et)).status === 200);
  dbx.prepare('UPDATE sharing_sessions SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), ex.data.id);
  const eo = await open(et);
  check('Expired link returns 410 and no patient data', eo.status === 410 && eo.data?.code === 'expired' && !eo.data.patient);
  check('Expired session is listed as expired', (await api('/api/sharing', { token: T })).data.sessions.find((x) => x.id === ex.data.id)?.status === 'expired');
  dbx.close();
} catch (e) { check('Expiry test could run', false, String(e)); }
// history
const hist = await api('/api/sharing/history', { token: T });
const kinds = new Set(hist.data.events.map((e) => `${e.event_type}:${e.status}`));
check('History logs granted views', kinds.has('viewed:granted'));
check('History logs denied attempts on revoked links', kinds.has('open_denied:revoked'));
check('History logs patient revocation', kinds.has('revoked_by_patient:ok'));
check('History never contains tokens or IPs', !JSON.stringify(hist.data).includes(token) && !/\d+\.\d+\.\d+\.\d+/.test(JSON.stringify(hist.data)));

// revoke all
const ra = await api('/api/sharing/revoke-all', { method: 'POST', token: T });
check('Revoke-all works', ra.status === 200 && (await open(tokenOf(wide.data.url))).status === 410);

// rate limit
let limited = false;
for (let i = 0; i < 40; i++) { if ((await open('B'.repeat(43))).status === 429) { limited = true; break; } }
check('Viewer endpoint is rate limited', limited);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
