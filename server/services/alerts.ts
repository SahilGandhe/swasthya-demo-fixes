// Optional error reporting, all free-tier and privacy-safe. Two destinations, each enabled by env:
//  - SENTRY_DSN (Sentry free plan): exception capture for crash triage, with dashboards and release tracking.
//  - ERROR_WEBHOOK_URL (Discord/Slack/ntfy): a plain text ping so failures are noticed without a dashboard.
// Only the kind of problem, the error class name and the time are ever sent. Never request bodies, names,
// emails, URLs with tokens, IPs or any health data. At most one alert per kind every 5 minutes.
import * as Sentry from '@sentry/node';

const lastSent = new Map<string, number>();

let sentryReady = false;
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME || process.env.NODE_ENV || 'production',
    // Current Sentry SDKs send no personal data by default, and nothing request-scoped is
    // attached below, so Sentry sees only the alert text this file constructs
    // (no IPs, headers, cookies or user context).
  });
  sentryReady = true;
}

export function alertsConfigured(): boolean {
  return sentryReady || !!process.env.ERROR_WEBHOOK_URL;
}

export function reportError(kind: string, errName = 'Error', code = ''): void {
  const now = Date.now();
  if (now - (lastSent.get(kind) ?? 0) < 5 * 60_000) return;
  lastSent.set(kind, now);
  const detail = `${String(errName).slice(0, 60)}${code ? ' ' + String(code).slice(0, 40) : ''}`;
  if (sentryReady) {
    Sentry.captureException(new Error(`SWASTHYA: ${kind} (${detail})`), {
      level: 'error',
      tags: { kind },
      extra: { errName: String(errName).slice(0, 60), code: String(code).slice(0, 40) },
    });
  }
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const text = `SWASTHYA alert: ${kind} (${detail}) at ${new Date().toISOString()}`;
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, content: text }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => { /* alerts must never break the app */ });
}
