# SWASTHYA

A personal health record with a Health ID and expiring QR sharing.

You keep your records in one place. When someone needs to see something, you create a QR session that shows only what you choose, for a time you choose. You can revoke it at any time and see every time it was opened.

All demo data is synthetic. Do not store real patient data until you have done your own security and legal review. SWASTHYA does not give medical advice.

## What it does

- Account with a permanent Health ID (`SW-XXXX-XXXX`)
- Encrypted document storage (AES-256-GCM, per-document keys)
- Health profile: blood group, allergies, conditions, medicines, emergency contact
- QR sharing sessions: pick scopes, expiry (5 minutes to 30 days), optional PIN, revoke any time, access history
- Digital Health Card with download and print
- Viewers need no account. They open the QR link and see a read-only page.
- Administrator panel: users, QR session activity, access log, support requests, system health. No medical content.

## Stack

Vite + React 19, Express, SQLite (`node:sqlite`), Tailwind CSS. Node 22 or newer.

## Run locally

```bash
npm install
cp .env.example .env   # optional
npm run dev            # http://localhost:3000
```

In development an administrator `admin@swasthya.local` is created with a random password printed once in the server log. For anything else set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD`.

The demo patient button on the sign-in page opens a synthetic account.

## Tests

With the server running (`npm run dev` on port 3000, with the admin variables set as in `scripts/app-tests.mjs`):

```bash
BASE_URL=http://localhost:3000 npm run test:app
BASE_URL=http://localhost:3000 npm run test:sharing
```

`npm run lint` runs the TypeScript check and `npm run build` builds the frontend.

## Docs

See the `docs/` folder: architecture, security, deployment and the list of removed modules.
