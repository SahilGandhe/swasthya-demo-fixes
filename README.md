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

## Hospital, insurer and approval model (refocus branch)
- Patients upload their own records. Hospitals register, create a profile for a new patient at the desk (free, consent recorded), and upload reports with the patient's SW- Health ID.
- A profile needs one government ID (Aadhaar or PAN). Only the last 4 digits and a one-way keyed hash are stored. Nothing is checked against any government service.
- New profiles (self sign-up and hospital-made) start as pending. An administrator reviews them on the Profiles tab; the target is within 24 hours but nothing enforces it. Until approved a profile cannot upload, share or be accessed by hospitals and insurers. Set PROFILE_APPROVAL=off to skip review.
- A hospital sees only what it uploaded. Anything wider needs a request that the patient approves (and can take back) on the Approvals page.
- Insurers can register and ask for access. They see nothing until the patient approves; after approval they see the document list only (title, type, date), never file contents, and cannot upload.
- Hospital-made profiles are claimed by the patient with Health ID + date of birth.
- Storage is 1 GB per patient (PATIENT_QUOTA_BYTES). Files are encrypted at rest. Files not opened for 30 days (COMPRESS_IDLE_DAYS) are compressed losslessly when that saves at least 5%; PDFs and photos that are already compressed are left alone. Real savings are shown to the patient.
- No paid SMS: email only.
