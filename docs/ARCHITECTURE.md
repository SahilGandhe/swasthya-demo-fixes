# Architecture

- `server.ts`: Express app, serves the API and the built frontend.
- `server/db.ts`, `server/migrations.ts`: SQLite schema, migrations and demo seed.
- `server/routes/auth.ts`: register, login, logout, password change, two-step sign-in.
- `server/routes/me.ts`: the signed-in patient's profile, medicines, support requests, deletion request.
- `server/routes/records.ts`, `uploads.ts`: documents (encrypted) and chunked uploads.
- `server/routes/sharing.ts`: QR sessions (`/api/sharing`) and the public viewer API (`/api/access`).
- `server/routes/admin.ts`: administrator API. Returns no medical content.
- `server/routes/public.ts`: contact form.
- `src/pages`: patient app, admin panel, sign-in, public site (`src/pages/public`).

## Roles

Only `patient` and `super_admin` (shown as Administrator). Viewers have no account.

## QR sessions

The QR holds `/health-access/<token>`. The token is 256 random bits. Only its SHA-256 hash is stored. The viewer posts the token to `/api/access/open`. A session has scopes, an expiry, an optional PIN (bcrypt) and can be revoked. Expired and revoked links return distinct messages, unknown tokens return a generic 404. Each attempt is logged without IP addresses or tokens.
