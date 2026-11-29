# SWASTHYA demo readiness, 19 November 2026

Private synthetic-data copy only. Original project untouched. Budget: zero paid services. One approved free neutral SMS test was attempted but rejected by the provider, no delivery is claimed. No domain was registered.

## Camera repair

The camera reader was conditionally rendered after a React state update, but the scanner constructor ran immediately. React does not guarantee that the element exists at that point. The reader is now mounted while idle and only hidden, removing this startup race. Opening status, duplicate-start protection, adaptive scan box and persistent Samsung/Chrome permission guidance were added.

Executed: TypeScript check, production build, 8 Chromium and 8 Firefox browser checks with synthetic cameras at 390px, plus 3 WebKit permission/fallback-only checks, and 55/55 API checks locally and against the existing live demo after deployment. The camera tests cover a mounted reader before the first tap, a media API request, visible video, narrow-screen layout, track release on stop, clean retry, persistent permission errors and a restored retry button.

Not certified: Samsung hardware camera, device-specific camera picker/torch, or actual camera-based QR decode on Sahil's phone. Refresh the existing demo and test Scan QR Camera in Samsung Chrome. Photo scanning remains available. A synthetic camera test is not a physical-phone test.

Run browser checks from the repository root:

```
npm ci
npm run build
npm install --no-save --package-lock=false playwright
npx playwright install chromium firefox webkit
node scripts/camera-browser-tests.mjs
CAMERA_ENGINE=firefox SKIP_API_TESTS=true node scripts/camera-browser-tests.mjs
CAMERA_ENGINE=webkit SKIP_API_TESTS=true node scripts/camera-browser-tests.mjs
```

The browser script starts a local server on port 3100, uses synthetic seeded profiles, and stops the server on exit. It writes screenshots to /downloads and logs to /tmp. Install Chromium system dependencies if required on another machine. The API suite writes a synthetic report and consent to the local demo DB.

## Real SMS at zero service cost

### Textbelt: candidate for a neutral one-message test, not routine OTP

The official homepage advertises one free SMS per day with its shared `textbelt` key. Its FAQ includes India and suggests using the free key to check destination support. This is a tiny public testing allowance, not dedicated capacity or a delivery guarantee. After explicit approval, one neutral test to the owner's +91 number was attempted at 21:22 IST. The API returned success=false and said free sending is disabled for this country because of abuse. No message was accepted, no delivery ID was returned, no retry or paid fallback was used. This live result overrides the broad India-support FAQ for the free key. Do not enable this path for India. Do not place patient data, consent codes, medical details or confidential identifiers in this public-quota experiment.

No account, card, paid key or subscription is needed for the documented shared-key test. Do not add a paid key or buy credits under the current budget. Before any send, the owner must approve the recipient and exact neutral message; receipt must then be confirmed. One approved attempt was rejected by the provider; no delivery is claimed.

Sources read 19 November 2026:
- https://textbelt.com/
- https://docs.textbelt.com/
- https://docs.textbelt.com/faq/sending-and-receiving-messages
- https://docs.textbelt.com/supported-countries

### Android SIM gateways: free software is not free telecom

Textbee's official free tier says one Android device, 50 SMS/day and 300/month, no card. SMSGate says free and open source, with local, cloud and private-server modes and optional end-to-end encryption. Both send from the user's own Android SIM. The phone must stay online and able to send; the carrier plan or balance pays for texts. The visible sender can expose the owner's personal number. App permissions, inbound-SMS access, retention, server trust and carrier terms require review. Do not use a personal handset that receives private banking/identity SMS for a demo gateway without understanding that exposure. No Android gateway app was installed or linked.

India's regulator warns about commercial communication from ordinary numbers and unregistered senders. SIM software is not a shortcut around sender/template rules or a production patient messaging recommendation. Carrier permission and the intended use need checking before even a limited deployment.

Sources:
- https://textbee.dev/
- https://sms-gate.app/
- https://docs.sms-gate.app/faq/general/
- https://trai.gov.in/what-spam-or-ucc

### Further India free-test candidates

2Factor's current official pages advertise a no-card, zero-price Starter sandbox with SMS test credits for new accounts. Exact credit quantity, permitted recipients, arbitrary message content versus fixed templates, and any India activation requirements are not published on those pages. The signup page asks personal versus business use and a use-case description; business use asks company name and website and agreement to Log2X Technologies terms. The interactive signup encountered a security challenge; no account or verification message was created. This is a lead to qualify, not a working service claim. The owner is considering signup; no further sends are approved.

Exotel's developer trial guide describes verified numbers (up to 10), provided templates only and a seven-day trial. Its other official account guide says India SMS testing is API-only/default-template and describes 15 days/1000 credits, while the marketing page says seven days/500 credits. Account-specific terms must settle that conflict before relying on it. It does not establish a free custom Health ID message service.

Fast2SMS advertises 50 rupees of signup credit, but its official bulk SMS guide says the no-DLT Quick SMS route is unlocked after a first recharge of at least 100 rupees. That route does not meet the present zero-spend requirement. Free DLT assistance is not the same as free operator registration or free ongoing messages.

Sources checked:
- https://2factor.in/v4/
- https://2factor.in/v4/pricing.html
- https://2factor.in/v3/signup/
- https://developer.exotel.com/docs/getting-started/trial-account
- https://docs.exotel.com/business-phone-system/create-a-trial-account
- https://exotel.com/products/sms/
- https://www.fast2sms.com/help/fast2sms-free-sms/
- https://www.fast2sms.com/bulk-sms-guide

### Conditional credits and trials

MSG91 offers conditional startup credits, not an automatic permanent free tier. Its startup help requires an eligible incubator/accelerator association, a new account, corporate email, HTTPS and DLT registration. The startup landing page and help page describe the credit amount differently; eligibility and actual account terms must be confirmed. No account or DLT registration was started.

Twilio's current trial overview advertises 100 SMS for 30 days without a card and sign-up-country restrictions, but its SMS-specific trial guide says verified US recipients and fixed message templates. This documentation conflict means free Indian custom OTP delivery is not confirmed. Do not rely on old $15-credit blog posts or assume the existing full API integration works within the new trial limits.

Sources:
- https://msg91.com/startups
- https://msg91.com/help/startup/what-is-msg91-startup-program-and-how-to-apply-for-it
- https://www.twilio.com/docs/usage/trials
- https://www.twilio.com/docs/usage/trials/try-out-sms

The existing app remains explicitly simulated without provider keys. No free provider was silently connected to the consent flow. MSG91/Twilio dispatch paths still require provider-specific validation, India compliance and separate activation approval. An accepted API request does not prove handset delivery.

## Own domain with no subdomain, zero budget

No unconditional, verified zero-cost domain offer matching this exact requirement was found. No particular name was checked for availability, reserved or registered.

GitHub Student Developer Pack lists eligible students' one-year domain offers, including .me and .tech. Namecheap's education FAQ says the first year is free and later renewal is paid. The owner reports a student teammate. That teammate must use their own GitHub personal account and registrar account; be at least 13, currently enrolled, and provide the academic email and current dated enrollment proof requested by GitHub. The teammate's actual approval and domain availability are not established. Team ownership/control and paid renewal need agreement before redemption. These offers are not forever-free; any eventual redemption needs eligibility and renewal terms checked first. A domain bundled with a paid hosting purchase does not meet the zero-budget requirement.

EU.org, is-a.dev and similar names do not meet the owner's explicit no-subdomain requirement, so none was substituted. A domain name does not replace backend hosting, database storage or report storage.

The existing Railway account currently shows a 30-day/$5 trial credit balance. Current Railway documentation describes a $0 Free plan with $1 monthly resource usage and sleeping services, but its plan table excludes custom domains on Free. Trial and Hobby include custom domains. Therefore a trial custom-domain configuration is not a sustainable free-own-domain hosting promise. No plan, DNS or hosting migration was changed.

Sources:
- https://docs.github.com/en/education/about-github-education/github-education-for-students/apply-to-github-education-as-a-student
- https://education.github.com/pack
- https://nc.me/faq
- https://docs.railway.com/reference/pricing/free-trial
- https://docs.railway.com/guides/public-networking

## Hardening update, 20 November 2026

Scoped non-SMS work after the owner parked SMS and asked for the remaining pending work:

- The published hard-coded JWT fallback secret was removed. Real deployments must set JWT_SECRET (32+ random characters; known placeholders are refused). When it is unset, the server generates a random per-deployment secret at first boot and stores it in data/.jwt-secret (mode 0600) so sessions survive restarts. Sessions reset when a fresh container filesystem replaces the data directory, which is acceptable for a synthetic demo. This closes the "anyone with the source can forge any session token" hole on the public demo URL without locking anyone out.
- Added X-Frame-Options: DENY and a Permissions-Policy of camera=(self), microphone=(), geolocation=() alongside the existing nosniff and Referrer-Policy headers. Camera scanning keeps working on the app's own origin; framing the app is refused.
- Added scripts/backup-demo-data.mjs: consistent SQLite snapshot (VACUUM INTO) plus uploads copy under data/backups/<timestamp>/ with a manifest. Same-disk, unencrypted, demo-grade preparation, not a production backup strategy.
- SMS provider work is parked by owner decision (20 November): no provider account was created and no further send attempts are pending. The app stays in labelled simulated mode.
- Verified after these changes: tsc --noEmit, production build, the full 55-check API suite against a fresh local database, and Chromium 8/8 plus Firefox 8/8 synthetic-camera checks with the new headers active.

## Still not production-ready

Synthetic demo only. Persistent managed database/upload storage and real backups, non-demo authentication, shared durable rate limits, provider delivery callbacks, clinical/legal policies, AI configuration and real payment integration remain separate work. Secret management is demo-grade (env var or per-deployment generated file, not a secrets manager). Break-glass remains disabled. Do not use real patient data or represent simulated SMS, AI fallback or demo payments as production services.
