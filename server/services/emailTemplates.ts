// Branded, mobile-responsive HTML email templates for SWASTHYA.
//
// Every message uses the same shell (white card, brand teal #087F8C, dark #123047), the sender
// identity "Swasthya | Powered by OriginStack.ai", and the footer Sahil specified:
//
//   Swasthya
//   Powered by OriginStack.ai
//   Build • Innovate • Grow
//
//   This is an automated notification. For assistance, contact official Swasthya support.
//
// Subjects are fixed by the specification and must not be reworded.

export type TemplateKey =
  | 'patient_welcome'
  | 'hospital_registration'
  | 'provider_registration'
  | 'org_registration'
  | 'login_alert'
  | 'verify_email'
  | 'password_reset';

export const TEMPLATE_SUBJECTS: Record<TemplateKey, string> = {
  patient_welcome: 'Welcome to Swasthya | Your Digital Health ID',
  hospital_registration: 'Swasthya | Hospital Registration Confirmation',
  provider_registration: 'Swasthya | Provider Registration Confirmation',
  org_registration: 'Swasthya | Organization Registration Confirmation',
  login_alert: 'Swasthya | New sign-in to your account',
  verify_email: 'Confirm your SWASTHYA email address',
  password_reset: 'Reset your SWASTHYA password',
};

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  patient_welcome: 'Patient welcome (Health ID)',
  hospital_registration: 'Hospital registration confirmation',
  provider_registration: 'Provider registration confirmation',
  org_registration: 'Other organization registration',
  login_alert: 'New device sign-in alert',
  verify_email: 'Email confirmation link',
  password_reset: 'Password reset link',
};

const TEAL = '#087F8C';
const DARK = '#123047';
const BODY = '#334155';
const MUTED = '#64748B';
const BORDER = '#E2E8F0';
const SOFT = '#F1F7F8';

export function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export function supportAddress(): string {
  return (process.env.SUPPORT_EMAIL || process.env.GMAIL_SENDER || 'swasthya.originstack@gmail.com').trim();
}

/** Times are shown to Indian users in IST whatever the server clock is set to. */
export function istTime(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(d) + ' IST';
}

export function istDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(d);
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

type Row = { label: string; value: string; mono?: boolean; strong?: boolean };
type Badge = { text: string; tone: 'pending' | 'ok' | 'bad' };

const BADGE_COLORS: Record<Badge['tone'], { bg: string; fg: string }> = {
  pending: { bg: '#FEF3C7', fg: '#92400E' },
  ok: { bg: '#DCFCE7', fg: '#166534' },
  bad: { bg: '#FEE2E2', fg: '#991B1B' },
};

export type LayoutOptions = {
  preheader: string;
  title: string;
  intro: string[];
  rows?: Row[];
  badge?: Badge;
  qrCid?: string;
  qrCaption?: string;
  cta?: { label: string; url: string };
  sections?: Array<{ heading: string; body: string[] }>;
  note?: string;
};

/** The shared shell. Table-based and inline-styled because that is what mail clients render. */
export function layout(o: LayoutOptions): string {
  const rows = (o.rows ?? [])
    .map(
      (r, i) => `
        <tr>
          <td style="padding:10px 0;border-top:${i === 0 ? '0' : `1px solid ${BORDER}`};font-size:13px;color:${MUTED};width:44%;vertical-align:top;">${esc(r.label)}</td>
          <td style="padding:10px 0;border-top:${i === 0 ? '0' : `1px solid ${BORDER}`};font-size:14px;color:${DARK};font-weight:${r.strong ? '700' : '600'};${r.mono ? 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:1px;' : ''}vertical-align:top;">${esc(r.value)}</td>
        </tr>`
    )
    .join('');

  const badge = o.badge
    ? `<div style="margin:0 0 18px;"><span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${BADGE_COLORS[o.badge.tone].bg};color:${BADGE_COLORS[o.badge.tone].fg};font-size:12px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;">${esc(o.badge.text)}</span></div>`
    : '';

  const qr = o.qrCid
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;border:1px solid ${BORDER};border-radius:12px;">
         <tr><td style="padding:14px 16px;text-align:center;">
           <img src="cid:${o.qrCid}" width="150" height="150" alt="SWASTHYA QR code" style="display:block;margin:0 auto;width:150px;height:150px;" />
           <div style="margin-top:8px;font-size:12px;color:${MUTED};">${esc(o.qrCaption || 'Show this at a hospital desk')}</div>
         </td></tr>
       </table>`
    : '';

  const cta = o.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 6px;"><tr>
         <td style="border-radius:10px;background:${TEAL};">
           <a href="${esc(o.cta.url)}" style="display:inline-block;padding:13px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(o.cta.label)}</a>
         </td></tr></table>
       <p style="margin:6px 0 0;font-size:12px;color:${MUTED};word-break:break-all;">${esc(o.cta.url)}</p>`
    : '';

  const sections = (o.sections ?? [])
    .map(
      (s) => `<h2 style="margin:26px 0 8px;font-size:15px;font-weight:700;color:${DARK};">${esc(s.heading)}</h2>
        ${s.body.map((p) => `<p style="margin:0 0 10px;font-size:14px;line-height:1.65;color:${BODY};">${esc(p)}</p>`).join('')}`
    )
    .join('');

  const note = o.note
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:22px 0 0;"><tr>
         <td style="background:${SOFT};border-left:3px solid ${TEAL};border-radius:6px;padding:12px 14px;font-size:13px;line-height:1.6;color:${BODY};">${esc(o.note)}</td>
       </tr></table>`
    : '';

  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="light only" />
<title>${esc(o.title)}</title>
</head>
<body style="margin:0;padding:0;background:#F4FAFB;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(o.preheader)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#F4FAFB;padding:26px 12px;">
  <tr><td align="center">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#ffffff;border:1px solid ${BORDER};border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <tr><td style="padding:22px 26px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:10px;"><img src="${appUrl()}/brand/swasthya-icon-192.png" width="34" height="34" alt="Swasthya" style="display:block;border-radius:8px;" /></td>
          <td>
            <div style="font-size:17px;font-weight:800;letter-spacing:1.4px;color:${DARK};">SWASTHYA</div>
            <div style="font-size:11px;color:${MUTED};letter-spacing:.3px;">Powered by OriginStack.ai</div>
          </td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:20px 26px 0;">
        ${badge}
        <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:800;color:${DARK};">${esc(o.title)}</h1>
        ${o.intro.map((p) => `<p style="margin:0 0 10px;font-size:14px;line-height:1.65;color:${BODY};">${esc(p)}</p>`).join('')}
        ${rows ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:18px 0 0;">${rows}</table>` : ''}
        ${qr}
        ${cta}
        ${sections}
        ${note}
      </td></tr>
      <tr><td style="padding:26px 26px 24px;">
        <div style="border-top:1px solid ${BORDER};padding-top:16px;font-size:12px;line-height:1.7;color:${MUTED};">
          <div style="font-weight:700;color:${DARK};font-size:13px;">Swasthya</div>
          <div>Powered by OriginStack.ai</div>
          <div>Build • Innovate • Grow</div>
          <div style="margin-top:10px;">This is an automated notification. For assistance, contact official Swasthya support at <a href="mailto:${esc(supportAddress())}" style="color:${TEAL};text-decoration:none;">${esc(supportAddress())}</a>.</div>
        </div>
      </td></tr>
    </table>
    <div style="max-width:600px;margin:12px auto 0;font-size:11px;line-height:1.6;color:#94A3B8;text-align:center;">
      You are receiving this because an account was created on SWASTHYA, the digital health record platform by OriginStack.ai.
    </div>
  </td></tr>
</table>
</body></html>`;
}

export function plainText(lines: string[]): string {
  return [
    ...lines,
    '',
    'Swasthya',
    'Powered by OriginStack.ai',
    'Build • Innovate • Grow',
    '',
    `This is an automated notification. For assistance, contact official Swasthya support at ${supportAddress()}.`,
  ].join('\n');
}
