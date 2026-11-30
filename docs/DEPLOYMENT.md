# Deployment

1. Node 22+. `npm install && npm run build`, then `npm start` (serves the API and `dist/`).
2. Persist the `data/` directory (SQLite file, uploads, local keys) on a volume.
3. Set the variables in `.env.example`. At minimum: `APP_URL`, `SWASTHYA_KEKS`, `JWT_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `TRUST_PROXY_HOPS`.
4. The administrator is created only when the database is empty. For an existing database, create or change the admin directly in the database.
5. Set `DEMO_LOGIN=off` once real users exist.

The demo can run on SQLite. Moving to Postgres is possible later but is not required.
