# SWASTHYA Enterprise Transformation: Audit Report

Branch: `enterprise-transformation` (private repo SahilGandhe/swasthya-demo-fixes). The live demo was not touched.
All data in the app is synthetic. This report says what was built and what was not. It makes no compliance or certification claim.

## 1. What existed before
- Express + SQLite (node:sqlite) + React 19. Roles: patient, doctor, hospital admin, lab admin, super admin.
- JWT session in an httpOnly cookie, CSRF marker header, in-memory rate limiter, bcrypt passwords, consent-gated record access, signed 5-minute QR.
- Document upload through a single multipart request, files stored as plain files on disk, no encryption at rest, no resumable upload, no malware checks beyond a file-type allow-list.
- AI summaries sent record text to Gemini with no explicit patient opt-in.

## 2. Findings and what was done

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | Documents stored unencrypted on disk | High | Fixed: per-document AES-256-GCM, wrapped keys, rotation (see 03) |
| 2 | Single-request upload, no resume, small limit | High | Fixed: resumable chunked uploads to 2 GiB (see 04) |
| 3 | No signature/malware checks | High | Partly fixed: signature check + active-content/EICAR markers built in. Real antivirus needs ClamAV (external) |
| 4 | AI used without patient consent | High | Fixed: server refuses (428) until the patient opts in; withdraw any time |
| 5 | QR token had no server record: could not be revoked or replaced | Medium | Fixed: random id stored server-side, new QR replaces old, revoke endpoint, every scan logged |
| 6 | No way to end all sessions or force logout after a password change | Medium | Fixed: sign out everywhere, password change ends other sessions |
| 7 | No second factor | Medium | Added optional TOTP authenticator MFA (not forced on demo accounts) |
| 8 | Password hashing bcrypt cost 10, 72-byte limit, no strength rules | Medium | Fixed: scrypt (N=32768), 128 char limit, common-password and personal-info check. Old bcrypt hashes upgrade on next login |
| 9 | No share links or delete lifecycle for documents | Medium | Added: expiring, view-limited, optional-passcode, revocable links; soft delete with restore; key destroyed after grace period. Version history was NOT built |
| 10 | No tamper-evident audit trail | Medium | Added hash-chained audit log with verify |
| 11 | Hard-coded "Delivery Success Rate 100%" on the lab dashboard | Low | Removed (fake statistic) |
| 12 | No readiness check or operations view | Low | Added /api/health/ready and super-admin system status |
| 13 | Demo backup was unencrypted | Low | Added encrypted backup + verified restore script |
| 14 | npm dependencies | n/a | `npm audit`: 0 known vulnerabilities at time of testing |

## 3. Not changed on purpose
- Product, branding, 13 languages, QR flow, AI layer and existing API routes were kept.
- The database file is `data/swasthya.db`; it is never shown to users.

## 4. Known gaps (honest list)
- UI changes were compiled and built but could not be visually inspected in a real browser in this environment. They need your review.
- Only English has the new "Account security" menu label; other languages fall back to English for the new screens' text.
- Rate limiting and login throttling are in memory: they reset on restart and do not work across several server instances.
- The deployment's disk resets on redeploy unless a persistent volume is attached.
- No email provider, so no email verification or password reset by email.
- No MFA recovery codes yet: a lost authenticator needs an admin-side reset.
- No penetration test, no formal threat model review, no legal review.

See 09-STATUS-MATRIX.md for the full implemented / partial / external / needs-review split.
