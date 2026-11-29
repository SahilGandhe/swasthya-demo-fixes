# SWASTHYA Security Report

Scope: what the code does today. This is not a certification and does not say the system is "secure". It lists controls and their limits.

## Authentication and sessions
- Passwords: scrypt (N=2^15, r=8, p=1), random salt, constant-time compare. Minimum 8, maximum 128 characters, common-password list, no name/email/phone inside the password. Legacy bcrypt hashes verify and are upgraded on login.
- Failed-login throttle per IP + account (8 per 10 minutes) and a same-time dummy hash for unknown accounts (no account enumeration by timing).
- Session: 12 h signed JWT in an httpOnly, SameSite=Strict, Secure (production) cookie. Revocation list on logout. `sessions_valid_after` cutoff for sign out everywhere and password change.
- Optional TOTP MFA (RFC 6238, 30 s, +-1 step drift, replay of a used code refused). Secret is stored wrapped by the KEK. Turning MFA off needs password + code. Demo passwordless login is refused for accounts that have MFA on.
- Demo passwordless sign-in is limited to patient/doctor/hospital/lab roles; super admin needs credentials.

## Authorization
- Role checks on every route, per-patient access check (`verifyPatientAccess`), consent checks for clinicians, consent-manager checks for share links and deletes.
- IDOR tests: other patients cannot list, read, delete, upload into, resume uploads of, or share someone else's documents (tests in 06).
- Upload sessions return the same 404 for "missing" and "someone else's" (no enumeration).

## Web hardening
- CSP (self only; blob: allowed for frames/images/media/workers to show shared files), nosniff, frame-ancestors none, HSTS in production, `Cache-Control: no-store` on API and file responses.
- CSRF: cookie-authenticated state-changing requests need the `X-Requested-With: swasthya-web` header; SameSite=Strict as a second layer.
- Served documents: allow-listed MIME only, others forced to octet-stream, per-response `sandbox` CSP so a malicious file cannot run script on our origin.
- Input validation with zod on auth and AI routes; AI language parameter is pattern-restricted (prompt-injection guard).

## Files
- Type detection by content signature, not by extension or declared type. Executables and scripts refused. Active-content PDF markers (JavaScript, launch actions) and the EICAR test string blocked.
- Optional ClamAV (INSTREAM) when `CLAMAV_HOST` is set. If ClamAV is configured but unreachable, the upload fails closed.
- Limits: 2 GiB per file, 10 GiB per patient, at most 5 open uploads, disk-free guard.

## Share links and QR
- Share secret: 256-bit random, stored only as a SHA-256 hash, sent in a header (the page URL keeps it in the `#` fragment so it is not sent in the page request or logged). Expiry, max opens (atomic counter), optional passcode (bcrypt), revoke. Unknown, expired and revoked links return the same generic 404 message.
- QR: random server-tracked id, 5-minute life, a new QR replaces older ones, patient can revoke, each scan or rejected scan is written to the audit chain.

## Audit
- `access_logs` for patient-visible history (who opened which document, via share link too).
- `audit_chain`: each row hashes the previous one; `verifyAuditChain()` detects edits or deletions. Visible to super admin in system status. It detects tampering after the fact; it does not stop a database administrator from rewriting the whole chain.

## Not done / limits
- No WAF, no DDoS protection, no IP reputation, no bot protection.
- In-memory rate limiter (single instance only).
- No device/session list (only "sign out everywhere").
- No MFA recovery codes, no WebAuthn/passkeys.
- No SIEM export or alerting.
- Needs an independent penetration test and code review before any real patient data.
