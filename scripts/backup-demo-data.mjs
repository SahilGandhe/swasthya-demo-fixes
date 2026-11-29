/**
 * SWASTHYA - demo data backup (preparation only)
 *
 * Snapshots the synthetic demo dataset: the SQLite database (via VACUUM INTO,
 * so the copy is consistent even while the server is running) and the uploaded
 * files directory. Output goes to data/backups/<timestamp>/ with a manifest.
 *
 * This is a convenience for the synthetic demo copy. It is NOT a production
 * backup strategy: backups stay on the same local disk, are not encrypted,
 * and no restore automation or off-site copy is provided. Real patient data
 * would require managed, encrypted, access-controlled backups.
 *
 * Usage: node scripts/backup-demo-data.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'swasthya.db');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dest = path.join(DATA_DIR, 'backups', stamp);
fs.mkdirSync(dest, { recursive: true });

let dbCopied = false;
if (fs.existsSync(DB_PATH)) {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const target = path.join(dest, 'swasthya.db');
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  db.close();
  dbCopied = true;
}

let uploadCount = 0;
if (fs.existsSync(UPLOADS_DIR)) {
  fs.cpSync(UPLOADS_DIR, path.join(dest, 'uploads'), { recursive: true });
  uploadCount = fs.readdirSync(path.join(dest, 'uploads')).length;
}

fs.writeFileSync(
  path.join(dest, 'MANIFEST.txt'),
  [
    `SWASTHYA demo backup`,
    `Created: ${new Date().toISOString()}`,
    `Database copied: ${dbCopied ? 'yes' : 'no (not found)'}`,
    `Uploaded files copied: ${uploadCount}`,
    ``,
    `Contents: synthetic demo data only. Not encrypted, same-disk copy.`,
    `Restore (demo): stop the server, replace data/swasthya.db and data/uploads/`,
    `with the copies in this folder, then start the server again.`,
  ].join('\n')
);

console.log(`Backup written to ${dest}`);
console.log(`  database: ${dbCopied ? 'copied' : 'not found'}`);
console.log(`  uploads:  ${uploadCount} file(s)`);
