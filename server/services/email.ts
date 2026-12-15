import crypto from 'node:crypto';
import { db } from '../db.ts';

const TTL_MS = { verify: 24 * 3600_000, reset: 60 * 60_000 } as const;
type Kind = keyof typeof TTL_MS;

function h(token: string) {
  return crypto.createHmac('sha256', process.env.TOKEN_HASH_PEPPER || 'swasthya-token-hash').update(token).digest('hex');
}

/** Which mail backend is configured. The onboarding pipeline reads the same environment. */
export function emailProvider(): 'gmail-api' | 'smtp' | 'brevo' | 'resend' | 'log' {
  if (process.env.GMAIL_OAUTH_REFRESH_TOKEN && process.env.GMAIL_OAUTH_CLIENT_ID && process.env.GMAIL_OAUTH_CLIENT_SECRET) return 'gmail-api';
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return 'smtp';
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return 'log';
}

/**
 * Creates a single-use token (stored hashed) and cancels older unused ones of the same kind.
 * The caller decides which email carries the link: verification and password-reset links both go
 * out through the branded pipeline in services/emailOnboarding.ts, so there is only one mail path.
 */
export function issueEmailToken(userId: string, kind: Kind): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  db.prepare("UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL").run(now.toISOString(), userId, kind);
  db.prepare('INSERT INTO email_tokens (id, user_id, kind, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(`etk-${crypto.randomUUID()}`, userId, kind, h(token), new Date(now.getTime() + TTL_MS[kind]).toISOString(), now.toISOString());
  return token;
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
