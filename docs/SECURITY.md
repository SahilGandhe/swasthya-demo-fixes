# Security notes

- Passwords: bcrypt, minimum length and common-password checks, login throttling.
- Sessions: httpOnly, SameSite cookie, plus a required marker header on state-changing requests.
- Two-step sign-in with an authenticator app (optional).
- Documents: AES-256-GCM with a per-document key wrapped by a key-encryption key (`SWASTHYA_KEKS`). Uploads are checked by file signature and scanned.
- QR tokens: random, stored only as hashes, rate-limited viewer endpoint.
- Audit: a hash-chained log of account, sharing and admin actions, verified in the admin System tab.
- Admins can suspend accounts and revoke sessions. They cannot read profiles or documents.

This project has not had an independent security review. It makes no compliance claims.
