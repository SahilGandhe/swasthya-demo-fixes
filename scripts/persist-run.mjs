/**
 * SWASTHYA - persistence wrapper for hosts with no persistent disk (e.g. Render free).
 *
 *   node scripts/persist-run.mjs      (use this as the start command)
 *
 * 1. On boot, if data/ has no database yet, restore the last snapshot from Cloudflare Workers KV.
 * 2. Start the app (server.ts) as a child process.
 * 3. Every PERSIST_INTERVAL_SEC (default 300) and on SIGTERM, snapshot data/ (a consistent SQLite copy
 *    plus the already-encrypted uploads) and upload it only if something changed.
 *
 * The snapshot is encrypted with AES-256-GCM (PERSIST_KEY = a long random string) before it leaves
 * the server. Required env: CF_ACCOUNT_ID, CF_KV_NAMESPACE_ID, CF_API_TOKEN, PERSIST_KEY.
 * If any is missing the wrapper just runs the app with no persistence (and says so in the log).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const DATA = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const { CF_ACCOUNT_ID, CF_KV_NAMESPACE_ID, CF_API_TOKEN, PERSIST_KEY } = process.env;
const KV_BASE = process.env.KV_BASE_URL || 'https://api.cloudflare.com/client/v4';
const INTERVAL = Math.max(30, Number(process.env.PERSIST_INTERVAL_SEC) || 300) * 1000;
const CHUNK = 20 * 1024 * 1024; // KV values max out at 25 MiB
// Any long random string works; the AES key is its SHA-256.
const key = crypto.createHash('sha256').update(PERSIST_KEY || '').digest();
const enabled = !!(CF_ACCOUNT_ID && CF_KV_NAMESPACE_ID && CF_API_TOKEN && (PERSIST_KEY || '').length >= 24);
const log = (...a) => console.log('[persist]', ...a);

const kvUrl = (k) => `${KV_BASE}/accounts/${CF_ACCOUNT_ID}/storage/kv/namespaces/${CF_KV_NAMESPACE_ID}/values/${encodeURIComponent(k)}`;
async function kvGet(k, bust = false) {
  // The KV REST read edge caches values (incl. 404s) for up to ~60s. During boot restore a
  // stale read can point at a just-rotated generation, so cache-bust every restore read.
  const url = bust ? `${kvUrl(k)}?_=${Date.now()}-${Math.random().toString(36).slice(2)}` : kvUrl(k);
  const r = await fetch(url, { headers: { Authorization: `Bearer ${CF_API_TOKEN}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`KV get ${k}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
async function kvPut(k, buf) {
  const r = await fetch(kvUrl(k), { method: 'PUT', headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/octet-stream' }, body: buf });
  if (!r.ok) throw new Error(`KV put ${k}: ${r.status} ${(await r.text()).slice(0, 200)}`);
}
async function kvDel(k) {
  await fetch(kvUrl(k), { method: 'DELETE', headers: { Authorization: `Bearer ${CF_API_TOKEN}` } }).catch(() => {});
}

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    const rel = path.relative(base, p);
    if (rel === 'backups' || rel.startsWith('backups' + path.sep)) continue;
    if (/^swasthya\.db(-wal|-shm)?$/.test(rel)) continue;
    if (e.isDirectory()) walk(p, base, out);
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

// Container: 4-byte header length, JSON header [{p, n}], then file bytes back to back.
function pack() {
  const files = [];
  const dbPath = path.join(DATA, 'swasthya.db');
  if (fs.existsSync(dbPath)) {
    const tmp = path.join(os.tmpdir(), `swasthya-snap-${process.pid}.db`);
    fs.rmSync(tmp, { force: true });
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    db.close();
    files.push({ p: 'swasthya.db', b: fs.readFileSync(tmp) });
    fs.rmSync(tmp, { force: true });
  }
  for (const rel of fs.existsSync(DATA) ? walk(DATA) : []) files.push({ p: rel, b: fs.readFileSync(path.join(DATA, rel)) });
  const header = Buffer.from(JSON.stringify(files.map((f) => ({ p: f.p, n: f.b.length }))));
  const len = Buffer.alloc(4); len.writeUInt32BE(header.length);
  return Buffer.concat([len, header, ...files.map((f) => f.b)]);
}
function unpack(buf) {
  const hl = buf.readUInt32BE(0);
  const header = JSON.parse(buf.subarray(4, 4 + hl).toString());
  let off = 4 + hl;
  for (const { p, n } of header) {
    const dest = path.resolve(DATA, p);
    if (!dest.startsWith(DATA + path.sep)) throw new Error('bad path in snapshot');
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    fs.writeFileSync(dest, buf.subarray(off, off + n), { mode: 0o600 });
    off += n;
  }
  return header.length;
}
const encrypt = (plain) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
};
const decrypt = (b) => {
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
};

async function restore() {
  let last;
  for (let attempt = 1; attempt <= 10; attempt++) {
    try { return await restoreOnce(); } catch (e) { last = e; log(`restore attempt ${attempt} failed: ${e.message}; retrying`); await new Promise(r => setTimeout(r, 8000)); }
  }
  throw last;
}

async function restoreOnce() {
  if (fs.existsSync(path.join(DATA, 'swasthya.db'))) { log('database already present, skipping restore'); return; }
  const ptrBuf = await kvGet('latest', true);
  if (!ptrBuf) { log('no snapshot found, starting fresh (first deploy)'); return; }
  const ptr = JSON.parse(ptrBuf.toString());
  const parts = [];
  for (let i = 0; i < ptr.chunks; i++) {
    const c = await kvGet(`snap:${ptr.gen}:${i}`, true);
    if (!c) throw new Error(`snapshot chunk ${i} missing`);
    parts.push(c);
  }
  const enc = Buffer.concat(parts);
  if (crypto.createHash('sha256').update(enc).digest('hex') !== ptr.sha) throw new Error('snapshot checksum mismatch');
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const n = unpack(decrypt(enc));
  log(`restored ${n} files from snapshot taken ${ptr.ts}`);
}

const startedAt = Date.now();
let lastHash = '';
let busy = false;
async function snapshot(reason) {
  if (!enabled || busy) return;
  // Never overwrite a good snapshot with an empty or half-booted data dir (e.g. a crash during boot).
  if (!fs.existsSync(path.join(DATA, 'swasthya.db')) || Date.now() - startedAt < 15_000) {
    log(`snapshot skipped (${reason}): app not up long enough or no database yet`);
    return;
  }
  busy = true;
  try {
    const plain = pack();
    const h = crypto.createHash('sha256').update(plain).digest('hex');
    if (h === lastHash) return;
    const enc = encrypt(plain);
    const prev = await kvGet('latest').then((b) => (b ? JSON.parse(b.toString()) : null)).catch(() => null);
    const gen = Date.now().toString(36);
    const chunks = Math.max(1, Math.ceil(enc.length / CHUNK));
    for (let i = 0; i < chunks; i++) await kvPut(`snap:${gen}:${i}`, enc.subarray(i * CHUNK, (i + 1) * CHUNK));
    await kvPut('latest', Buffer.from(JSON.stringify({ gen, chunks, sha: crypto.createHash('sha256').update(enc).digest('hex'), ts: new Date().toISOString() })));
    lastHash = h;
    if (prev) for (let i = 0; i < prev.chunks; i++) await kvDel(`snap:${prev.gen}:${i}`);
    log(`snapshot saved (${reason}, ${(enc.length / 1024).toFixed(0)} KiB, ${chunks} chunk${chunks > 1 ? 's' : ''})`);
  } catch (e) {
    log('snapshot failed:', e.message);
  } finally {
    busy = false;
  }
}

if (enabled) {
  try { await restore(); } catch (e) { log('RESTORE FAILED, refusing to start with empty data:', e.message); process.exit(1); }
} else {
  log('persistence DISABLED (set CF_ACCOUNT_ID, CF_KV_NAMESPACE_ID, CF_API_TOKEN, PERSIST_KEY); data is lost on restart');
}

const child = spawn(process.execPath, ['--experimental-strip-types', 'server.ts'], { stdio: 'inherit', env: process.env });
let timer;
if (enabled) {
  setTimeout(() => snapshot('first'), 20_000).unref();
  timer = setInterval(() => snapshot('interval'), INTERVAL);
}
let stopping = false;
const stop = async (sig) => {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  child.kill(sig);
  await new Promise((r) => { child.once('exit', r); setTimeout(r, 8000).unref(); });
  await snapshot('shutdown');
  process.exit(0);
};
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
child.on('exit', async (code) => {
  if (stopping) return;
  clearInterval(timer);
  await snapshot('child-exit');
  process.exit(code ?? 1);
});
