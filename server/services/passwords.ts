import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

/**
 * Password hashing. New hashes use scrypt (memory-hard, built into Node, OWASP-listed alternative
 * when Argon2id is unavailable; Node 22 has no native Argon2). Existing bcrypt hashes keep working
 * and are upgraded to scrypt transparently the next time that user signs in.
 *   format: scrypt$N$r$p$salt(b64)$hash(b64)
 */
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 32;
const MAXMEM = 128 * N * R * 2;

function scrypt(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((res, rej) => crypto.scrypt(password.normalize('NFKC'), salt, KEYLEN, { N: n, r, p, maxmem: MAXMEM }, (e, k) => (e ? rej(e) : res(k))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(password, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${h.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith('scrypt$')) {
    const [, n, r, p, salt, hash] = stored.split('$');
    const got = await scrypt(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p));
    const want = Buffer.from(hash, 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  }
  return bcrypt.compare(password, stored);
}

export function needsRehash(stored: string): boolean { return !stored.startsWith('scrypt$'); }

const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', 'qwerty123', 'iloveyou', 'admin123', 'welcome1', 'letmein123', 'swasthya', 'swasthya@2026', 'swasthya123']);
/** Minimal strength policy (length + common-password check). Returns an error message or null. */
export function passwordPolicyError(pw: string, ...personal: Array<string | null | undefined>): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (pw.length > 128) return 'Use at most 128 characters.';
  if (COMMON.has(pw.toLowerCase())) return 'That password is too common. Pick something less guessable.';
  const lower = pw.toLowerCase();
  for (const p of personal) if (p && p.length >= 4 && lower.includes(p.toLowerCase())) return 'The password should not contain your name, email or phone.';
  if (new Set(pw).size < 4) return 'The password is too repetitive.';
  return null;
}
