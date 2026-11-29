import crypto from 'node:crypto';
import { db } from '../db.ts';

/**
 * Tamper-evident security audit trail. Each row stores the SHA-256 of its own content plus the
 * previous row's hash, so editing or deleting an old row breaks every hash after it.
 * (This detects tampering after the fact. It does not stop someone with database write access
 * from rewriting the whole chain; ship the head hash to an external store for that.)
 * Rows hold identifiers only: never document contents, names or free-text medical data.
 */
export function auditEvent(e: { actor?: string | null; action: string; subject?: string; detail?: string; ip?: string }) {
  const ts = new Date().toISOString();
  const row = db.prepare('SELECT hash FROM audit_chain ORDER BY seq DESC LIMIT 1').get() as { hash: string } | undefined;
  const prev = row?.hash ?? 'GENESIS';
  const body = [ts, e.actor ?? '', e.action, e.subject ?? '', e.detail ?? '', e.ip ?? '', prev].join('|');
  const hash = crypto.createHash('sha256').update(body).digest('hex');
  db.prepare(
    'INSERT INTO audit_chain (ts, actor_user_id, action, subject, detail, ip, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?)'
  ).run(ts, e.actor ?? null, e.action, e.subject ?? '', e.detail ?? '', e.ip ?? '', prev, hash);
}

export function verifyAuditChain(): { ok: boolean; rows: number; broken_at?: number; head: string } {
  const rows = db.prepare('SELECT * FROM audit_chain ORDER BY seq ASC').all() as Array<{
    seq: number; ts: string; actor_user_id: string | null; action: string; subject: string; detail: string; ip: string; prev_hash: string; hash: string;
  }>;
  let prev = 'GENESIS';
  for (const r of rows) {
    const body = [r.ts, r.actor_user_id ?? '', r.action, r.subject, r.detail, r.ip, prev].join('|');
    const h = crypto.createHash('sha256').update(body).digest('hex');
    if (r.prev_hash !== prev || r.hash !== h) return { ok: false, rows: rows.length, broken_at: r.seq, head: prev };
    prev = r.hash;
  }
  return { ok: true, rows: rows.length, head: prev };
}
