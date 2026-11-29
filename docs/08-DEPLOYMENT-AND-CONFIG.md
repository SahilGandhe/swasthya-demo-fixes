# Deployment, Environment and Remaining Configuration

## Deploy (nothing from this branch has been deployed)
The live demo still runs the old code. When you approve:
1. Merge `enterprise-transformation` into the deploy branch (or deploy the branch directly).
2. Set environment variables below on the host. Build: `npm ci && npm run build`. Start: `npm start` (node 22+).
3. Check `/api/health/ready`, run the three test scripts against the deployed URL (use `BASE_URL`), then open the app.
4. Existing documents are encrypted automatically on first start.

## Environment variables
| Name | Purpose | Needed for production |
|---|---|---|
| `JWT_SECRET` | session/QR signing, 32+ chars | yes |
| `SWASTHYA_KEKS` | document key-encryption keys `id:base64,...` | yes |
| `SUPER_ADMIN_PASSWORD` | 12+ chars, replaces the demo password | yes |
| `DEMO_MODE=false`, `DEMO_LOGIN_ROLES` | turn off demo shortcuts | yes |
| `MAX_UPLOAD_BYTES`, `PATIENT_QUOTA_BYTES` | upload limits | optional |
| `CLAMAV_HOST`, `CLAMAV_PORT` | real antivirus | recommended |
| `DELETE_GRACE_DAYS` | restore window before key destruction | optional |
| `BACKUP_KEY` | backup script only | yes, if you back up |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | AI | as before |
| `TRUST_PROXY_HOPS` | proxies in front | 1 on most hosts |

## Items that need an external account or money (your decision, nothing was set up)
1. Persistent disk/volume on the host (the database and files are lost on each redeploy without one).
2. Managed KMS for the document keys (AWS/GCP KMS or HashiCorp Vault).
3. Object storage (S3/R2/GCS) for direct large uploads.
4. A ClamAV server (a small VM or container) for real malware scanning.
5. Email provider (verification, password reset, share notifications).
6. Off-site backup storage and a scheduler.
7. Managed PostgreSQL, if you go beyond a pilot.
8. Custom domain with TLS, WAF/CDN.
9. Redis (shared rate limits and queue) if you run more than one server.
10. Independent penetration test, cryptography review, DPDP/ABDM legal review.

## Operations
- Rotate keys: see 03-ENCRYPTION.md. Backup/restore: see 05-DATABASE.md.
- Super admin system status: `GET /api/admin/super/system-status` (documents, free disk, queue, key provider, audit chain check).
