// Outgoing mail. One interface, four backends, chosen by configuration:
//
//   gmail-api  Gmail API over HTTPS with an OAuth refresh token. Sends as the real
//              swasthya.originstack@gmail.com and works on hosts that block SMTP ports.
//   smtp       SMTP with a Google app password (smtp.gmail.com). Works locally and on any host
//              that allows outbound 465/587; the free Render service blocks those ports.
//   brevo      Brevo transactional API (HTTPS). Free tier, needs one verified sender address.
//   resend     Resend API (HTTPS). Free tier without a domain can only mail the account owner.
//   log        No provider configured: the message is written to data/mail-out for development.
//
// Nothing here reads credentials from anywhere but the environment. A failed send throws, so the
// caller (the email job) can retry; it never throws during module import.
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { DATA_DIR } from '../db.ts';

export type MailAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
  /** When set, the attachment is referenced from the HTML with cid:<value> and shown inline. */
  cid?: string;
};

export type Mail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
  replyTo?: string;
};

export type MailProvider = 'gmail-api' | 'smtp' | 'brevo' | 'resend' | 'log';

export type MailResult = { provider: MailProvider; messageId: string | null };

export function defaultSender(): string {
  const address = (process.env.GMAIL_SENDER || process.env.SMTP_USER || process.env.EMAIL_FROM_ADDRESS || '').trim();
  const fallback = process.env.EMAIL_FROM || 'Swasthya | Powered by OriginStack.ai <swasthya.originstack@gmail.com>';
  if (!address) return fallback;
  return `Swasthya | Powered by OriginStack.ai <${address}>`;
}

export function mailProvider(): MailProvider {
  if (process.env.GMAIL_OAUTH_REFRESH_TOKEN && process.env.GMAIL_OAUTH_CLIENT_ID && process.env.GMAIL_OAUTH_CLIENT_SECRET) return 'gmail-api';
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return 'smtp';
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return 'log';
}

/** Why the configured provider cannot be used, when something is missing. Shown in the admin System tab. */
export function mailProviderNote(): string {
  const provider = mailProvider();
  if (provider === 'gmail-api') return 'Gmail API (OAuth), sending as ' + (process.env.GMAIL_SENDER || 'the configured Gmail account');
  if (provider === 'smtp') return `SMTP via ${process.env.SMTP_HOST} (app password)`;
  if (provider === 'brevo') return 'Brevo API (verified sender required)';
  if (provider === 'resend') return 'Resend API (needs a verified domain to mail other people)';
  return 'No mail provider configured: messages are written to data/mail-out';
}

function parseFrom(value: string): { name: string; email: string } {
  const m = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || 'Swasthya', email: m[2].trim() } : { name: 'Swasthya', email: value.trim() };
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function gmailAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_OAUTH_CLIENT_ID!,
      client_secret: process.env.GMAIL_OAUTH_CLIENT_SECRET!,
      refresh_token: process.env.GMAIL_OAUTH_REFRESH_TOKEN!,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) throw new Error(`Gmail token refresh failed (${res.status}${body.error ? `: ${body.error}` : ''})`);
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3000) * 1000 };
  return body.access_token;
}

/** Builds the raw RFC 5322 message (headers, HTML + text, attachments) for the Gmail API. */
async function buildRawMessage(mail: Mail): Promise<string> {
  const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  const info = await builder.sendMail({
    from: defaultSender(),
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    replyTo: mail.replyTo,
    attachments: (mail.attachments ?? []).map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType, cid: a.cid })),
  });
  const raw = info.message as Buffer;
  return raw.toString('base64url');
}

function writeToDisk(mail: Mail): string {
  const dir = path.join(DATA_DIR, 'mail-out');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const file = path.join(dir, `${id}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        attachments: (mail.attachments ?? []).map((a) => ({ filename: a.filename, contentType: a.contentType, cid: a.cid ?? null, bytes: a.content.length })),
      },
      null,
      2
    ),
    { mode: 0o600 }
  );
  for (const a of mail.attachments ?? []) {
    fs.writeFileSync(path.join(dir, `${id}-${a.filename.replace(/[^A-Za-z0-9._-]/g, '_')}`), a.content, { mode: 0o600 });
  }
  return file;
}

export async function sendMail(mail: Mail): Promise<MailResult> {
  const provider = mailProvider();
  if (!mail.to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.to)) throw new Error('recipient address is not usable');

  if (provider === 'log') {
    writeToDisk(mail);
    return { provider, messageId: null };
  }

  if (provider === 'gmail-api') {
    const token = await gmailAccessToken();
    const raw = await buildRawMessage(mail);
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(`Gmail API responded ${res.status}${body.error?.message ? `: ${body.error.message.slice(0, 160)}` : ''}`);
    return { provider, messageId: body.id ?? null };
  }

  if (provider === 'smtp') {
    const port = Number(process.env.SMTP_PORT || 465);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: String(process.env.SMTP_SECURE ?? (port === 465 ? 'true' : 'false')) === 'true',
      auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASS! },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    const info = await transport.sendMail({
      from: defaultSender(),
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      replyTo: mail.replyTo,
      attachments: (mail.attachments ?? []).map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType, cid: a.cid })),
    });
    return { provider, messageId: info.messageId ?? null };
  }

  if (provider === 'brevo') {
    const sender = parseFrom(defaultSender());
    const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY!, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender,
        to: [{ email: mail.to }],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
        replyTo: mail.replyTo ? { email: mail.replyTo } : undefined,
        attachment: (mail.attachments ?? []).map((a) => ({ name: a.filename, content: a.content.toString('base64'), ...(a.cid ? { contentId: a.cid } : {}) })),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
    if (!res.ok) throw new Error(`Brevo responded ${res.status}${body.message ? `: ${String(body.message).slice(0, 160)}` : ''}`);
    return { provider, messageId: body.messageId ?? null };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: defaultSender(),
      to: [mail.to],
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      reply_to: mail.replyTo,
      attachments: (mail.attachments ?? []).map((a) => ({ filename: a.filename, content: a.content.toString('base64'), ...(a.cid ? { content_id: a.cid } : {}) })),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) throw new Error(`Resend responded ${res.status}${body.message ? `: ${String(body.message).slice(0, 160)}` : ''}`);
  return { provider, messageId: body.id ?? null };
}
