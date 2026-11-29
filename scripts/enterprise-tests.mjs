/**
 * SWASTHYA - enterprise layer tests (synthetic data only).
 *   BASE_URL=http://localhost:3100 DATA_DIR=./data LARGE_MB=1100 node scripts/enterprise-tests.mjs
 * Covers: resumable chunked upload (with simulated network drops), integrity checks, encryption at rest,
 * tamper detection, access control on uploads/documents/shares, share-link lifecycle, soft delete, malware marker rejection.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const DATA_DIR = process.env.DATA_DIR || './data';
const LARGE_MB = Number(process.env.LARGE_MB || 1100);
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function api(p, { method = 'GET', token, json, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let b = body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(json); }
  let res, buf;
  try {
    res = await fetch(BASE + p, { method, headers: h, body: b });
    buf = Buffer.from(await res.arrayBuffer());
  } catch {
    // The server aborts the response when decryption fails mid-stream: the client sees a broken transfer.
    return { status: 0, data: null, buf: Buffer.alloc(0), headers: new Headers() };
  }
  let data = null; try { data = JSON.parse(buf.toString('utf8')); } catch { /* binary */ }
  return { status: res.status, data, buf, headers: res.headers };
}
const login = async (role, email) => (await api('/api/auth/demo-login', { method: 'POST', json: { role, email } })).data;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const aarav = await login('patient', 'aarav.sharma@demo.swasthya.in');
const kamla = await login('patient', 'kamla.devi@demo.swasthya.in');
const doctor = await login('doctor');
const meA = (await api('/api/auth/me', { token: aarav.token })).data.patient.id;
const meK = (await api('/api/auth/me', { token: kamla.token })).data.patient.id;

/** Upload helper. dropAt: chunk indexes whose first attempt is aborted mid-flight to simulate a network drop. */
async function uploadFile(token, patientId, { bytes, filename, mime, title, chunkSize = 1024 * 1024, dropAt = [], pauseAfter = -1 }) {
  const init = await api('/api/uploads', { method: 'POST', token, json: { patient_id: patientId, filename, mime, size: bytes.length, title, category: 'lab_report', chunk_size: chunkSize } });
  if (init.status !== 201) return { init };
  const s = init.data;
  const digests = [];
  const sendChunk = async (i, abort) => {
    const part = bytes.subarray(i * s.chunk_size, Math.min(bytes.length, (i + 1) * s.chunk_size));
    const d = crypto.createHash('sha256').update(part).digest();
    digests[i] = d;
    const ctl = new AbortController();
    const p = fetch(`${BASE}/api/uploads/${s.id}/chunks/${i}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'X-Chunk-SHA256': d.toString('hex') }, body: part, signal: ctl.signal });
    if (abort) { setTimeout(() => ctl.abort(), 1); try { await p; } catch { return false; } }
    const r = await p; return r.status === 200;
  };
  let resumed = 0;
  for (let i = 0; i < s.total_chunks; i++) {
    if (dropAt.includes(i)) await sendChunk(i, true);
    // retry loop = the browser's automatic retry
    for (let attempt = 0; attempt < 4; attempt++) if (await sendChunk(i, false)) break;
    if (i === pauseAfter) {
      // simulate pause / page reload: ask the server what it has, then continue only with the missing ones
      const st = (await api(`/api/uploads/${s.id}`, { token })).data;
      resumed = st.received_chunks.length;
    }
  }
  const tree = crypto.createHash('sha256'); for (const d of digests) tree.update(d);
  const done = await api(`/api/uploads/${s.id}/complete`, { method: 'POST', token, json: { tree_hash: tree.digest('hex') } });
  let st = done.data;
  for (let i = 0; i < 600 && st.status === 'processing'; i++) { await sleep(500); st = (await api(`/api/uploads/${s.id}`, { token })).data; }
  return { init, s, done, st, resumed };
}
const pdf = (n) => Buffer.concat([Buffer.from('%PDF-1.4\n% synthetic test file\n'), crypto.randomBytes(n)]);
const docUrl = async (token, patientId, id) => {
  const l = (await api(`/api/records?patient_id=${patientId}`, { token })).data.documents.find((d) => d.id === id);
  return l?.signed_preview_url;
};

// ---- 1. normal small upload with simulated drops and resume
const small = pdf(3.5 * 1024 * 1024);
const r1 = await uploadFile(aarav.token, meA, { bytes: small, filename: 'test-report.pdf', mime: 'application/pdf', title: 'Enterprise test PDF', dropAt: [1, 3], pauseAfter: 2 });
check('chunked upload completes after simulated network drops', r1.st?.status === 'ready', r1.st?.status + ' ' + (r1.st?.error || ''));
check('server reports already-received chunks for resume', r1.resumed >= 3, `received ${r1.resumed}`);
const docId = r1.st?.document_id;

// ---- 2. stored file is encrypted; plaintext marker absent; round trip equals original
const encPath = path.join(DATA_DIR, 'uploads', `${docId}.enc`);
const raw = fs.existsSync(encPath) ? fs.readFileSync(encPath) : Buffer.alloc(0);
check('stored file exists with SWE1 header', raw.subarray(0, 4).toString() === 'SWE1');
check('stored bytes do not contain the plaintext', !raw.includes(Buffer.from('%PDF-1.4')) && !raw.includes(small.subarray(100, 140)));
const url = await docUrl(aarav.token, meA, docId);
const dl = await api(url);
check('authorized download decrypts to the exact original bytes', dl.status === 200 && sha(dl.buf) === sha(small), `status ${dl.status}`);
check('download is served as application/pdf with nosniff + no-store', dl.headers.get('content-type') === 'application/pdf' && dl.headers.get('x-content-type-options') === 'nosniff' && /no-store/.test(dl.headers.get('cache-control') || ''));

// ---- 3. tamper detection: flip one ciphertext byte -> download must fail closed
const tampered = Buffer.from(raw); tampered[tampered.length - 40] ^= 0x01;
fs.writeFileSync(encPath, tampered);
const bad = await api(url);
check('tampered ciphertext is rejected (no plaintext delivered)', bad.status !== 200 || sha(bad.buf) !== sha(small));
fs.writeFileSync(encPath, raw);
const ok2 = await api(url);
check('restored file decrypts again', ok2.status === 200 && sha(ok2.buf) === sha(small));
// truncation
fs.writeFileSync(encPath, raw.subarray(0, raw.length - (1024 * 1024 + 16)));
const trunc = await api(url);
check('truncated file is rejected', trunc.status !== 200 || sha(trunc.buf) !== sha(small));
fs.writeFileSync(encPath, raw);

// ---- 4. access control
const idorList = await api(`/api/records?patient_id=${meA}`, { token: kamla.token });
check("another patient cannot list this patient's documents", idorList.status === 403);
const idorDoc = await api(url.replace(/sig=[^&]+/, 'sig=' + encodeURIComponent((await api(`/api/records?patient_id=${meK}`, { token: kamla.token })).data.documents[0]?.signed_preview_url?.split('sig=')[1] || 'x').replace(/^$/, 'x')));
check("another patient's signed token cannot open this document", idorDoc.status === 403 || idorDoc.status === 401);
const sessStolen = await api(`/api/uploads/${r1.s.id}`, { token: kamla.token });
check("another user cannot read someone else's upload session", sessStolen.status === 404);
const putStolen = await api(`/api/uploads/${r1.s.id}/chunks/0`, { method: 'PUT', token: kamla.token, body: Buffer.alloc(10), headers: { 'Content-Type': 'application/octet-stream', 'X-Chunk-SHA256': sha(Buffer.alloc(10)) } });
check("another user cannot write chunks into someone else's session", putStolen.status === 404);
const initOther = await api('/api/uploads', { method: 'POST', token: kamla.token, json: { patient_id: meA, filename: 'x.pdf', mime: 'application/pdf', size: 100, title: 'x', category: 'lab_report' } });
check("cannot open an upload for a patient you have no access to", initOther.status === 403);
const noAuth = await api('/api/uploads', { method: 'POST', json: {} });
check('upload API requires authentication', noAuth.status === 401);

// ---- 5. integrity & validation
const badSum = await api('/api/uploads', { method: 'POST', token: aarav.token, json: { patient_id: meA, filename: 'a.pdf', mime: 'application/pdf', size: 2000000, title: 'bad', category: 'lab_report', chunk_size: 1048576 } });
const badPut = await api(`/api/uploads/${badSum.data.id}/chunks/0`, { method: 'PUT', token: aarav.token, body: Buffer.alloc(1048576, 1), headers: { 'Content-Type': 'application/octet-stream', 'X-Chunk-SHA256': '0'.repeat(64) } });
check('chunk with wrong checksum is rejected', badPut.status === 422);
const wrongSize = await api(`/api/uploads/${badSum.data.id}/chunks/0`, { method: 'PUT', token: aarav.token, body: Buffer.alloc(100), headers: { 'Content-Type': 'application/octet-stream', 'X-Chunk-SHA256': sha(Buffer.alloc(100)) } });
check('chunk with wrong size is rejected', wrongSize.status === 400);
const incomplete = await api(`/api/uploads/${badSum.data.id}/complete`, { method: 'POST', token: aarav.token, json: { tree_hash: 'a'.repeat(64) } });
check('completing with missing chunks is refused', incomplete.status === 409);
const cancel = await api(`/api/uploads/${badSum.data.id}`, { method: 'DELETE', token: aarav.token });
check('upload can be cancelled and temp files are wiped', cancel.status === 200 && !fs.existsSync(path.join(DATA_DIR, 'tmp-uploads', badSum.data.id)));
const tooBig = await api('/api/uploads', { method: 'POST', token: aarav.token, json: { patient_id: meA, filename: 'a.pdf', mime: 'application/pdf', size: 3 * 1024 ** 3, title: 'big', category: 'lab_report' } });
check('files over the 2 GB limit are refused up front', tooBig.status === 413);
const exe = await api('/api/uploads', { method: 'POST', token: aarav.token, json: { patient_id: meA, filename: 'evil.exe', mime: 'application/pdf', size: 100, title: 'e', category: 'lab_report' } });
check('executable file extension is refused', exe.status === 415);

const spoof = await uploadFile(aarav.token, meA, { bytes: Buffer.concat([Buffer.from('MZ\x90\x00'), crypto.randomBytes(5000)]), filename: 'report.pdf', mime: 'application/pdf', title: 'spoofed exe' });
check('executable renamed to .pdf is rejected by signature check', spoof.st?.status === 'failed', spoof.st?.error);
const eicar = await uploadFile(aarav.token, meA, { bytes: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), crypto.randomBytes(500)]), filename: 'eicar.pdf', mime: 'application/pdf', title: 'eicar' });
check('antivirus test signature is blocked', eicar.st?.status === 'failed' && /antivirus|content checks/i.test(eicar.st?.error || ''), eicar.st?.error);
const js = await uploadFile(aarav.token, meA, { bytes: Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</S/JavaScript/JS (app.alert(1))>>endobj\n'), crypto.randomBytes(500)]), filename: 'js.pdf', mime: 'application/pdf', title: 'js pdf' });
check('PDF with active JavaScript is blocked', js.st?.status === 'failed', js.st?.error);
const dupe = await uploadFile(aarav.token, meA, { bytes: small, filename: 'copy.pdf', mime: 'application/pdf', title: 'dupe' });
check('duplicate content is detected', dupe.st?.status === 'failed' && /Duplicate/.test(dupe.st?.error || ''));

// ---- 6. share links
const sh = await api(`/api/records/${docId}/shares`, { method: 'POST', token: aarav.token, json: { expires_in_hours: 1, max_views: 2, label: 'test', passcode: '1234' } });
check('patient can create a share link (secret shown once)', sh.status === 201 && /^\/shared#/.test(sh.data.link_path));
const secret = sh.data.link_path.split('#')[1];
const noPass = await api('/api/shared/content', { headers: { 'X-Share-Token': secret } });
check('share link with passcode refuses access without the passcode', noPass.status === 401);
const v1 = await api('/api/shared/content', { headers: { 'X-Share-Token': secret, 'X-Share-Passcode': '1234' } });
check('share link serves the decrypted document', v1.status === 200 && sha(v1.buf) === sha(small));
await api('/api/shared/content', { headers: { 'X-Share-Token': secret, 'X-Share-Passcode': '1234' } });
const v3 = await api('/api/shared/content', { headers: { 'X-Share-Token': secret, 'X-Share-Passcode': '1234' } });
check('view limit is enforced', v3.status === 404);
const sh2 = await api(`/api/records/${docId}/shares`, { method: 'POST', token: aarav.token, json: { max_views: 5 } });
const sec2 = sh2.data.link_path.split('#')[1];
const docDoctor = await api(`/api/records/${docId}/shares`, { method: 'POST', token: doctor.token, json: {} });
check('a clinician cannot create share links for a patient', docDoctor.status === 403);
const rev = await api(`/api/records/${docId}/shares/${sh2.data.id}`, { method: 'DELETE', token: aarav.token });
const afterRev = await api('/api/shared/content', { headers: { 'X-Share-Token': sec2 } });
check('revoked share link stops working immediately', rev.status === 200 && afterRev.status === 404);
const guess = await api('/api/shared/content', { headers: { 'X-Share-Token': crypto.randomBytes(32).toString('base64url') } });
check('random token guess returns the same generic 404', guess.status === 404);

// ---- 7. access history and delete / erase
const hist = await api(`/api/records/${docId}/access-log`, { token: aarav.token });
check('patient can see who opened the document', hist.status === 200 && hist.data.events.length >= 1);
const histDoc = await api(`/api/records/${docId}/access-log`, { token: doctor.token });
check('others cannot read the document access history', histDoc.status === 403);
const delOther = await api(`/api/records/${docId}`, { method: 'DELETE', token: kamla.token });
check("another patient cannot delete the document", delOther.status === 403);
const del = await api(`/api/records/${docId}`, { method: 'DELETE', token: aarav.token });
const gone = await api(url);
check('patient delete hides the document immediately', del.status === 200 && gone.status === 404);

// ---- 8. large file (optional)
if (LARGE_MB > 0) {
  const total = LARGE_MB * 1024 * 1024;
  const t0 = Date.now();
  const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), crypto.randomBytes(8 * 1024 * 1024)]);
  // Build the large buffer lazily by repeating one random block with a per-block counter (keeps the test machine's memory sane)
  const base = Buffer.alloc(total); big.copy(base, 0);
  for (let off = big.length; off < total; off += 4096) { const c = crypto.randomBytes(4096); c.copy(base, off, 0, Math.min(4096, total - off)); }
  const fileHash = sha(base);
  const r = await uploadFile(aarav.token, meA, { bytes: base, filename: 'large-study.pdf', mime: 'application/pdf', title: `Large file ${LARGE_MB} MB`, chunkSize: 8 * 1024 * 1024, dropAt: [5, 40, 100] });
  check(`${LARGE_MB} MB upload completes with simulated drops`, r.st?.status === 'ready', `${r.st?.status} ${r.st?.error || ''} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  if (r.st?.document_id) {
    const u = await docUrl(aarav.token, meA, r.st.document_id);
    const res = await fetch(BASE + u); const h = crypto.createHash('sha256'); let n = 0;
    for await (const c of res.body) { h.update(c); n += c.length; }
    check('large file downloads and decrypts to the identical SHA-256', h.digest('hex') === fileHash && n === total);
    const encSize = fs.statSync(path.join(DATA_DIR, 'uploads', `${r.st.document_id}.enc`)).size;
    check('encrypted size = plaintext + framing overhead only', encSize > total && encSize < total * 1.001 + 64, `${encSize}`);
  }
}

// ---------------- accounts: password, MFA, sessions, AI consent, QR ----------------
{
  const b32d = (str) => { let bits = ''; for (const ch of str) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
  const totp = (secret, step) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac('sha1', b32d(secret)).update(m).digest(); const o = h[19] & 15; return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0'); };
  const phone = '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  const pw = 'Correct-Horse-4821';
  const weak = await api('/api/auth/register', { method: 'POST', json: { full_name: 'Test Person', phone, password: 'password123' } });
  check('common password is refused at registration', weak.status === 400);
  const reg = await api('/api/auth/register', { method: 'POST', json: { full_name: 'Test Person', phone, password: pw } });
  check('registration works with a strong password', reg.status === 201);
  const t1 = reg.data.token;
  const lg = await api('/api/auth/login', { method: 'POST', json: { identifier: phone, password: pw } });
  check('login works with the scrypt hash', lg.status === 200);
  const ch = await api('/api/auth/change-password', { method: 'POST', token: t1, json: { current_password: 'wrong-pass-1', new_password: 'Another-Pass-9921' } });
  check('password change needs the current password', ch.status === 401);
  const setup = await api('/api/auth/mfa/setup', { method: 'POST', token: t1 });
  check('MFA setup returns an authenticator secret', setup.status === 200 && !!setup.data.secret);
  const secret = setup.data.secret;
  const bad = await api('/api/auth/mfa/enable', { method: 'POST', token: t1, json: { code: '000000' } });
  check('MFA enable rejects a wrong code', bad.status === 400);
  const step = Math.floor(Date.now() / 30000);
  const en = await api('/api/auth/mfa/enable', { method: 'POST', token: t1, json: { code: totp(secret, step) } });
  check('MFA enable accepts a correct code', en.status === 200);
  const noCode = await api('/api/auth/login', { method: 'POST', json: { identifier: phone, password: pw } });
  check('login now demands the MFA code', noCode.status === 401 && noCode.data.mfa_required === true);
  const replay = await api('/api/auth/login', { method: 'POST', json: { identifier: phone, password: pw, totp: totp(secret, step) } });
  check('an already-used MFA code cannot be replayed', replay.status === 401);
  const good = await api('/api/auth/login', { method: 'POST', json: { identifier: phone, password: pw, totp: totp(secret, step + 1) } });
  check('login succeeds with a fresh MFA code', good.status === 200);
  const t2 = good.data.token;
  const lo = await api('/api/auth/logout-all', { method: 'POST', token: t2 });
  check('sign out everywhere succeeds', lo.status === 200);
  const dead = await api('/api/auth/me', { token: t1 });
  check('older sessions stop working after sign out everywhere', dead.status === 401);
  const dead2 = await api('/api/auth/me', { token: t2 });
  check('the current session also ends', dead2.status === 401);

  // AI consent and QR
  const ai0 = await api('/api/ai/patient-companion', { method: 'POST', token: aarav.token, json: { patient_id: meA, language: 'en' } });
  check('AI summary blocked without consent (428)', ai0.status === 428);
  const q1 = await api(`/api/patients/${meA}/qr`, { token: aarav.token });
  const d1 = await api('/api/patients/lookup', { method: 'POST', token: doctor.token, json: { qr_payload: q1.data.qr_payload } });
  check('fresh QR resolves for a clinician', d1.status === 200, `HTTP ${d1.status}`);
  const q2 = await api(`/api/patients/${meA}/qr`, { token: aarav.token });
  const d1b = await api('/api/patients/lookup', { method: 'POST', token: doctor.token, json: { qr_payload: q1.data.qr_payload } });
  check('a newer QR replaces the older one', d1b.status === 400);
  await api(`/api/patients/${meA}/qr`, { method: 'DELETE', token: aarav.token });
  const d2 = await api('/api/patients/lookup', { method: 'POST', token: doctor.token, json: { qr_payload: q2.data.qr_payload } });
  check('revoked QR is rejected', d2.status === 400);
  const otherQr = await api(`/api/patients/${meA}/qr`, { method: 'DELETE', token: kamla.token });
  check("another patient cannot revoke someone else's QR", otherQr.status === 403);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
