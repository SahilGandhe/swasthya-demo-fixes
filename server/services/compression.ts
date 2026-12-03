// Lossless compression of idle documents. Files are encrypted at rest and encrypted data does not
// compress, so an idle file is decrypted, gzipped (level 9), then encrypted again under a new key. The
// result replaces the original only when it is genuinely smaller (at least MIN_SAVING). Reading a
// compressed document gives back the exact original bytes (the sha256 on record is unchanged).
// Many reports are PDFs or JPEGs that are already compressed, so expect little or no saving on those;
// those files are marked as checked and left alone. The real numbers are reported, not assumed.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { db, UPLOAD_ROOT } from '../db.ts';
import { DocumentEncryptor, decryptFile } from './documentCrypto.ts';

const MIN_SAVING = 0.05;

export interface DocStreamRow {
  id: string; storage_path: string; enc_version: number; wrapped_dek: string | null; kek_id: string | null; compressed?: number | null;
}

/** Plaintext (original bytes) stream for a stored document, whether or not it was compressed. */
export function documentStream(doc: DocStreamRow, resolved: string): Readable {
  const src = Readable.from(decryptFile(doc.id, resolved, doc.wrapped_dek!, doc.kek_id!));
  if (!doc.compressed) return src;
  const gunzip = zlib.createGunzip();
  src.on('error', (e) => gunzip.destroy(e));
  return src.pipe(gunzip);
}

export function touchAccessed(docId: string) {
  try { db.prepare('UPDATE medical_documents SET last_accessed_at = ? WHERE id = ?').run(new Date().toISOString(), docId); } catch { /* best effort */ }
}

export interface CompressionResult { checked: number; compressed: number; skipped: number; saved_bytes: number }

export async function compressIdleDocuments(idleDays = Number(process.env.COMPRESS_IDLE_DAYS || 30), limit = 50): Promise<CompressionResult> {
  const cutoff = new Date(Date.now() - idleDays * 86_400_000).toISOString();
  const rows = db.prepare(`
    SELECT id, storage_path, wrapped_dek, kek_id, enc_version, file_size_bytes
    FROM medical_documents
    WHERE deleted_at IS NULL AND enc_version = 1 AND wrapped_dek IS NOT NULL AND compressed = 0 AND compress_checked = 0
      AND COALESCE(last_accessed_at, created_at) <= ?
    ORDER BY created_at ASC LIMIT ?
  `).all(cutoff, limit) as unknown as Array<DocStreamRow & { file_size_bytes: number }>;
  const out: CompressionResult = { checked: 0, compressed: 0, skipped: 0, saved_bytes: 0 };
  for (const d of rows) {
    out.checked++;
    const resolved = path.resolve(d.storage_path);
    if (!resolved.startsWith(path.resolve(UPLOAD_ROOT) + path.sep) || !fs.existsSync(resolved)) { out.skipped++; continue; }
    const tmp = `${resolved}.cmp`;
    try {
      const before = fs.statSync(resolved).size;
      const enc = new DocumentEncryptor(d.id, tmp);
      const gz = zlib.createGzip({ level: 9 });
      const done = (async () => { for await (const chunk of gz) await enc.push(chunk as Buffer); })();
      for await (const chunk of decryptFile(d.id, resolved, d.wrapped_dek!, d.kek_id!)) gz.write(chunk);
      gz.end();
      await done;
      const meta = await enc.finish();
      const after = fs.statSync(tmp).size;
      if (after > before * (1 - MIN_SAVING)) {
        fs.rmSync(tmp, { force: true });
        db.prepare('UPDATE medical_documents SET compress_checked = 1 WHERE id = ?').run(d.id);
        out.skipped++;
        continue;
      }
      fs.renameSync(tmp, resolved);
      db.prepare('UPDATE medical_documents SET compressed = 1, compress_checked = 1, stored_bytes = ?, wrapped_dek = ?, kek_id = ? WHERE id = ?')
        .run(after, meta.wrapped_dek, meta.kek_id, d.id);
      out.compressed++; out.saved_bytes += before - after;
    } catch {
      fs.rmSync(tmp, { force: true });
      out.skipped++;
    }
  }
  return out;
}

/** Real disk use vs. original size for one patient. */
export function storageFor(patientId: string) {
  const r = db.prepare(`
    SELECT COALESCE(SUM(file_size_bytes),0) AS original,
           COALESCE(SUM(CASE WHEN compressed = 1 AND stored_bytes IS NOT NULL THEN stored_bytes ELSE file_size_bytes END),0) AS used,
           COALESCE(SUM(compressed),0) AS compressed_files
    FROM medical_documents WHERE patient_id = ? AND deleted_at IS NULL
  `).get(patientId) as { original: number; used: number; compressed_files: number };
  return { used_bytes: Number(r.used), original_bytes: Number(r.original), saved_bytes: Number(r.original) - Number(r.used), compressed_files: Number(r.compressed_files) };
}
