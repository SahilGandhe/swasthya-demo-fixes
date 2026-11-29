/**
 * Outbound SMS delivery service.
 *
 * Default behaviour is SIMULATED: no external network call is made and the
 * message text is returned to the caller so the demo flow stays fully usable
 * without any paid provider. This keeps the synthetic demo honest - nothing
 * pretends a real SMS went out.
 *
 * Live delivery is opt-in via environment variables (both providers are paid
 * services; the deployment owner chooses and configures one explicitly):
 *   - MSG91 (India): MSG91_AUTH_KEY, optional MSG91_SENDER_ID (default MEDLNK).
 *     Uses the transactional v2 JSON API. Note: Indian carrier delivery
 *     additionally requires DLT-registered sender ID and templates, which is an
 *     account-level compliance step outside this code.
 *   - Twilio: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER.
 *
 * When a provider IS configured but the send fails, this service throws so the
 * caller can surface an honest 5xx instead of silently falling back to demo.
 */

export type SmsProviderMode = 'simulated' | 'msg91' | 'twilio';

export interface SmsSendResult {
  mode: SmsProviderMode;
  delivered: boolean;
  /** Human-readable status; safe to show in UI. */
  detail: string;
  /** Simulated mode only: the exact message that a live provider would send. */
  message_preview?: string;
}

const SIMULATED_DETAIL =
  'Demo Mode: no SMS provider configured - message simulated, nothing was sent to a carrier.';

export function getSmsProviderMode(): SmsProviderMode {
  if (process.env.MSG91_AUTH_KEY) return 'msg91';
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) return 'twilio';
  return 'simulated';
}

function normalizeIndianMobile(to: string): string {
  const digits = to.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

async function postWithTimeout(url: string, init: RequestInit, timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaMsg91(to: string, message: string): Promise<void> {
  const authKey = process.env.MSG91_AUTH_KEY!;
  const sender = process.env.MSG91_SENDER_ID || 'MEDLNK';
  const res = await postWithTimeout('https://control.msg91.com/api/v2/sendsms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authkey: authKey },
    body: JSON.stringify({
      sender,
      route: '4', // transactional
      country: '91',
      sms: [{ message, to: [normalizeIndianMobile(to)] }],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`MSG91 send failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
}

async function sendViaTwilio(to: string, message: string): Promise<void> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!from) throw new Error('TWILIO_FROM_NUMBER is required for Twilio SMS delivery.');
  const res = await postWithTimeout(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
    },
    body: new URLSearchParams({ To: to, From: from, Body: message }).toString(),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Twilio send failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
}

/**
 * Send an SMS. In simulated mode (no provider keys) this performs no external
 * call and returns the would-be message as `message_preview`.
 */
export async function sendSms(to: string, message: string): Promise<SmsSendResult> {
  const mode = getSmsProviderMode();
  if (mode === 'simulated') {
    // Never log the message body: it contains one-time codes and patient names.
    console.log(`[sms:simulated] to=${to.slice(0, 4)}******${to.slice(-2)} (${message.length} chars)`);
    return { mode, delivered: false, detail: SIMULATED_DETAIL, message_preview: message };
  }
  if (mode === 'msg91') {
    await sendViaMsg91(to, message);
    return { mode, delivered: true, detail: 'SMS dispatched via MSG91.' };
  }
  await sendViaTwilio(to, message);
  return { mode, delivered: true, detail: 'SMS dispatched via Twilio.' };
}
