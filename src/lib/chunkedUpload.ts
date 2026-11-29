/**
 * Resumable chunked uploader. Talks to /api/uploads (see docs/LARGE_FILE_UPLOADS.md).
 * - 8 MiB chunks, each sent with its SHA-256; the server verifies it.
 * - Failed chunks retry with exponential backoff; pause/resume/cancel supported.
 * - If the tab is closed, picking the same file again resumes: the server reports which chunks it already has,
 *   and the session id is remembered in localStorage keyed by name+size+lastModified+patient.
 */
export interface UploadProgress {
  phase: 'preparing' | 'uploading' | 'paused' | 'processing' | 'done' | 'error' | 'cancelled';
  sentBytes: number;
  totalBytes: number;
  message?: string;
  documentId?: string;
}

interface Meta { patientId: string; title: string; category: string; facility?: string; documentDate?: string }
interface Session { id: string; status: string; stage: string | null; error: string | null; document_id: string | null; chunk_size: number; total_chunks: number; received_chunks: number[] }

const H = { 'X-Requested-With': 'swasthya-web' };
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function j<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error((data as { error?: string }).error || `Request failed (${res.status})`) as Error & { status?: number }; e.status = res.status; throw e; }
  return data as T;
}

export class ChunkedUpload {
  private paused = false;
  private cancelled = false;
  private resumeWaiters: Array<() => void> = [];
  private ctl: AbortController | null = null;
  constructor(private file: File, private meta: Meta, private onProgress: (p: UploadProgress) => void) {}

  pause() { this.paused = true; this.ctl?.abort(); }
  resume() { this.paused = false; this.resumeWaiters.splice(0).forEach((f) => f()); }
  async cancel(sessionId?: string) {
    this.cancelled = true; this.ctl?.abort(); this.resume();
    if (sessionId) await fetch(`/api/uploads/${sessionId}`, { method: 'DELETE', headers: H }).catch(() => {});
  }

  private key() { return `swasthya_upload_${this.meta.patientId}_${this.file.name}_${this.file.size}_${this.file.lastModified}`; }
  private emit(p: Partial<UploadProgress> & { phase: UploadProgress['phase'] }, sent: number) { this.onProgress({ sentBytes: sent, totalBytes: this.file.size, ...p }); }

  async run(): Promise<string> {
    const f = this.file;
    this.emit({ phase: 'preparing' }, 0);
    let session: Session | null = null;
    const saved = localStorage.getItem(this.key());
    if (saved) {
      try { session = await j<Session>(await fetch(`/api/uploads/${saved}`, { headers: H })); if (session.status !== 'uploading') session = null; } catch { session = null; }
    }
    if (!session) {
      session = await j<Session>(await fetch('/api/uploads', {
        method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
        body: JSON.stringify({ patient_id: this.meta.patientId, filename: f.name, mime: f.type || 'application/octet-stream', size: f.size, title: this.meta.title, category: this.meta.category, facility_name: this.meta.facility, document_date: this.meta.documentDate }),
      }));
      localStorage.setItem(this.key(), session.id);
    }
    const s = session;
    const have = new Set(s.received_chunks);
    const digests: Uint8Array[] = new Array(s.total_chunks);
    let sent = 0;
    for (const i of have) sent += Math.min(s.chunk_size, f.size - i * s.chunk_size);
    this.emit({ phase: 'uploading' }, sent);

    for (let i = 0; i < s.total_chunks; i++) {
      const part = await f.slice(i * s.chunk_size, Math.min(f.size, (i + 1) * s.chunk_size)).arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', part);
      digests[i] = new Uint8Array(digest);
      if (have.has(i)) continue;
      for (let attempt = 0; ; attempt++) {
        if (this.cancelled) { this.emit({ phase: 'cancelled' }, sent); throw new Error('Upload cancelled.'); }
        if (this.paused) { this.emit({ phase: 'paused' }, sent); await new Promise<void>((r) => this.resumeWaiters.push(r)); this.emit({ phase: 'uploading' }, sent); }
        if (this.cancelled) { this.emit({ phase: 'cancelled' }, sent); throw new Error('Upload cancelled.'); }
        try {
          this.ctl = new AbortController();
          const r = await fetch(`/api/uploads/${s.id}/chunks/${i}`, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/octet-stream', 'X-Chunk-SHA256': hex(digest) }, body: part, signal: this.ctl.signal });
          await j(r);
          break;
        } catch (e) {
          if (this.paused || this.cancelled) continue;
          const status = (e as { status?: number }).status;
          if ((status && status >= 400 && status < 500 && status !== 408 && status !== 429) || attempt >= 6) {
            this.emit({ phase: 'error', message: e instanceof Error ? e.message : 'Upload failed.' }, sent);
            throw e;
          }
          await sleep(Math.min(15000, 500 * 2 ** attempt));
        }
      }
      sent += part.byteLength;
      this.emit({ phase: 'uploading' }, sent);
    }

    // Tree hash = SHA-256 over the concatenated per-chunk digests; the server recomputes and compares.
    const concat = new Uint8Array(digests.length * 32);
    digests.forEach((d, i) => concat.set(d, i * 32));
    const tree = hex(await crypto.subtle.digest('SHA-256', concat));
    await j(await fetch(`/api/uploads/${s.id}/complete`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ tree_hash: tree }) }));
    this.emit({ phase: 'processing', message: 'Checking, scanning and encrypting' }, f.size);
    for (let n = 0; n < 1200; n++) {
      const st = await j<Session>(await fetch(`/api/uploads/${s.id}`, { headers: H }));
      if (st.status === 'ready') {
        localStorage.removeItem(this.key());
        this.emit({ phase: 'done', documentId: st.document_id || undefined }, f.size);
        return st.document_id || '';
      }
      if (st.status === 'failed' || st.status === 'rejected') {
        localStorage.removeItem(this.key());
        this.emit({ phase: 'error', message: st.error || 'The file was rejected.' }, f.size);
        throw new Error(st.error || 'The file was rejected.');
      }
      if (st.stage) this.emit({ phase: 'processing', message: st.stage }, f.size);
      await sleep(800);
    }
    throw new Error('Processing is taking longer than expected. Check the vault later.');
  }
}
export const sessionKeyFor = (patientId: string, f: File) => `swasthya_upload_${patientId}_${f.name}_${f.size}_${f.lastModified}`;
