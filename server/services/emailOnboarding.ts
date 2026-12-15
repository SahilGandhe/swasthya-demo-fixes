// Registration onboarding mail: the pipeline that turns "registration succeeded" into a branded
// email with a PDF and a QR, a delivery log row, and a retryable background job.
//
// Flow (one row in email_log per message, one job per row):
//   registration handler -> queueEmail() -> jobs('email.send') -> sendEmailLog() -> provider
//
// Rules this file exists to keep:
//   * registration never fails because mail failed (the send is always asynchronous);
//   * a given account type + account gets exactly one onboarding email (dedupe_key);
//   * every attempt, success and failure is recorded, and the administrator can retry or resend;
//   * a disabled template is logged as skipped, not silently dropped.
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { enqueue, registerJob } from './jobs.ts';
import { sendMail, mailProvider, type MailAttachment } from './mailer.ts';
import { layout, plainText, TEMPLATE_SUBJECTS, TEMPLATE_LABELS, appUrl, supportAddress, istTime, type TemplateKey } from './emailTemplates.ts';
import { renderRegistrationPdf, patientPdfSpec, hospitalPdfSpec, providerPdfSpec } from './registrationPdf.ts';
import { auditEvent } from './auditChain.ts';

export type AccountType = 'patient' | 'hospital' | 'provider' | 'insurer';

export type EmailPayload = {
  accountType: AccountType;
  userId: string;
  email: string;
  name: string;
  patientId?: string;
  healthId?: string;
  phone?: string | null;
  verifyToken?: string;
  hospitalId?: string;
  hospitalName?: string;
  hospitalCode?: string;
  city?: string;
  orgType?: string;
  staffName?: string;
  verificationStatus?: string;
  providerName?: string;
  providerCode?: string | null;
  registeredAt: string;
};

export type LoginAlertPayload = {
  userId: string;
  email: string;
  name: string;
  at: string;
  device: string;
  browser: string;
};

const ONBOARDING_TEMPLATE: Record<AccountType, TemplateKey> = {
  patient: 'patient_welcome',
  hospital: 'hospital_registration',
  provider: 'provider_registration',
  insurer: 'org_registration',
};

function templateEnabled(key: TemplateKey): boolean {
  const row = db.prepare('SELECT enabled FROM email_template_settings WHERE template = ?').get(key) as { enabled: number } | undefined;
  return row ? row.enabled === 1 : true;
}

function prefsFor(userId: string): { onboarding_email: number; login_alerts: number; security_alerts: number; product_updates: number } {
  const row = db.prepare('SELECT onboarding_email, login_alerts, security_alerts, product_updates FROM notification_prefs WHERE user_id = ?').get(userId) as
    | { onboarding_email: number; login_alerts: number; security_alerts: number; product_updates: number }
    | undefined;
  return row ?? { onboarding_email: 1, login_alerts: 1, security_alerts: 1, product_updates: 0 };
}

type QueuedEmail = {
  template: TemplateKey;
  accountType: AccountType | 'system';
  category: 'onboarding' | 'security';
  userId: string | null;
  to: string;
  subject: string;
  dedupeKey: string | null;
  payload: EmailPayload | LoginAlertPayload;
};

/** Inserts the log row (skipping a duplicate) and queues the send job. Returns the log id. */
function queueEmail(input: QueuedEmail): string | null {
  const now = new Date().toISOString();
  if (input.dedupeKey) {
    const existing = db.prepare('SELECT id FROM email_log WHERE dedupe_key = ?').get(input.dedupeKey) as { id: string } | undefined;
    if (existing) return null;
  }
  const id = `eml-${crypto.randomUUID()}`;
  const enabled = templateEnabled(input.template);
  db.prepare(`
    INSERT INTO email_log (id, user_id, to_email, account_type, template, category, subject, dedupe_key, status, attempts,
      payload_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id,
    input.userId,
    input.to,
    input.accountType,
    input.template,
    input.category,
    input.subject,
    input.dedupeKey,
    enabled ? 'queued' : 'skipped',
    JSON.stringify(input.payload),
    now,
    now
  );
  if (enabled) enqueue('email.send', { email_log_id: id });
  return id;
}

export function queueRegistrationEmail(input: Omit<EmailPayload, 'registeredAt'> & { registeredAt?: string }): string | null {
  const payload: EmailPayload = { ...input, registeredAt: input.registeredAt ?? new Date().toISOString() };
  if (!payload.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.email)) return null;
  if (prefsFor(payload.userId).onboarding_email !== 1) {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO email_log (id, user_id, to_email, account_type, template, category, subject, dedupe_key, status, attempts, payload_json, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?)`).run(
      `eml-${crypto.randomUUID()}`,
      payload.userId,
      payload.email,
      payload.accountType,
      ONBOARDING_TEMPLATE[payload.accountType],
      'onboarding',
      TEMPLATE_SUBJECTS[ONBOARDING_TEMPLATE[payload.accountType]],
      `registration:${payload.accountType}:${payload.patientId ?? payload.userId}`,
      'skipped',
      JSON.stringify(payload),
      now,
      now
    );
    return null;
  }
  return queueEmail({
    template: ONBOARDING_TEMPLATE[payload.accountType],
    accountType: payload.accountType,
    category: 'onboarding',
    userId: payload.userId,
    to: payload.email,
    subject: TEMPLATE_SUBJECTS[ONBOARDING_TEMPLATE[payload.accountType]],
    dedupeKey: `registration:${payload.accountType}:${payload.patientId ?? payload.userId}`,
    payload,
  });
}

export function queueVerificationEmail(input: { userId: string; email: string; name: string; token: string }): string | null {
  if (!input.email) return null;
  return queueEmail({
    template: 'verify_email',
    accountType: 'system',
    category: 'security',
    userId: input.userId,
    to: input.email,
    subject: TEMPLATE_SUBJECTS.verify_email,
    dedupeKey: null,
    payload: { accountType: 'patient', userId: input.userId, email: input.email, name: input.name, verifyToken: input.token, registeredAt: new Date().toISOString() },
  });
}

export function queuePasswordResetEmail(input: { userId: string; email: string; name: string; token: string }): string | null {
  if (!input.email) return null;
  return queueEmail({
    template: 'password_reset',
    accountType: 'system',
    category: 'security',
    userId: input.userId,
    to: input.email,
    subject: TEMPLATE_SUBJECTS.password_reset,
    dedupeKey: null,
    payload: { accountType: 'patient', userId: input.userId, email: input.email, name: input.name, verifyToken: input.token, registeredAt: new Date().toISOString() },
  });
}

/** One alert per new device, ever: the dedupe key is the device fingerprint. */
export function queueLoginAlert(input: LoginAlertPayload, deviceKey: string): string | null {
  if (prefsFor(input.userId).login_alerts !== 1) return null;
  return queueEmail({
    template: 'login_alert',
    accountType: 'system',
    category: 'security',
    userId: input.userId,
    to: input.email,
    subject: TEMPLATE_SUBJECTS.login_alert,
    dedupeKey: `login:${input.userId}:${deviceKey}`,
    payload: input,
  });
}

function qrAttachment(png: Buffer): MailAttachment {
  return { filename: 'swasthya-qr.png', content: png, contentType: 'image/png', cid: 'swasthya-qr' };
}

async function buildPatientWelcome(p: EmailPayload) {
  const qrPng = p.healthId ? await import('qrcode').then((m) => m.default.toBuffer(p.healthId!, { width: 360, margin: 1, color: { dark: '#123047', light: '#FFFFFF' } })) : null;
  const pdf = await renderRegistrationPdf(patientPdfSpec({
    fullName: p.name,
    healthId: p.healthId ?? '',
    email: p.email,
    phone: p.phone ?? null,
    registeredAt: p.registeredAt,
    reference: p.healthId ?? p.userId,
  }));
  const verifyUrl = p.verifyToken ? `${appUrl()}/verify-email?token=${encodeURIComponent(p.verifyToken)}` : null;
  const html = layout({
    preheader: `Your SWASTHYA Health ID ${p.healthId ?? ''} is ready. Your registration PDF is attached.`,
    title: `Welcome to SWASTHYA, ${p.name.split(' ')[0]}`,
    intro: [
      'Your patient account is registered and your Digital Health ID has been issued. This is the number hospitals use to find your SWASTHYA profile.',
      'Your registration confirmation is attached as a PDF, with your QR code on it.',
    ],
    rows: [
      { label: 'Health ID', value: p.healthId ?? '', mono: true, strong: true },
      { label: 'Registered email', value: p.email },
      { label: 'Registration date', value: istTime(p.registeredAt) },
    ],
    qrCid: qrPng ? 'swasthya-qr' : undefined,
    qrCaption: 'Show this QR at a hospital desk, or give them your Health ID.',
    cta: verifyUrl
      ? { label: 'Confirm your email address', url: verifyUrl }
      : { label: 'Open your dashboard', url: `${appUrl()}/login` },
    sections: [
      {
        heading: 'What you can do now',
        body: [
          'Upload your reports and prescriptions to your own vault, so they travel with you between hospitals.',
          'Share specific records with a doctor or hospital through a QR link that expires, and stop it whenever you want.',
          'Approve, narrow or refuse every request a hospital makes to see your records. Nothing is shared without your permission.',
        ],
      },
      verifyUrl
        ? { heading: 'Activate your account', body: ['Confirm your email address with the button above (the link works once and expires in 24 hours), then sign in at ' + appUrl() + '/login.'] }
        : { heading: 'Sign in', body: ['Open ' + appUrl() + '/login and sign in with this email address and the password you chose.'] },
    ],
    note: 'Keep your Health ID and this PDF safe. SWASTHYA will never ask for your password by email, and this message will never ask you to send medical records by email.',
  });
  const text = plainText([
    `Welcome to SWASTHYA, ${p.name}.`,
    '',
    `Health ID: ${p.healthId ?? ''}`,
    `Registered email: ${p.email}`,
    `Registration date: ${istTime(p.registeredAt)}`,
    '',
    verifyUrl ? `Confirm your email address: ${verifyUrl}` : `Sign in: ${appUrl()}/login`,
    '',
    'Your registration confirmation PDF is attached.',
  ]);
  return { html, text, attachments: [...(qrPng ? [qrAttachment(qrPng)] : []), { filename: `swasthya-patient-registration-${p.healthId ?? 'account'}.pdf`, content: pdf, contentType: 'application/pdf' }] };
}

async function buildHospitalEmail(p: EmailPayload) {
  const status = p.verificationStatus ?? 'pending';
  const pdf = await renderRegistrationPdf(hospitalPdfSpec({
    hospitalName: p.hospitalName ?? p.name,
    hospitalCode: p.hospitalCode ?? '',
    city: p.city ?? '',
    orgType: p.orgType ?? 'hospital',
    staffName: p.staffName ?? p.name,
    email: p.email,
    registeredAt: p.registeredAt,
    verificationStatus: status,
    reference: p.hospitalCode ?? p.userId,
  }));
  const statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending Verification';
  const html = layout({
    preheader: `${p.hospitalName ?? p.name} is registered on SWASTHYA. Hospital ID ${p.hospitalCode ?? ''}. Verification status: ${statusLabel}.`,
    title: 'Hospital registration received',
    intro: [
      `Thank you for registering ${p.hospitalName ?? p.name} on SWASTHYA. Your submitted details are recorded and your registration confirmation is attached as a PDF.`,
      status === 'approved'
        ? 'Your organisation has been reviewed and approved by a SWASTHYA administrator.'
        : 'A SWASTHYA administrator reviews every hospital registration before it is shown as approved. Until that review is complete, please do not represent this account as a verified hospital.',
    ],
    badge: { text: statusLabel, tone: status === 'approved' ? 'ok' : status === 'rejected' ? 'bad' : 'pending' },
    rows: [
      { label: 'Hospital name', value: p.hospitalName ?? p.name, strong: true },
      { label: 'Hospital ID', value: p.hospitalCode ?? '', mono: true, strong: true },
      { label: 'City', value: p.city ?? '' },
      { label: 'Contact person', value: p.staffName ?? p.name },
      { label: 'Registered email', value: p.email },
      { label: 'Registration date', value: istTime(p.registeredAt) },
      { label: 'Verification status', value: statusLabel, strong: true },
    ],
    cta: { label: 'Open the hospital dashboard', url: `${appUrl()}/login` },
    sections: [
      {
        heading: 'What happens next',
        body: [
          'A SWASTHYA administrator checks the organisation details you submitted. You will be able to see the status on your dashboard.',
          'Once approved, your desk staff can find a patient by Health ID, upload reports you are given, and request access to a profile. A request only becomes access when the patient approves it from their own phone or login.',
        ],
      },
      {
        heading: 'Keep this document',
        body: [`The attached PDF records your Hospital ID ${p.hospitalCode ?? ''} and the details exactly as submitted. Quote that ID in any support conversation.`],
      },
    ],
    note: 'If any detail above is wrong, reply to this email or write to ' + supportAddress() + ' from your registered address and we will correct it.',
  });
  const text = plainText([
    `Hospital registration received: ${p.hospitalName ?? p.name}`,
    '',
    `Hospital ID: ${p.hospitalCode ?? ''}`,
    `City: ${p.city ?? ''}`,
    `Contact person: ${p.staffName ?? p.name}`,
    `Registered email: ${p.email}`,
    `Registration date: ${istTime(p.registeredAt)}`,
    `Verification status: ${statusLabel}`,
    '',
    `Dashboard: ${appUrl()}/login`,
    '',
    'Your registration confirmation PDF is attached.',
  ]);
  return { html, text, attachments: [{ filename: `swasthya-hospital-registration-${p.hospitalCode ?? 'account'}.pdf`, content: pdf, contentType: 'application/pdf' }] };
}

async function buildProviderEmail(p: EmailPayload) {
  const status = p.verificationStatus ?? 'pending';
  const pdf = await renderRegistrationPdf(providerPdfSpec({
    providerName: p.providerName ?? p.name,
    providerCode: p.providerCode ?? null,
    email: p.email,
    registeredAt: p.registeredAt,
    verificationStatus: status,
    reference: p.providerCode ?? p.userId,
  }));
  const statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending Verification';
  const html = layout({
    preheader: `Your healthcare provider registration on SWASTHYA is recorded. Status: ${statusLabel}.`,
    title: 'Provider registration received',
    intro: [
      `Thank you for registering as a healthcare provider on SWASTHYA${p.providerCode ? `. Your Provider ID is ${p.providerCode}` : ''}.`,
      'Your registration confirmation is attached as a PDF.',
    ],
    badge: { text: statusLabel, tone: status === 'approved' ? 'ok' : status === 'rejected' ? 'bad' : 'pending' },
    rows: [
      { label: 'Provider name', value: p.providerName ?? p.name, strong: true },
      { label: 'Provider ID', value: p.providerCode ?? 'Issued on verification', mono: true },
      { label: 'Registered email', value: p.email },
      { label: 'Registration date', value: istTime(p.registeredAt) },
      { label: 'Verification status', value: statusLabel, strong: true },
    ],
    cta: { label: 'Open your dashboard', url: `${appUrl()}/login` },
    sections: [
      {
        heading: 'How records work',
        body: [
          'A patient decides what you can see. You can ask for access, and the request states the purpose, the record types and how long it lasts.',
          'Access is never automatic and the patient can narrow it or take it back at any time.',
        ],
      },
    ],
    note: 'Patient records are personal health data. Use only the access a patient has granted you, for the purpose they granted it.',
  });
  const text = plainText([
    `Provider registration received: ${p.providerName ?? p.name}`,
    '',
    `Provider ID: ${p.providerCode ?? 'Issued on verification'}`,
    `Registered email: ${p.email}`,
    `Verification status: ${statusLabel}`,
    '',
    `Dashboard: ${appUrl()}/login`,
    '',
    'Your registration confirmation PDF is attached.',
  ]);
  return { html, text, attachments: [{ filename: `swasthya-provider-registration-${p.providerCode ?? 'account'}.pdf`, content: pdf, contentType: 'application/pdf' }] };
}

function buildOrgEmail(p: EmailPayload) {
  const status = p.verificationStatus ?? 'pending';
  const statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending Verification';
  const html = layout({
    preheader: `${p.hospitalName ?? p.name} is registered on SWASTHYA. Organization ID ${p.hospitalCode ?? ''}.`,
    title: 'Organization registration received',
    intro: [
      `Thank you for registering ${p.hospitalName ?? p.name} on SWASTHYA.`,
      'An insurance organisation can request access to a patient\'s records, patient by patient. The patient decides, and access ends on the date they choose.',
    ],
    badge: { text: statusLabel, tone: status === 'approved' ? 'ok' : status === 'rejected' ? 'bad' : 'pending' },
    rows: [
      { label: 'Organization name', value: p.hospitalName ?? p.name, strong: true },
      { label: 'Organization ID', value: p.hospitalCode ?? '', mono: true },
      { label: 'City', value: p.city ?? '' },
      { label: 'Contact person', value: p.staffName ?? p.name },
      { label: 'Registered email', value: p.email },
      { label: 'Registration date', value: istTime(p.registeredAt) },
      { label: 'Verification status', value: statusLabel, strong: true },
    ],
    cta: { label: 'Open your dashboard', url: `${appUrl()}/login` },
    note: 'Records are shared only with the patient\'s explicit approval. Requests state the purpose, the record types and the duration.',
  });
  const text = plainText([
    `Organization registration received: ${p.hospitalName ?? p.name}`,
    '',
    `Organization ID: ${p.hospitalCode ?? ''}`,
    `Registered email: ${p.email}`,
    `Verification status: ${statusLabel}`,
    '',
    `Dashboard: ${appUrl()}/login`,
  ]);
  return { html, text, attachments: [] as MailAttachment[] };
}

function buildVerifyEmail(p: EmailPayload) {
  const url = `${appUrl()}/verify-email?token=${encodeURIComponent(p.verifyToken ?? '')}`;
  const html = layout({
    preheader: 'Confirm your email address for SWASTHYA.',
    title: 'Confirm your email address',
    intro: [`Hello ${p.name}, confirm this address to finish setting up your SWASTHYA account.`],
    cta: { label: 'Confirm email address', url },
    note: 'The link works once and expires in 24 hours. If you did not create a SWASTHYA account, ignore this message and nothing changes.',
  });
  const text = plainText([`Hello ${p.name},`, '', 'Confirm your email address for SWASTHYA:', '', url, '', 'The link works once and expires in 24 hours.']);
  return { html, text, attachments: [] as MailAttachment[] };
}

function buildPasswordReset(p: EmailPayload) {
  const url = `${appUrl()}/reset-password?token=${encodeURIComponent(p.verifyToken ?? '')}`;
  const html = layout({
    preheader: 'Set a new password for your SWASTHYA account.',
    title: 'Reset your password',
    intro: [`Hello ${p.name}, use the button below to choose a new password.`],
    cta: { label: 'Choose a new password', url },
    note: 'The link works once and expires in 1 hour. If you did not ask for this, ignore this message and your password stays the same.',
  });
  const text = plainText([`Hello ${p.name},`, '', 'Set a new password for SWASTHYA:', '', url, '', 'The link works once and expires in 1 hour.']);
  return { html, text, attachments: [] as MailAttachment[] };
}

function buildLoginAlert(p: LoginAlertPayload) {
  const html = layout({
    preheader: `New sign-in to your SWASTHYA account on ${p.device}.`,
    title: 'New sign-in to your account',
    intro: [`Hello ${p.name}, your SWASTHYA account was signed in from a device we have not seen before.`],
    rows: [
      { label: 'Date and time', value: istTime(p.at) },
      { label: 'Device', value: p.device },
      { label: 'Browser or app', value: p.browser },
    ],
    cta: { label: 'Review your account security', url: `${appUrl()}/account` },
    sections: [
      {
        heading: 'If this was you',
        body: ['Nothing to do. We send this once per new device, so you will not get it again for this one.'],
      },
      {
        heading: 'If this was not you',
        body: ['Change your password from Account security, which also signs every other device out. Then contact official Swasthya support.'],
      },
    ],
    note: 'We never include medical details in a sign-in alert, and we never ask for your password by email.',
  });
  const text = plainText([
    `New sign-in to your SWASTHYA account, ${p.name}.`,
    '',
    `Date and time: ${istTime(p.at)}`,
    `Device: ${p.device}`,
    `Browser or app: ${p.browser}`,
    '',
    `If this was not you, change your password: ${appUrl()}/account`,
  ]);
  return { html, text, attachments: [] as MailAttachment[] };
}

export type RenderedEmail = { subject: string; html: string; text: string; attachments: MailAttachment[] };

export async function renderTemplate(template: TemplateKey, payload: EmailPayload | LoginAlertPayload): Promise<RenderedEmail> {
  const subject = TEMPLATE_SUBJECTS[template];
  switch (template) {
    case 'patient_welcome': return { subject, ...(await buildPatientWelcome(payload as EmailPayload)) };
    case 'hospital_registration': return { subject, ...(await buildHospitalEmail(payload as EmailPayload)) };
    case 'provider_registration': return { subject, ...(await buildProviderEmail(payload as EmailPayload)) };
    case 'org_registration': return { subject, ...buildOrgEmail(payload as EmailPayload) };
    case 'verify_email': return { subject, ...buildVerifyEmail(payload as EmailPayload) };
    case 'password_reset': return { subject, ...buildPasswordReset(payload as EmailPayload) };
    case 'login_alert': return { subject, ...buildLoginAlert(payload as LoginAlertPayload) };
    default: throw new Error(`unknown email template ${template}`);
  }
}

/** Sends one logged email. Throws on failure so the job queue retries it. */
export async function sendEmailLog(emailLogId: string): Promise<void> {
  const row = db.prepare('SELECT * FROM email_log WHERE id = ?').get(emailLogId) as
    | { id: string; to_email: string; template: TemplateKey; status: string; attempts: number; payload_json: string; user_id: string | null }
    | undefined;
  if (!row) return;
  if (row.status === 'sent') return; // idempotent: a retried job must not send twice
  if (row.status === 'skipped') return;
  const now = new Date().toISOString();
  db.prepare("UPDATE email_log SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ?").run(now, row.id);
  try {
    const payload = JSON.parse(row.payload_json) as EmailPayload | LoginAlertPayload;
    const rendered = await renderTemplate(row.template, payload);
    const result = await sendMail({
      to: row.to_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachments: rendered.attachments,
    });
    db.prepare("UPDATE email_log SET status = 'sent', provider = ?, provider_message_id = ?, sent_at = ?, updated_at = ?, last_error = NULL WHERE id = ?")
      .run(result.provider, result.messageId, new Date().toISOString(), new Date().toISOString(), row.id);
    auditEvent({ actor: row.user_id, action: 'EMAIL_SENT', subject: row.id, detail: `${row.template} via ${result.provider}` });
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : 'send failed';
    db.prepare("UPDATE email_log SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?").run(message, new Date().toISOString(), row.id);
    auditEvent({ actor: row.user_id, action: 'EMAIL_FAILED', subject: row.id, detail: `${row.template}: ${message.slice(0, 120)}` });
    throw err;
  }
}

/** Re-queues a failed or skipped email. A resend creates a fresh log row so the history stays honest. */
export function retryEmailLog(emailLogId: string): { queued: boolean; id: string | null } {
  const row = db.prepare('SELECT id, status FROM email_log WHERE id = ?').get(emailLogId) as { id: string; status: string } | undefined;
  if (!row) return { queued: false, id: null };
  if (row.status === 'queued' || row.status === 'sending') return { queued: false, id: row.id };
  db.prepare("UPDATE email_log SET status = 'queued', last_error = NULL, updated_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  enqueue('email.send', { email_log_id: row.id });
  return { queued: true, id: row.id };
}

export function registerEmailJobs(): void {
  registerJob('email.send', async (payload) => {
    const id = String(payload.email_log_id || '');
    if (id) await sendEmailLog(id);
  });
}

export function emailLogStats() {
  const by = (sql: string) => db.prepare(sql).all() as Array<{ k: string; n: number }>;
  const total = (db.prepare('SELECT COUNT(*) AS n FROM email_log').get() as { n: number }).n;
  return {
    total,
    by_status: by('SELECT status AS k, COUNT(*) AS n FROM email_log GROUP BY status'),
    by_account_type: by('SELECT account_type AS k, COUNT(*) AS n FROM email_log GROUP BY account_type'),
    by_template: by('SELECT template AS k, COUNT(*) AS n FROM email_log GROUP BY template'),
    provider: mailProvider(),
    labels: TEMPLATE_LABELS,
  };
}

export function loginAlertBody(userAgent: string): { device: string; browser: string } {
  const ua = userAgent || '';
  const device = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android device' : /Macintosh/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows PC' : /Linux/i.test(ua) ? 'Linux computer' : 'Unknown device';
  const browser = /Edg\//i.test(ua) ? 'Microsoft Edge' : /Chrome\//i.test(ua) ? 'Google Chrome' : /Firefox\//i.test(ua) ? 'Mozilla Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'Unknown browser';
  return { device, browser };
}
