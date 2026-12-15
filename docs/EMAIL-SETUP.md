# Email setup: sender authentication, secrets and production testing

SWASTHYA sends every automatic email through one pipeline (`server/services/emailOnboarding.ts`),
one HTML shell (`server/services/emailTemplates.ts`) and one transport interface
(`server/services/mailer.ts`). Which provider is used is decided only by environment variables, so
switching providers never touches code.

| Order | Provider | Set these | Works where |
| --- | --- | --- | --- |
| 1 | Gmail API over HTTPS | `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN` | Everywhere, including hosts that block SMTP |
| 2 | SMTP with a Google app password | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Local machines and hosts that allow outbound 465/587 |
| 3 | Brevo | `BREVO_API_KEY` + one verified sender address | Everywhere (HTTPS) |
| 4 | Resend | `RESEND_API_KEY` + a verified domain | Everywhere (HTTPS), but cannot mail other people without a domain |
| 5 | none | nothing set | Messages are written to `data/mail-out/` for development |

`GMAIL_SENDER` is the From address for every message. It must be the account that authenticated
above, otherwise the provider rejects the message. `SUPPORT_EMAIL` (default: `GMAIL_SENDER`) is the
address printed in the footer.

**Do not** put a normal Google account password anywhere. Only an app password (SMTP) or an OAuth
refresh token (Gmail API) is accepted.

## Why the app password is not enough on the live link

The production backend runs on Render's free web service. Render blocks outbound traffic to SMTP
ports 25, 465 and 587 on free instances (Render changelog, 16 September 2025). SMTP therefore fails
there even with a perfectly good app password. Use the Gmail API path on Render, or Brevo.

## Option A: Gmail API with an OAuth refresh token (recommended)

One-time setup, done signed in as the sending Gmail account:

1. Create a Google Cloud project (any name, e.g. `swasthya-mail`).
2. APIs & Services -> Library -> enable **Gmail API**.
3. APIs & Services -> OAuth consent screen -> External -> add the sending address as a test user.
4. Credentials -> Create credentials -> OAuth client ID -> **Desktop app**.
5. Copy the client ID and client secret into `GMAIL_OAUTH_CLIENT_ID` / `GMAIL_OAUTH_CLIENT_SECRET`.
6. Run the helper on a machine with a browser, signed in as the sending account:

   ```bash
   GMAIL_OAUTH_CLIENT_ID=... GMAIL_OAUTH_CLIENT_SECRET=... node scripts/gmail-oauth-setup.mjs
   ```

   It prints a consent URL, listens on `http://localhost:53682`, and prints the refresh token.
7. Store the refresh token as `GMAIL_OAUTH_REFRESH_TOKEN` in the deployment's environment (never in
   the repository). The app refreshes access tokens itself and caches them in memory.

Gmail limits a consumer account to roughly 500 recipients a day; that is the ceiling for this path.
The refresh token can be revoked at any time from the Google account's security page.

## Option B: SMTP with an app password

1. Turn on 2-Step Verification for the Google account (app passwords do not exist without it).
2. Google Account -> Security -> App passwords -> create one named `Swasthya backend`.
3. Copy the 16-letter code into `SMTP_PASS` (and `SMTP_USER` = the Gmail address).
4. `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`.

Never store the app password in the repository or a chat message. In this deployment it lives in the
Instinct vault and is read into the environment at deploy time.

## Option C: Brevo

1. Sign in to Brevo, Senders & IPs -> Senders -> add the address, then click the verification link
   that Brevo sends to that mailbox.
2. Create an API key (SMTP & API -> API keys) and set `BREVO_API_KEY`.
3. The app sends HTML, plain text and attachments (the QR and the registration PDF) through the
   Brevo transactional API.

## Deployment secrets checklist

| Variable | Purpose |
| --- | --- |
| `APP_URL` | Public base URL used in links, the logo URL and the PDF footer |
| `GMAIL_SENDER` | From address on every message |
| one provider's credentials | see the table above |
| `SUPPORT_EMAIL` | Optional; footer contact address |

Rotate a leaked app password or refresh token immediately: revoke it in the Google account, issue a
new one, and update the deployment environment. Nothing else needs to change.

## Verifying in production

1. Admin panel -> **Email automation**. The header line names the provider actually in use.
2. Use **Send a test email** with your own address. It reports the provider's answer or the exact
   error (for example `Gmail token refresh failed (400: invalid_grant)` for a revoked token).
3. Register one patient with a real address you can open. Check:
   - the subject is exactly `Welcome to Swasthya | Your Digital Health ID`;
   - the Health ID in the email matches the account;
   - the PDF opens and its QR scans at a hospital desk;
   - the Email automation tab shows the row as **sent** with a provider message id.
4. Force a failure to prove recovery: temporarily set a wrong `SMTP_PASS`, register a patient, watch
   the row go **failed** with the provider's error, then press **Retry** after fixing the secret.

## Where the data lives

- `email_log`: one row per message (recipient, account type, template, status, attempts, provider,
  provider message id, last error, timestamps). Unique `dedupe_key` per account type + account, so a
  retried job or a repeated request cannot send a second welcome email.
- `notification_prefs`: per-person switches (onboarding email, new-device alerts, product updates).
  Security mail about a password change is always sent.
- `login_activity`: sign-ins with a hashed device fingerprint and hashed IP, used to decide whether a
  sign-in is from a new device. One alert per new device, ever.
- `email_template_settings`: administrator switches per notification category.

## Local development

```bash
node scripts/dev-mail-sink.mjs 2525 &
APP_URL=http://localhost:3100 PORT=3100 SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false \
SMTP_USER=dev SMTP_PASS=dev ADMIN_BOOTSTRAP_EMAIL=admin@test.local \
ADMIN_BOOTSTRAP_PASSWORD='AdminTest@12345' npm run dev
node scripts/email-tests.mjs
```

The sink accepts any credentials and writes each message, with its attachments, to
`data/mail-sink/`. `scripts/email-tests.mjs` runs the registration, duplicate, alert, preference,
retry and admin checks end to end against that sink.
