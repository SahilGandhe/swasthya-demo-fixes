import crypto from 'node:crypto';
import { keys } from './keyManagement.ts';

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for authenticator apps. Secrets are stored wrapped by the KEK. */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newSecret(): Buffer { return crypto.randomBytes(20); }
export function toBase32(buf: Buffer): string {
  let bits = '', out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}
export function wrapSecret(secret: Buffer, userId: string): string {
  const id = keys.activeKeyId();
  return `${id}:${keys.wrap(secret, id, `totp:${userId}`).toString('base64')}`;
}
export function unwrapSecret(stored: string, userId: string): Buffer {
  const i = stored.indexOf(':');
  return keys.unwrap(Buffer.from(stored.slice(i + 1), 'base64'), stored.slice(0, i), `totp:${userId}`);
}
function code(secret: Buffer, step: number): string {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', secret).update(msg).digest();
  const o = h[19] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
/** Returns the matching time step (for replay protection) or null. Accepts +-1 step of clock drift. */
export function verifyTotp(secret: Buffer, input: string, afterStep = 0): number | null {
  if (!/^\d{6}$/.test(input)) return null;
  const now = Math.floor(Date.now() / 30_000);
  for (const d of [0, -1, 1]) {
    const step = now + d;
    if (step > afterStep && crypto.timingSafeEqual(Buffer.from(code(secret, step)), Buffer.from(input))) return step;
  }
  return null;
}
export function otpauthUri(secret: Buffer, account: string): string {
  return `otpauth://totp/SWASTHYA:${encodeURIComponent(account)}?secret=${toBase32(secret)}&issuer=SWASTHYA&algorithm=SHA1&digits=6&period=30`;
}
export { code as _codeForTest };
