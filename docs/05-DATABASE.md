# Database Architecture

SQLite (node:sqlite), WAL mode, foreign keys on. Single file `data/swasthya.db`.

## New in this release (`server/migrations.ts`, idempotent, versioned in `schema_migrations`)
- `upload_sessions`, `upload_chunks`: resumable uploads.
- `jobs`: background queue with attempts, status, next-run time.
- `document_shares`: hashed token, expiry, max/used views, passcode hash, revoked_at.
- `audit_chain`: sequence, actor, action, subject, detail, previous hash, hash.
- `qr_tokens`: id, patient, expiry, used_at, revoked_at.
- Columns: documents (enc_version, wrapped_dek, kek_id, scan_status, scan_detail, deleted_at, version_of, version_no, original_filename); users (sessions_valid_after, totp_secret_wrapped, totp_enabled, totp_last_step, password_changed_at); patients (ai_consent_at, ai_consent_by).
- Indexes on the lookups used by the new routes (8 index definitions in the migration).

## Version history
`version_of` / `version_no` columns are added to the schema but **no code sets them yet**. Document version history is NOT implemented (schema groundwork only). Duplicate uploads are detected by SHA-256 instead.

## Scale notes
SQLite is fine for a demo and a small single-hospital pilot. For multi-hospital production use a managed PostgreSQL (external, paid). The queries use plain SQL and parameter binding, so a move is mostly a driver change. This was not done and not tested.

## Backups and recovery
- `scripts/backup-encrypted.mjs backup|verify|restore`: consistent snapshot (`VACUUM INTO`), database encrypted with AES-256-GCM using `BACKUP_KEY`, documents copied (already encrypted), SHA-256 manifest. Tested: backup, verify, restore, and a tampered backup is rejected.
- Restore needs both `BACKUP_KEY` (for the DB) and the same `SWASTHYA_KEKS` (for documents). Store them separately from the backup.
- No automatic schedule and no off-site copy: copy the folder to storage outside the server yourself, or add a scheduled job on a platform with cron.
- Suggested targets (not enforced by code): daily backup, keep 14 days; test a restore monthly. Real RPO/RTO targets need your decision and a paid off-site store.
