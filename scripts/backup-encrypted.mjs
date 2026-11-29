/**
 * SWASTHYA - encrypted backup and verified restore.
 *   BACKUP_KEY=<base64 of 32 random bytes> node scripts/backup-encrypted.mjs backup [outDir]
 *   BACKUP_KEY=...                         node scripts/backup-encrypted.mjs verify <backupDir>
 *   BACKUP_KEY=...                         node scripts/backup-encrypted.mjs restore <backupDir> [targetDataDir]
 * The database snapshot is encrypted with AES-256-GCM (BACKUP_KEY). Uploaded documents are already
 * encrypted at rest and are copied as-is. Neither the backup key nor the KEKs are stored in the backup:
 * keep SWASTHYA_KEKS and BACKUP_KEY in a separate place, or the backup cannot be read.
 * Copy the output folder off the server (another disk/region); a same-disk copy is not a backup.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const [cmd, arg1, arg2] = process.argv.slice(2);
const DATA = path.resolve(process.cwd(), 'data');
const key = Buffer.from(process.env.BACKUP_KEY || '', 'base64');
if (key.length !== 32) { console.error('Set BACKUP_KEY to base64 of exactly 32 random bytes (openssl rand -base64 32).'); process.exit(2); }
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function encrypt(src, dst) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const out = Buffer.concat([c.update(fs.readFileSync(src)), c.final()]);
  fs.writeFileSync(dst, Buffer.concat([Buffer.from('SWB1'), iv, c.getAuthTag(), out]), { mode: 0o600 });
}
function decrypt(src) {
  const b = fs.readFileSync(src);
  if (b.subarray(0, 4).toString() !== 'SWB1') throw new Error('not a SWASTHYA backup file');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(4, 16));
  d.setAuthTag(b.subarray(16, 32));
  return Buffer.concat([d.update(b.subarray(32)), d.final()]);
}

if (cmd === 'backup') {
  const dest = path.resolve(arg1 || path.join(DATA, 'backups', new Date().toISOString().replace(/[:.]/g, '-')));
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  const snap = path.join(dest, '.snap.db');
  const db = new DatabaseSync(path.join(DATA, 'swasthya.db'));
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`);
  db.close();
  encrypt(snap, path.join(dest, 'database.swb')); fs.rmSync(snap);
  fs.cpSync(path.join(DATA, 'uploads'), path.join(dest, 'uploads'), { recursive: true });
  const files = {};
  files['database.swb'] = sha(path.join(dest, 'database.swb'));
  for (const f of fs.readdirSync(path.join(dest, 'uploads'))) files[`uploads/${f}`] = sha(path.join(dest, 'uploads', f));
  fs.writeFileSync(path.join(dest, 'MANIFEST.json'), JSON.stringify({ created: new Date().toISOString(), files }, null, 2));
  console.log(`Backup written: ${dest}  (${Object.keys(files).length} files)`);
} else if (cmd === 'verify' || cmd === 'restore') {
  const dir = path.resolve(arg1 || '.');
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'MANIFEST.json'), 'utf8'));
  let bad = 0;
  for (const [f, h] of Object.entries(m.files)) if (!fs.existsSync(path.join(dir, f)) || sha(path.join(dir, f)) !== h) { console.error(`MISMATCH ${f}`); bad++; }
  const dbBytes = decrypt(path.join(dir, 'database.swb'));
  console.log(bad ? `FAILED: ${bad} file(s) changed or missing` : `OK: ${Object.keys(m.files).length} files match the manifest; database decrypts (${dbBytes.length} bytes)`);
  if (bad) process.exit(1);
  if (cmd === 'restore') {
    const target = path.resolve(arg2 || DATA);
    fs.mkdirSync(path.join(target, 'uploads'), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(target, 'swasthya.db'), dbBytes, { mode: 0o600 });
    fs.cpSync(path.join(dir, 'uploads'), path.join(target, 'uploads'), { recursive: true });
    console.log(`Restored to ${target}. Start the server with the same SWASTHYA_KEKS as before.`);
  }
} else { console.error('Usage: backup [outDir] | verify <dir> | restore <dir> [targetDataDir]'); process.exit(2); }
