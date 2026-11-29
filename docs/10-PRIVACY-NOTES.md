# Privacy Notes (engineering view, not legal advice)

- Consent: clinician access needs patient consent (existing). AI processing now needs a separate, withdrawable patient opt-in, stored with a timestamp.
- Access transparency: patients see who opened each document, including share-link opens.
- Minimisation: QR carries only a Health ID and a random token, no medical data. Share links expose one document only.
- Erasure: patient delete hides at once; key destroyed after the grace period (default 7 days). Backups and the audit chain are not rewritten.
- Purpose and retention: no retention schedule is enforced yet.
- Not covered by this work: privacy notice text, grievance officer, breach notification process, parental consent for minors, cross-border transfer analysis (AI calls leave the server), data-principal request handling. These need legal review against the DPDP Act and ABDM rules before real use.
