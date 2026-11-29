# API Security Report

| Endpoint group | Auth | Authorization | Limits |
|---|---|---|---|
| `POST /api/auth/login, register` | none | n/a | rate limit + failed-login throttle |
| `POST /api/auth/change-password, logout-all, mfa/*, ai-consent` | session | own account | rate limited (10/min on sensitive) |
| `/api/uploads/*` | session | session owner only, patient access check at init | 30 inits/min, size/quota/open-session caps |
| `/api/records/:id/content` | signed short URL + session | patient access / active consent | no-store, nosniff, sandbox CSP |
| `/api/records/:id/shares` (create/list/revoke) | session | patient or caregiver (consent manager) | 20/min |
| `/api/records/:id/access-log` | session | patient or caregiver only | |
| `DELETE /api/records/:id`, restore | session | consent manager | 30/min |
| `/api/shared/meta, content` | share secret header | the link itself | 30/min per IP, generic 404 |
| `GET/DELETE /api/patients/:id/qr` | session | patient access | |
| `POST /api/patients/lookup` | session | clinical roles | 40/min, QR token must be active and unrevoked |
| `/api/ai/*` | session | role + consent | 428 until patient opted in |
| `/api/admin/super/system-status` | session | super admin | |
| `/api/health`, `/api/health/ready` | none | n/a | no data returned |

Known API gaps: in-memory rate limits; no per-user API quotas beyond the above; no request signing; no OpenAPI spec generated; CORS is same-origin only (no cross-site API access).
