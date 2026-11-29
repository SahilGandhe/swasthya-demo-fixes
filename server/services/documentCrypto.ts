import crypto from 'node:crypto';
import fs from 'node:fs';
import { keys } from './keyManagement.ts';

/**
 * Streaming authenticated encryption for stored documents (AES-256-GCM, chunked).
 *
 * A 2 GB file cannot be one GCM message (a single auth tag over everything forces buffering the
 * whole file), so the file is split into fixed-size chunks and each chunk is sealed on its own.
 *
 *   header: "SWE1" | chunkSize (u32 BE) | noncePrefix (4 bytes)
 *   chunk i: ciphertext | 16-byte tag      nonce = noncePrefix | i (u64 BE)
 *   AAD per chunk: docId | i | isLast       -> reordering, dropping or truncating chunks fails the tag check.
 *
 * Each document gets its own random 256-bit data key (DEK); the DEK is wrapped by the KEK
 * (see keyManagement.ts) and stored in the database next to the document row.
 */
const MAGIC = Buffer.from('SWE1');
export const ENC_CHUNK = 1024 * 1024;
const HEADER_LEN = 12;
const TAG_LEN = 16;

function nonce(prefix: Buffer, index: number): Buffer {
  const n = Buffer.alloc(12);
  prefix.copy(n, 0);
  n.writeBigUInt64BE(BigInt(index), 4);
  return n;
}
function aad(docId: string, index: number, last: boolean): Buffer {
  return Buffer.from(`${docId}|${index}|${last ? 1 : 0}`);
}

export interface EncryptionMeta {
  wrapped_dek: string; // base64
  kek_id: string;
  enc_version: 1;
}

export class DocumentEncryptor {
  private dek = crypto.randomBytes(32);
  private prefix = crypto.randomBytes(4);
  private index = 0;
  private pending: Buffer = Buffer.alloc(0);
  private out: fs.WriteStream;
  private docId: string;
  private headerWritten = false;
  private plainHash = crypto.createHash('sha256');
  plaintextBytes = 0;
  ciphertextBytes = 0;

  constructor(docId: string, outPath: string) {
    this.docId = docId;
    this.out = fs.createWriteStream(outPath, { mode: 0o600, flags: 'wx' });
  }

  private async write(buf: Buffer) {
    this.ciphertextBytes += buf.length;
    if (!this.out.write(buf)) await new Promise<void>((r) => this.out.once('drain', () => r()));
  }

  private seal(plain: Buffer, last: boolean): Buffer {
    const c = crypto.createCipheriv('aes-256-gcm', this.dek, nonce(this.prefix, this.index));
    c.setAAD(aad(this.docId, this.index, last));
    const ct = Buffer.concat([c.update(plain), c.final()]);
    this.index += 1;
    return Buffer.concat([ct, c.getAuthTag()]);
  }

  async push(data: Buffer) {
    if (!this.headerWritten) {
      const h = Buffer.alloc(HEADER_LEN);
      MAGIC.copy(h, 0);
      h.writeUInt32BE(ENC_CHUNK, 4);
      this.prefix.copy(h, 8);
      await this.write(h);
      this.headerWritten = true;
    }
    this.plainHash.update(data);
    this.plaintextBytes += data.length;
    this.pending = this.pending.length ? Buffer.concat([this.pending, data]) : data;
    // Keep one full chunk back until we know whether it is the last one.
    while (this.pending.length > ENC_CHUNK) {
      const piece = this.pending.subarray(0, ENC_CHUNK);
      this.pending = this.pending.subarray(ENC_CHUNK);
      await this.write(this.seal(piece, false));
    }
  }

  async finish(): Promise<EncryptionMeta & { sha256: string }> {
    if (!this.headerWritten) await this.push(Buffer.alloc(0));
    await this.write(this.seal(this.pending, true));
    await new Promise<void>((res, rej) => { this.out.once('error', rej); this.out.end(() => res()); });
    const keyId = keys.activeKeyId();
    const wrapped = keys.wrap(this.dek, keyId, this.docId);
    this.dek.fill(0);
    return { wrapped_dek: wrapped.toString('base64'), kek_id: keyId, enc_version: 1, sha256: this.plainHash.digest('hex') };
  }

  abort() { try { this.out.destroy(); } catch { /* ignore */ } this.dek.fill(0); }
}

/** One-shot helper for small buffers (legacy small-file upload path). */
export async function encryptBufferToFile(docId: string, outPath: string, data: Buffer) {
  const enc = new DocumentEncryptor(docId, outPath);
  await enc.push(data);
  return enc.finish();
}

/** Returns an async generator of verified plaintext chunks. Fails closed on any tampering. */
export async function* decryptFile(docId: string, filePath: string, wrappedDekB64: string, kekId: string): AsyncGenerator<Buffer> {
  const dek = keys.unwrap(Buffer.from(wrappedDekB64, 'base64'), kekId, docId);
  try {
    const fh = await fs.promises.open(filePath, 'r');
    try {
      const st = await fh.stat();
      const header = Buffer.alloc(HEADER_LEN);
      await fh.read(header, 0, HEADER_LEN, 0);
      if (!header.subarray(0, 4).equals(MAGIC)) throw new Error('Not an encrypted document');
      const chunkSize = header.readUInt32BE(4);
      const prefix = header.subarray(8, 12);
      const sealedSize = chunkSize + TAG_LEN;
      const body = st.size - HEADER_LEN;
      const total = Math.max(1, Math.ceil(body / sealedSize));
      let pos = HEADER_LEN;
      for (let i = 0; i < total; i++) {
        const len = Math.min(sealedSize, st.size - pos);
        if (len < TAG_LEN) throw new Error('Truncated document');
        const buf = Buffer.alloc(len);
        await fh.read(buf, 0, len, pos);
        pos += len;
        const last = i === total - 1;
        const d = crypto.createDecipheriv('aes-256-gcm', dek, nonce(prefix, i));
        d.setAAD(aad(docId, i, last));
        d.setAuthTag(buf.subarray(len - TAG_LEN));
        yield Buffer.concat([d.update(buf.subarray(0, len - TAG_LEN)), d.final()]);
      }
    } finally { await fh.close(); }
  } finally { dek.fill(0); }
}

export function rewrapDek(docId: string, wrappedDekB64: string, fromKekId: string): { wrapped_dek: string; kek_id: string } {
  const dek = keys.unwrap(Buffer.from(wrappedDekB64, 'base64'), fromKekId, docId);
  const id = keys.activeKeyId();
  const w = keys.wrap(dek, id, docId).toString('base64');
  dek.fill(0);
  return { wrapped_dek: w, kek_id: id };
}
