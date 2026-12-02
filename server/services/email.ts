import crypto from 'node:crypto';
import { db } from '../db.ts';

const TTL_MS = { verify: 24 * 3600_000, reset: 60 * 60_000 } as const;
type Kind = keyof typeof TTL_MS;

function h(token: string) {
  return crypto.createHmac('sha256', process.env.TOKEN_HASH_PEPPER || 'swasthya-token-hash').update(token).digest('hex');
}
function appUrl() { return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''); }

/** Which free email service is configured: Brevo (300 mails/day free, a single verified sender is enough) or Resend. */
export function emailProvider(): 'brevo' | 'resend' | 'none' {
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return 'none';
}

function parseFrom(from: string): { name: string; email: string } {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || 'SWASTHYA', email: m[2].trim() } : { name: 'SWASTHYA', email: from.trim() };
}

async function deliver(to: string, subject: string, text: string, link: string) {
  const provider = emailProvider();
  const from = process.env.EMAIL_FROM || 'SWASTHYA <onboarding@resend.dev>';
  if (provider === 'none') {
    // No email service configured: the link goes to the server log only (development and demo).
    console.log(`[email:dev] To ${to} | ${subject}\n[email:dev] Link: ${link}`);
    return;
  }
  if (provider === 'brevo') {
    const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: parseFrom(from), to: [{ email: to }], subject, textContent: text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn(`[email] Brevo responded ${res.status}: ${body.slice(0, 300)}`);
      throw new Error(`Brevo responded ${res.status}`);
    }
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.warn(`[email] Resend responded ${res.status}: ${body.slice(0, 300)}`);
    throw new Error(`Resend responded ${res.status}`);
  }
}

/** Creates a single-use token (stored hashed) and emails the link. Older unused tokens of the same kind are cancelled. */
export async function sendEmailToken(userId: string, email: string, kind: Kind) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  db.prepare("UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL").run(now.toISOString(), userId, kind);
  db.prepare('INSERT INTO email_tokens (id, user_id, kind, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(`etk-${crypto.randomUUID()}`, userId, kind, h(token), new Date(now.getTime() + TTL_MS[kind]).toISOString(), now.toISOString());
  const link = `${appUrl()}/${kind === 'verify' ? 'verify-email' : 'reset-password'}?token=${token}`;
  if (kind === 'verify') {
    await deliver(email, 'Verify your SWASTHYA email', `Confirm your email address for SWASTHYA:\n\n${link}\n\nThe link works once and expires in 24 hours. If you did not create an account, ignore this message.`, link);
  } else {
    await deliver(email, 'Reset your SWASTHYA password', `Use this link to set a new password:\n\n${link}\n\nThe link works once and expires in 1 hour. If you did not ask for this, ignore this message and your password stays the same.`, link);
  }
}

export function peekEmailToken(token: string, kind: Kind): string | null {
  if (!token || token.length > 200) return null;
  const r = db.prepare('SELECT user_id, expires_at, used_at FROM email_tokens WHERE token_hash = ? AND kind = ?').get(h(token), kind) as { user_id: string; expires_at: string; used_at: string | null } | undefined;
  if (!r || r.used_at || new Date(r.expires_at) < new Date()) return null;
  return r.user_id;
}

/** Marks the token used and returns its user, or null if unknown, used or expired. */
export function consumeEmailToken(token: string, kind: Kind): string | null {
  const userId = peekEmailToken(token, kind);
  if (!userId) return null;
  const r = db.prepare('UPDATE email_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL').run(new Date().toISOString(), h(token), kind);
  return Number(r.changes) === 1 ? userId : null;
}
