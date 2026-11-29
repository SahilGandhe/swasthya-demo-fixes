# Test Results

Run against a fresh database on the test machine, production mode, synthetic data. Commands: `node scripts/demo-tests.mjs`, `node scripts/security-tests.mjs`, `LARGE_MB=1100 node scripts/enterprise-tests.mjs`, `npx tsc --noEmit`, `npx vite build`, `npm audit`.

| Suite | Result |
|---|---|
| Existing demo suite | 55 passed, 0 failed |
| Existing security suite (plus new AI-consent check) | 42 passed, 0 failed |
| New enterprise suite incl. 1100 MB upload | 57 passed, 0 failed |
| TypeScript check | no errors |
| Frontend build | succeeds |
| `npm audit` | 0 vulnerabilities |
| Backup / verify / tamper / restore script | works; tampered backup rejected |

Enterprise suite covers: chunked upload with drops and resume; plaintext absent from stored file; exact decrypt round-trip; response headers; tampered ciphertext and truncated file rejected; IDOR on documents and upload sessions; upload auth; bad checksum/size, missing chunks, cancel; 2 GB limit; executable, renamed executable, EICAR and PDF-JavaScript rejected; duplicate detection; share link lifecycle (passcode, view limit, revoke, generic 404); access history visibility; delete; password policy; scrypt login; MFA setup/enable/replay/login; sign out everywhere; AI consent gate; QR replace and revoke; large-file hash equality.

## Not tested
- Real browsers and phones (no browser available in the test environment): all new screens are build-checked only.
- Real network conditions, multi-user load, concurrent large uploads.
- Real ClamAV, real KMS, real object storage.
- Accessibility audit, translation quality of new text.
- Penetration test.
