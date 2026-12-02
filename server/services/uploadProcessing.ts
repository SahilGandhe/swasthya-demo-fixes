import { DatabaseSync } from 'node:sqlite';
import { reportError } from './alerts.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, UPLOAD_ROOT, DATA_DIR } from '../db.ts';
import { registerJob, TMP_UPLOAD_DIR, enqueue } from './jobs.ts';
import { DocumentEncryptor, decryptFile, rewrapDek } from './documentCrypto.ts';
import { StreamScanner } from './scanner.ts';
import { detectFileType, imageDimensionsTooLarge, SERVABLE_MIME } from './fileTypes.ts';
import { auditEvent } from './auditChain.ts';
import { keys } from './keyManagement.ts';

type Session = {
  id: string; patient_id: string; user_id: string; filename: string; declared_mime: string; size_bytes: number;
  chunk_size: number; total_chunks: number; title: string; category: string; facility_name: string;
  document_date: string; notes: string; status: string;
};

const MAX_TEXT_BYTES = 5 * 1024 * 1024;

export function sessionDir(id: string) { return path.join(TMP_UPLOAD_DIR, id); }
export function removeSessionFiles(id: string) { fs.rmSync(sessionDir(id), { recursive: true, force: true }); }

function fail(sessionId: string, message: string, action = 'UPLOAD_FAILED') {
  db.prepare("UPDATE upload_sessions SET status='failed', stage=NULL, error=?, updated_at=? WHERE id=?").run(message, new Date().toISOString(), sessionId);
  removeSessionFiles(sessionId);
  const s = db.prepare('SELECT user_id, patient_id FROM upload_sessions WHERE id=?').get(sessionId) as { user_id: string; patient_id: string } | undefined;
  auditEvent({ actor: s?.user_id, action, subject: sessionId, detail: message.slice(0, 160) });
}

/**
 * Turns a finished set of chunks into a stored, encrypted, scanned document.
 * One streaming pass, constant memory: read chunk -> detect type / scan / hash -> encrypt -> delete chunk.
 */
async function processUpload(payload: Record<string, unknown>) {
  const sessionId = String(payload.session_id);
  const s = db.prepare('SELECT * FROM upload_sessions WHERE id = ?').get(sessionId) as Session | undefined;
  if (!s || s.status !== 'processing') return;
  const setStage = (stage: string) => db.prepare('UPDATE upload_sessions SET stage=?, updated_at=? WHERE id=?').run(stage, new Date().toISOString(), s.id);
  setStage('Encrypting and scanning');

  const docId = `doc-${crypto.randomUUID()}`;
  const outPath = path.join(UPLOAD_ROOT, `${docId}.enc`);
  const enc = new DocumentEncryptor(docId, outPath);
  let scanner: StreamScanner | null = null;
  let detected: ReturnType<typeof detectFileType> = null;
  let head = Buffer.alloc(0);
  try {
    for (let i = 0; i < s.total_chunks; i++) {
      const part = path.join(sessionDir(s.id), `${i}.part`);
      const buf = fs.readFileSync(part);
      if (i === 0) {
        head = buf.subarray(0, 1024 * 1024);
        detected = detectFileType(head, s.size_bytes <= MAX_TEXT_BYTES && s.total_chunks === 1);
        if (!detected || !SERVABLE_MIME.has(detected.mime)) { enc.abort(); fs.rmSync(outPath, { force: true }); return fail(s.id, 'File content does not match an allowed type. Upload a genuine PDF, PNG, JPG, TXT or DICOM file.', 'UPLOAD_REJECTED_TYPE'); }
        if (detected.mime === 'text/plain' && s.size_bytes > MAX_TEXT_BYTES) { enc.abort(); fs.rmSync(outPath, { force: true }); return fail(s.id, 'Text files are limited to 5 MB.', 'UPLOAD_REJECTED_TYPE'); }
        const declaredBinary = ['application/pdf', 'image/png', 'image/jpeg', 'application/dicom'].includes(s.declared_mime);
        if (declaredBinary && s.declared_mime !== detected.mime) { enc.abort(); fs.rmSync(outPath, { force: true }); return fail(s.id, 'File content does not match its declared type.', 'UPLOAD_REJECTED_TYPE'); }
        if (imageDimensionsTooLarge(head, detected.mime)) { enc.abort(); fs.rmSync(outPath, { force: true }); return fail(s.id, 'Image dimensions are unreasonably large.', 'UPLOAD_REJECTED_BOMB'); }
        scanner = new StreamScanner(detected.mime);
      }
      await scanner!.push(buf);
      await enc.push(buf);
      fs.rmSync(part, { force: true });
    }
    const meta = await enc.finish();
    if (enc.plaintextBytes !== s.size_bytes) { fs.rmSync(outPath, { force: true }); return fail(s.id, 'Size mismatch after assembly.'); }
    setStage('Final checks');
    const scan = await scanner!.finish();
    if (scan.status === 'infected') { fs.rmSync(outPath, { force: true }); return fail(s.id, `Blocked by content checks (${scan.detail}).`, 'UPLOAD_REJECTED_SCAN'); }
    if (scan.status === 'scanner_error') { fs.rmSync(outPath, { force: true }); return fail(s.id, 'The antivirus scanner was unreachable. Please retry shortly.', 'UPLOAD_SCANNER_DOWN'); }

    const dup = db.prepare('SELECT id, title, document_date FROM medical_documents WHERE patient_id=? AND sha256_hash=? AND deleted_at IS NULL').get(s.patient_id, meta.sha256) as
      | { id: string; title: string; document_date: string } | undefined;
    if (dup) { fs.rmSync(outPath, { force: true }); return fail(s.id, `Duplicate document: an identical file already exists ("${dup.title}", dated ${dup.document_date}).`, 'UPLOAD_DUPLICATE'); }

    // Text for search / AI. Only small files are read back; large files are stored and shown, not indexed.
    let extracted: string;
    if (detected!.mime === 'text/plain') {
      extracted = head.toString('utf8');
    } else {
      extracted = `[Uploaded ${detected!.mime} file: ${s.filename.slice(0, 120)}, ${s.size_bytes} bytes. File stored securely. No text is read from this file]. Notes: ${s.notes || 'None provided.'}`;
    }

    const user = db.prepare('SELECT full_name, role FROM users WHERE id = ?').get(s.user_id) as { full_name: string; role: string };
    const verification = user.role === 'patient' ? 'patient_uploaded' : 'verified';
    const nowIso = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare(`INSERT INTO medical_documents (
          id, patient_id, uploaded_by_user_id, facility_name, title, category, document_date, mime_type, file_size_bytes, sha256_hash,
          storage_path, raw_extracted_text, page_count, verification_status, created_at, enc_version, wrapped_dek, kek_id, scan_status, scan_detail, original_filename
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,1,?,?,?,?,?)`)
        .run(docId, s.patient_id, s.user_id, s.facility_name, s.title, s.category, s.document_date, detected!.mime, s.size_bytes, meta.sha256,
          outPath, extracted, verification, nowIso, meta.wrapped_dek, meta.kek_id, scan.status, scan.detail, s.filename.slice(0, 200));
      db.prepare(`INSERT INTO medical_records (id, document_id, patient_id, record_type, summary_headline, recorded_at, clinician_name, facility_name, provenance_status)
          VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(`rec-${crypto.randomUUID()}`, docId, s.patient_id, s.category, s.title, s.document_date, user.full_name, s.facility_name, verification);
      db.prepare("UPDATE upload_sessions SET status='ready', stage=NULL, document_id=?, error=NULL, updated_at=? WHERE id=?").run(docId, nowIso, s.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    auditEvent({ actor: s.user_id, action: 'UPLOAD_COMPLETED', subject: docId, detail: `bytes=${s.size_bytes} scan=${scan.status}` });
    removeSessionFiles(s.id);
  } catch (err) {
    enc.abort();
    fs.rmSync(outPath, { force: true });
    throw err;
  }
}

export function registerUploadJobs() {
  registerJob('process_upload', processUpload);
  registerJob('maintenance', async () => { maintenance(); enqueue('maintenance', {}, 10 * 60_000); });
  enqueue('maintenance', {}, 60_000);
}

/** Expire abandoned uploads, purge erased documents, drop old job rows. */
/** Daily consistent copy of the database file (documents are not in it; they are encrypted files in uploads/). Keeps the last 7. */
function backupDatabase() {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const files = fs.readdirSync(dir).filter((f) => /^swasthya-\d{8}T\d{6}Z\.db$/.test(f)).sort();
  const last = files[files.length - 1];
  const everyH = Number(process.env.BACKUP_INTERVAL_HOURS || 24);
  if (last) {
    const age = Date.now() - fs.statSync(path.join(dir, last)).mtimeMs;
    if (age < everyH * 3600_000) return;
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const target = path.join(dir, `swasthya-${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(target);
  fs.chmodSync(target, 0o600);
  // Verify the backup is restorable before calling the day a success: open it read-only and
  // run SQLite's own integrity check. A corrupt backup nobody noticed is worse than none.
  const check = new DatabaseSync(target, { readOnly: true });
  try {
    const row = check.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
    if (row?.integrity_check !== 'ok') throw new Error('backup integrity_check not ok');
    console.log(`[maintenance] backup verified ok (${Math.round(fs.statSync(target).size / 1024)} KB)`);
  } finally {
    check.close();
  }
  for (const f of [...files, `swasthya-${stamp}.db`].slice(0, -7)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Optional liveness ping (e.g. healthchecks.io): a miss past period+grace triggers an email alert. */
export function uptimePing() {
  const ping = process.env.UPTIME_PING_URL;
  if (!ping || !/^https:\/\/[\w.-]+(?::\d+)?\//.test(ping)) return;
  fetch(ping, { method: 'POST', signal: AbortSignal.timeout(8000) }).catch(() => {});
}

export function maintenance() {
  uptimePing();
  try { backupDatabase(); } catch (e) { { console.error('[backup] failed:', e instanceof Error ? e.message : 'error'); reportError('database backup failed'); } }
  const now = new Date().toISOString();
  const stale = db.prepare("SELECT id FROM upload_sessions WHERE status='uploading' AND expires_at < ?").all(now) as Array<{ id: string }>;
  for (const s of stale) {
    db.prepare("UPDATE upload_sessions SET status='expired', updated_at=? WHERE id=?").run(now, s.id);
    removeSessionFiles(s.id);
  }
  // Orphan temp directories (a crash between creating files and the DB row).
  for (const d of fs.readdirSync(TMP_UPLOAD_DIR)) {
    const row = db.prepare('SELECT status FROM upload_sessions WHERE id = ?').get(d) as { status: string } | undefined;
    if (!row || ['cancelled', 'expired', 'failed', 'ready'].includes(row.status)) removeSessionFiles(d);
  }
  // Crypto-erasure of deleted documents after the grace period: destroy the wrapped key, then the file.
  const grace = Number(process.env.DELETE_GRACE_DAYS || 7);
  const cutoff = new Date(Date.now() - grace * 86400_000).toISOString();
  const doomed = db.prepare('SELECT id, storage_path FROM medical_documents WHERE deleted_at IS NOT NULL AND deleted_at < ? AND (wrapped_dek IS NOT NULL OR enc_version = 0)').all(cutoff) as Array<{ id: string; storage_path: string }>;
  for (const d of doomed) {
    db.prepare("UPDATE medical_documents SET wrapped_dek = NULL, raw_extracted_text = '[erased]' WHERE id = ?").run(d.id);
    const resolved = path.resolve(d.storage_path);
    if (resolved.startsWith(path.resolve(UPLOAD_ROOT) + path.sep)) fs.rmSync(resolved, { force: true });
    auditEvent({ action: 'DOCUMENT_ERASED', subject: d.id });
  }
  db.prepare("DELETE FROM jobs WHERE status IN ('done','failed') AND updated_at < ?").run(new Date(Date.now() - 7 * 86400_000).toISOString());
  db.prepare("DELETE FROM upload_sessions WHERE status IN ('cancelled','expired','failed') AND updated_at < ?").run(new Date(Date.now() - 14 * 86400_000).toISOString());
}

/**
 * One-time (idempotent) upgrade of documents stored before encryption existed: each plaintext file
 * is encrypted in place and its row switched to enc_version = 1. Safe to run on every boot.
 */
export async function encryptLegacyDocuments() {
  const rows = db.prepare("SELECT id, storage_path, mime_type FROM medical_documents WHERE enc_version = 0 AND deleted_at IS NULL").all() as Array<{ id: string; storage_path: string; mime_type: string }>;
  let n = 0;
  for (const r of rows) {
    const resolved = path.resolve(r.storage_path);
    if (!resolved.startsWith(path.resolve(UPLOAD_ROOT) + path.sep) || !fs.existsSync(resolved)) continue;
    const encPath = path.join(UPLOAD_ROOT, `${r.id}.enc`);
    const e = new DocumentEncryptor(r.id, encPath);
    try {
      for await (const chunk of fs.createReadStream(resolved, { highWaterMark: 4 * 1024 * 1024 })) await e.push(chunk as Buffer);
      const meta = await e.finish();
      db.prepare('UPDATE medical_documents SET enc_version=1, wrapped_dek=?, kek_id=?, storage_path=?, scan_status=? WHERE id=?').run(meta.wrapped_dek, meta.kek_id, encPath, 'legacy_unscanned', r.id);
      fs.rmSync(resolved, { force: true });
      n++;
    } catch {
      e.abort(); fs.rmSync(encPath, { force: true });
    }
  }
  if (n) console.log(`[security] encrypted ${n} legacy document file(s) at rest`);
}

/** Rotate the key-encryption key: re-wrap every document key under the active KEK. No file is rewritten. */
export function rotateKeks(): { rewrapped: number; active: string } {
  const rows = db.prepare("SELECT id, wrapped_dek, kek_id FROM medical_documents WHERE enc_version = 1 AND wrapped_dek IS NOT NULL AND kek_id != ?").all(keys.activeKeyId()) as Array<{ id: string; wrapped_dek: string; kek_id: string }>;
  let n = 0;
  for (const r of rows) {
    const w = rewrapDek(r.id, r.wrapped_dek, r.kek_id);
    db.prepare('UPDATE medical_documents SET wrapped_dek=?, kek_id=? WHERE id=?').run(w.wrapped_dek, w.kek_id, r.id);
    n++;
  }
  auditEvent({ action: 'KEK_ROTATED', detail: `active=${keys.activeKeyId()} rewrapped=${n}` });
  return { rewrapped: n, active: keys.activeKeyId() };
}
