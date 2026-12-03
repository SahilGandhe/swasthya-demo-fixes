// Government ID capture for profile creation (Aadhaar or PAN), done the privacy-safe way:
// the full number is NEVER stored. We keep only the last 4 characters (shown to users) and an
// HMAC of the normalized number (to stop duplicate profiles). Legal notes: private apps cannot
// do Aadhaar online e-KYC; the lawful route is UIDAI offline verification (OVSE registration,
// consent-based). This app records the ID the patient presents plus their consent - it does not
// claim government verification or approval.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../db.ts';

export type GovtIdType = 'aadhaar' | 'pan';

export function normalizeGovtId(type: GovtIdType, raw: string): string | null {
  const v = raw.replace(/[\s-]/g, '').toUpperCase();
  if (type === 'aadhaar') return /^\d{12}$/.test(v) ? v : null;
  if (type === 'pan') return /^[A-Z]{5}\d{4}[A-Z]$/.test(v) ? v : null;
  return null;
}

// HMAC key: env or a per-deployment random key stored next to the data (same pattern as the JWT secret).
function hmacKey(): string {
  const fromEnv = (process.env.GOVT_ID_HMAC_KEY || '').trim();
  if (fromEnv.length >= 32) return fromEnv;
  const keyPath = path.join(DATA_DIR, '.govtid-key');
  try {
    const existing = fs.readFileSync(keyPath, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch { /* first boot */ }
  const generated = crypto.randomBytes(32).toString('base64');
  fs.writeFileSync(keyPath, generated, { mode: 0o600 });
  return generated;
}

export function govtIdHash(normalized: string): string {
  return crypto.createHmac('sha256', hmacKey()).update(normalized).digest('hex');
}

export function last4(normalized: string): string {
  return normalized.slice(-4);
}
