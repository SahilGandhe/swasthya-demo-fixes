# Status Matrix

## Fully implemented and tested (code + automated tests)
- Per-document AES-256-GCM envelope encryption, wrapped keys, KEK rotation script, legacy file encryption, tamper and truncation detection, crypto-erasure on delete.
- Resumable chunked uploads to 2 GiB, checksums, tree hash, retry, quotas, cancel, cleanup, background processing.
- File signature validation, executable and active-content blocking, EICAR block.
- Share links (expiry, view limit, passcode, revoke, access history), soft delete and restore.
- scrypt passwords with policy, TOTP MFA, sign out everywhere, change password.
- AI consent gate and withdraw. QR rotation, revoke and scan logging.
- Hash-chained audit log, readiness endpoint, super-admin status, encrypted backup/restore script.

## Partially implemented
- Document version history: NOT built. Only database columns exist; nothing writes or shows versions. Listed as remaining work.
- Account security screens, share dialog, upload manager, shared viewer: built and compiled, not visually verified in a browser, text in English only.
- Antivirus: built-in markers only until ClamAV is connected.
- Backups: encrypted and verified, but manual and on-server unless you copy them out.
- Rate limiting: works on one server, in memory.
- Session management: sign out everywhere only; no per-device list.
- Honest-wording pass: no E2E or compliance claims exist in the app; the account page states the encryption model. A full copywriting pass of the landing page was not done.
- UI polish: the fake lab statistic was removed; a wider hospital-grade redesign was not done in this pass.

## Needs external configuration (see 08)
Real KEK in env or KMS, persistent volume, ClamAV, object storage, email provider, off-site backups, Postgres, Redis, domain/WAF.

## Needs professional review
Cryptographic design, penetration test, DPDP Act 2023 / ABDM obligations (consent, notices, retention, breach process, data localisation), clinical safety of AI summaries, break-glass policy, medical-device status. This project makes no claim of compliance with any law or standard.
