# Removed modules

These were removed on the `spec-rework` branch to match the product scope. Each is recoverable from git history. The last commit with all of them is `e5e67a2`.

| Module | Removed from | How to restore |
| --- | --- | --- |
| AI assistant (Gemini) and summaries | routes, service, page | `git show e5e67a2:server/routes/ai.ts` and related files |
| Billing and subscriptions | route, page, tables | `git show e5e67a2:server/routes/billing.ts` |
| SMS and WhatsApp | `smsService.ts` | `git show e5e67a2:server/services/smsService.ts` |
| OCR (tesseract.js) | `services/ocr.ts`, upload processing | `git show e5e67a2:server/services/ocr.ts` |
| Report comparison and repetition check | records route, page | `git show e5e67a2:server/routes/records.ts` |
| Family vault and caregivers | patients route, page | `git show e5e67a2:server/routes/patients.ts` |
| Appointments, service directory | routes, pages, tables | `git show e5e67a2:server/db.ts` |
| Doctor, hospital and lab roles and dashboards | pages, admin routes, tables | `git show e5e67a2:src/pages/DoctorDashboard.tsx` and the others |
| Consent grants, OTP and break-glass access | consent route, pages | `git show e5e67a2:server/routes/consent.ts` |
| Older document share links | records route | replaced by QR sessions |
| ABHA linking and claims | auth route, UI, docs | `git show e5e67a2:server/routes/auth.ts` |
| Extra languages | i18n | English only now |
