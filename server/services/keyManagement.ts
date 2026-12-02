import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../db.ts';

/**
 * Key management for document encryption (envelope encryption).
 *
 *   plaintext file --AES-256-GCM(DEK)--> ciphertext on disk
 *   DEK (random 32 bytes per document) --AES-256-GCM(KEK)--> wrapped DEK stored in the database
 *
 * The key-encryption key (KEK) never lives in the database or in the upload directory.
 * Where the KEK comes from is a pluggable provider:
 *
 *   env      SWASTHYA_KEKS="v2:<base64 32 bytes>,v1:<base64 32 bytes>"  (first entry is the active key,
 *            the rest stay available to unwrap older documents until they are re-wrapped).
 *            The value is a platform secret (Railway variable, Vault, systemd credential), not a repo file.
 *   file     Fallback for the synthetic demo only: a random key generated on first boot and stored at
 *            data/.kek (mode 0600). It sits next to the data, so it protects against a leaked
 *            upload directory but NOT against a leaked server disk. Production must use "env" or a KMS.
 *   kms      Reserved: a managed KMS (AWS KMS, GCP KMS, HashiCorp Vault Transit) implements the same
 *            two-method interface (wrap/unwrap). Not shipped here because it needs a paid/external account.
 */
export interface KeyProvider {
  readonly name: 'env' | 'file';
  readonly production_grade: boolean;
  activeKeyId(): string;
  keyIds(): string[];
  wrap(dek: Buffer, keyId: string, aad: string): Buffer;
  unwrap(wrapped: Buffer, keyId: string, aad: string): Buffer;
}

function parseKeyList(raw: string): Map<string, Buffer> {
  const keys = new Map<string, Buffer>();
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const idx = part.indexOf(':');
    if (idx < 1) throw new Error('SWASTHYA_KEKS entries must look like id:base64key');
    const id = part.slice(0, idx);
    const key = Buffer.from(part.slice(idx + 1), 'base64');
    if (key.length !== 32) throw new Error(`KEK "${id}" must decode to exactly 32 bytes`);
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(id)) throw new Error('KEK ids may only use letters, digits, - and _');
    keys.set(id, key);
  }
  return keys;
}

class LocalKeyProvider implements KeyProvider {
  readonly name: 'env' | 'file';
  readonly production_grade: boolean;
  private keys: Map<string, Buffer>;
  private active: string;

  constructor(name: 'env' | 'file', keys: Map<string, Buffer>, active: string) {
    this.name = name;
    this.production_grade = name === 'env';
    this.keys = keys;
    this.active = active;
  }
  activeKeyId() { return this.active; }
  keyIds() { return [...this.keys.keys()]; }
  wrap(dek: Buffer, keyId: string, aad: string): Buffer {
    const kek = this.keys.get(keyId);
    if (!kek) throw new Error('Unknown key id');
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', kek, iv);
    c.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([c.update(dek), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  }
  unwrap(wrapped: Buffer, keyId: string, aad: string): Buffer {
    const kek = this.keys.get(keyId);
    if (!kek) throw new Error('Unknown key id');
    const iv = wrapped.subarray(0, 12);
    const tag = wrapped.subarray(12, 28);
    const ct = wrapped.subarray(28);
    const d = crypto.createDecipheriv('aes-256-gcm', kek, iv);
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]);
  }
}

function load(): KeyProvider {
  const raw = (process.env.SWASTHYA_KEKS || '').trim();
  if (raw) {
    const keys = parseKeyList(raw);
    const active = [...keys.keys()][0];
    // Records written before SWASTHYA_KEKS existed were wrapped with the demo file key (data/.kek,
    // id demo1). Keep that key decrypt-only so those records stay readable; new writes always use
    // the active env key. Deleting data/.kek makes only the oldest records unreadable.
    try {
      const legacy = fs.readFileSync(path.join(DATA_DIR, '.kek'), 'utf8').trim();
      if (legacy && !keys.has('demo1')) {
        const buf = Buffer.from(legacy, 'base64');
        if (buf.length === 32) {
          keys.set('demo1', buf);
          console.warn('[security] Loaded the legacy demo key from data/.kek as decrypt-only (id demo1) so older records stay readable. New data uses SWASTHYA_KEKS.');
        }
      }
    } catch { /* no legacy key on disk */ }
    return new LocalKeyProvider('env', keys, active);
  }
  if (process.env.SWASTHYA_REQUIRE_KEKS === '1') {
    // Production switch: refuse to start rather than quietly use a demo key.
    throw new Error('SWASTHYA_REQUIRE_KEKS=1 but SWASTHYA_KEKS is not set. Set it from a secret store.');
  }
  const file = path.join(DATA_DIR, '.kek');
  let b64 = '';
  try { b64 = fs.readFileSync(file, 'utf8').trim(); } catch { /* first boot */ }
  if (!b64) {
    b64 = crypto.randomBytes(32).toString('base64');
    fs.writeFileSync(file, b64, { mode: 0o600 });
    console.warn('[security] SWASTHYA_KEKS is not set. Generated a demo key at data/.kek. Set SWASTHYA_KEKS from a secret store for any real deployment.');
  }
  return new LocalKeyProvider('file', new Map([['demo1', Buffer.from(b64, 'base64')]]), 'demo1');
}

export const keys: KeyProvider = load();
