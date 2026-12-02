// Optional error alerts. Set ERROR_WEBHOOK_URL to any free webhook (Discord, Slack, ntfy.sh, Telegram bridge).
// Only the kind of problem, the error class name and the time are sent. Never request bodies, names,
// emails, URLs with tokens or any health data. At most one alert per kind every 5 minutes.
const lastSent = new Map<string, number>();

export function alertsConfigured(): boolean {
  return !!process.env.ERROR_WEBHOOK_URL;
}

export function reportError(kind: string, errName = 'Error', code = ''): void {
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const now = Date.now();
  if (now - (lastSent.get(kind) ?? 0) < 5 * 60_000) return;
  lastSent.set(kind, now);
  const text = `SWASTHYA alert: ${kind} (${String(errName).slice(0, 60)}${code ? ' ' + String(code).slice(0, 40) : ''}) at ${new Date().toISOString()}`;
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, content: text }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => { /* alerts must never break the app */ });
}
