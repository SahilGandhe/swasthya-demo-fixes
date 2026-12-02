# Deployment

1. Node 22+. `npm install && npm run build`, then `npm start` (serves the API and `dist/`).
2. Persist the `data/` directory (SQLite file, uploads, local keys) on a volume. Without a volume every redeploy starts from an empty database and a new demo key, so all accounts and documents are lost. On Railway, add a volume to the service and mount it at `<app folder>/data` (the Free and Trial plans allow a 0.5 GB volume). The admin System tab shows "Data storage" so you can see whether a volume is in use.
3. Set the variables in `.env.example`. At minimum: `APP_URL`, `SWASTHYA_KEKS`, `JWT_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `TRUST_PROXY_HOPS`.
4. The administrator is created only when the database is empty. For an existing database, create or change the admin directly in the database.
5. Set `DEMO_LOGIN=off` once real users exist, and `SEED_DEMO_DATA=off` so a fresh database starts without the two synthetic demo patients.
6. For anything beyond the synthetic demo set `SWASTHYA_KEKS` from a secret store (`v1:` plus 43 letters or digits) and `SWASTHYA_REQUIRE_KEKS=1`, which makes the server refuse to start with the built-in demo key.
7. Backups: the server writes a consistent copy of the database to `data/backups/` once a day and keeps the last 7 (`BACKUP_INTERVAL_HOURS` changes the interval). They sit on the same volume, so also copy them off the machine (see `scripts/backup-encrypted.mjs`). Uploaded files live in `data/uploads/` and are already encrypted.
8. Email (verification and password reset): without a provider no email is sent. Free option: Brevo, 300 emails a day, no domain needed, only one verified sender address. Set `BREVO_API_KEY` and `EMAIL_FROM="SWASTHYA <your-verified-address>"` and `APP_URL` to the live address. Resend also works (`RESEND_API_KEY`) but needs your own domain to mail other people. The admin System tab shows which one is active.
9. Monitoring (free): either point an uptime checker (for example UptimeRobot, free plan, 5-minute checks) at `/api/health/ready` - it answers `{"ready":true}` only when the database and storage work - or use healthchecks.io (free, 20 checks): create a check, set `UPTIME_PING_URL` to its ping URL, and the app pings it every 10 minutes; a missed ping emails you, and `ERROR_WEBHOOK_URL` can point at the same check's `/fail` URL to alert on app errors. Alternatively set `ERROR_WEBHOOK_URL` to any free webhook (Discord, Slack or ntfy.sh). Alerts contain only the error type and time, at most one per kind every 5 minutes.
10. Demo data after a reset: the two synthetic patients are re-created automatically when the database is empty. Anything created by hand (for example a demo patient made for a video) is not.

The demo can run on SQLite. Moving to Postgres is possible later but is not required.

Redeploys are graceful: the container starts with `node --experimental-strip-types server.ts` (see railway.json) and exits 0 on SIGTERM/SIGINT.
