import { reportError } from './alerts.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR } from '../db.ts';

/**
 * Small durable job queue backed by SQLite. Heavy work (assembling, scanning and encrypting a
 * multi-gigabyte upload) runs here instead of inside the HTTP request, one job at a time, and
 * survives a restart: jobs that were "running" when the process died are re-queued at boot.
 * One process is assumed (SQLite). Moving to several workers means moving the queue to Postgres/Redis.
 */
type Handler = (payload: Record<string, unknown>) => Promise<void>;
const handlers = new Map<string, Handler>();
export const TMP_UPLOAD_DIR = path.join(DATA_DIR, 'tmp-uploads');
fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true, mode: 0o700 });

export function registerJob(kind: string, h: Handler) { handlers.set(kind, h); }

export function enqueue(kind: string, payload: Record<string, unknown>, delayMs = 0) {
  const now = new Date();
  const id = `job-${crypto.randomUUID()}`;
  db.prepare('INSERT INTO jobs (id, kind, payload_json, status, run_after, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, kind, JSON.stringify(payload), 'queued', new Date(now.getTime() + delayMs).toISOString(), now.toISOString(), now.toISOString());
  setImmediate(tick);
  return id;
}

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const job = db.prepare("SELECT * FROM jobs WHERE status='queued' AND run_after <= ? ORDER BY created_at LIMIT 1").get(new Date().toISOString()) as
        | { id: string; kind: string; payload_json: string; attempts: number } | undefined;
      if (!job) break;
      db.prepare("UPDATE jobs SET status='running', attempts=attempts+1, updated_at=? WHERE id=?").run(new Date().toISOString(), job.id);
      const h = handlers.get(job.kind);
      try {
        if (!h) throw new Error(`no handler for ${job.kind}`);
        await h(JSON.parse(job.payload_json));
        db.prepare("UPDATE jobs SET status='done', updated_at=? WHERE id=?").run(new Date().toISOString(), job.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 300) : 'error';
        const retry = job.attempts < 3;
        db.prepare("UPDATE jobs SET status=?, last_error=?, run_after=?, updated_at=? WHERE id=?")
          .run(retry ? 'queued' : 'failed', msg, new Date(Date.now() + 15_000 * job.attempts).toISOString(), new Date().toISOString(), job.id);
        console.error('[jobs]', job.kind, 'failed:', msg);
        if (!retry) reportError(`background job failed (${job.kind})`);
      }
    }
  } finally { running = false; }
}

export function startWorker() {
  db.prepare("UPDATE jobs SET status='queued' WHERE status='running'").run();
  const t = setInterval(tick, 5_000);
  t.unref();
  setImmediate(tick);
}

export function queueStats() {
  return db.prepare("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status").all() as Array<{ status: string; n: number }>;
}
