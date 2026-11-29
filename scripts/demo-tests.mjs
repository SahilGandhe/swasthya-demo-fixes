/**
 * SWASTHYA - Consent & AI-Honesty Demo Test Suite
 *
 * Runs against a live server instance (default http://localhost:3100).
 * Uses ONLY synthetic seeded demo profiles and one synthetic uploaded report.
 *
 * Pass/fail contract (agreed demo):
 *  1. Doctor CANNOT list a patient's records without consent (403).
 *  2. Patient can upload a synthetic report to their own vault (201).
 *  3. Patient grants scoped consent (lab_report only) to the doctor.
 *  4. Doctor then sees ONLY the permitted category - other categories stay hidden
 *     (records list, timeline, comparison).
 *  5. Signed document links work while consent is active.
 *  6. After the patient revokes consent, the doctor is denied IMMEDIATELY,
 *     including via previously issued signed links.
 *  7. With the AI key unavailable, the AI endpoints abstain honestly:
 *     no fabricated clinical claims, validation_status = extraction_only_ai_unavailable.
 *  8. Reason-only emergency break-glass is refused while policy is pending review.
 *  9. Passwordless demo login is refused for the privileged super_admin role.
 * 10. Patient self-access to their own records always works.
 * 11. Category scope covers ALL clinical content: profile history (chronic
 *     conditions, allergies) and medications/diagnoses outside the consented
 *     categories stay hidden in the AI summary AND the overview endpoint.
 * 12. Consent management is stronger than read access: a doctor with active
 *     consent cannot grant/revoke consent; a caregiver needs explicit
 *     can_manage_consent permission.
 *
 * Authorization: category-level (scope_categories) AND per-document
 * (scope_document_ids - patient shares one specific report). Both enforced on
 * every clinical read path incl. signed URLs; facility separation enforced for
 * hospital/lab admin overviews.
 *
 * Auth: uses the passwordless demo-login endpoint (role + email of the
 * synthetic demo profile). No credentials are stored in this file. Set
 * DEMO_SEED_PASSWORD only to run against a deployment where demo-login is
 * disabled.
 *
 * Re-running: the suite is idempotent - stale consents are revoked at start
 * and uploads are stamped unique per run. One caveat: a full green run uses
 * the whole per-patient OTP budget (5 sends / 10 min) in the throttle probe,
 * so a re-run within ~10 minutes honestly SKIPs the 6 OTP checks instead of
 * failing; wait ~10 minutes for the complete 55-check run.
 */

import fs from 'node:fs';
import zlib from 'node:zlib';
import jwt from 'jsonwebtoken';

const BASE = process.env.BASE_URL || 'http://localhost:3100';
// Every run gets a unique stamp so repeated runs against the SAME deployment
// stay green: report content/titles differ (SHA-256 duplicate detection would
// otherwise refuse re-uploads with 409) and stale consents are cleaned up.
const RUN_STAMP = new Date().toISOString();

// Insert a tEXt chunk (keyword + value) just before the PNG IEND chunk so the
// same fixture image hashes differently on every run while staying a valid PNG.
function pngWithRunStamp(pngBuf, stamp) {
  const IEND_LEN = 12; // length(4) + type(4) + crc(4), empty data
  const iendStart = pngBuf.length - IEND_LEN;
  const payload = Buffer.concat([Buffer.from('RunID', 'latin1'), Buffer.from([0]), Buffer.from(stamp, 'latin1')]);
  const chunk = Buffer.alloc(8 + payload.length + 4);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write('tEXt', 4, 'latin1');
  payload.copy(chunk, 8);
  chunk.writeUInt32BE(zlib.crc32(chunk.subarray(4, 8 + payload.length)) >>> 0, 8 + payload.length);
  return Buffer.concat([pngBuf.subarray(0, iendStart), chunk, pngBuf.subarray(iendStart)]);
}
const results = [];
let passed = 0;
let failed = 0;
let skipped = 0;

function skip(name, reason) {
  skipped += 1;
  console.log(`SKIP  ${name}  [${reason}]`);
}

function check(name, condition, evidence = '') {
  const ok = Boolean(condition);
  results.push({ name, ok, evidence });
  if (ok) {
    passed += 1;
    console.log(`PASS  ${name}${evidence ? `  [${evidence}]` : ''}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${evidence ? `  [${evidence}]` : ''}`);
  }
}

async function api(path, { method = 'GET', token, body, form } = {}) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  let data = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: res.status, data };
}

async function login(identifier, role) {
  const seedPassword = process.env.DEMO_SEED_PASSWORD;
  if (seedPassword) {
    const r = await api('/api/auth/login', { method: 'POST', body: { identifier, password: seedPassword } });
    if (r.status !== 200) throw new Error(`Login failed for ${identifier}: ${JSON.stringify(r.data)}`);
    return r.data.token;
  }
  const r = await api('/api/auth/demo-login', { method: 'POST', body: { role, email: identifier } });
  if (r.status !== 200) throw new Error(`Demo login failed for ${identifier}: ${JSON.stringify(r.data)}`);
  if (r.data.user?.email?.toLowerCase() !== identifier.toLowerCase()) {
    throw new Error(`Demo login returned ${r.data.user?.email}, expected ${identifier}`);
  }
  return r.data.token;
}

const FORBIDDEN_CLAIMS = [
  'cardiometabolic conditions with longitudinal glycemic',
  'gastroenteritis',
  'Mild evening fatigue',
  'steady improvement compared to earlier 2025',
  'Jaffe Kinetic) and Nov 2025',
];

async function main() {
  console.log(`SWASTHYA demo test suite against ${BASE}\n`);

  const health = await api('/api/health');
  check('Server health endpoint responds ok', health.status === 200 && health.data.status === 'ok');

  // --- Actors ---
  const patientToken = await login('kamla.devi@demo.swasthya.in', 'patient'); // pat-2, keypad profile
  const doctorToken = await login('dr.meera.nair@demo.swasthya.in', 'doctor');
  const caregiverToken = await login('aarav.sharma@demo.swasthya.in', 'patient'); // usr-patient-1, caregiver of pat-2
  const PATIENT_ID = 'pat-2';
  await api('/api/auth/ai-consent', { method: 'POST', token: patientToken, body: { granted: true } });

  // 0. Idempotency cleanup: revoke any consents left active by a previous run
  // (e.g. the OTP roundtrip's assisted consent), so 'no consent' checks below
  // start from a clean slate.
  const history = await api(`/api/consent/history?patient_id=${PATIENT_ID}`, { token: patientToken });
  const stale = (history.data?.consents || []).filter((c) => c.status === 'active');
  for (const c of stale) {
    await api(`/api/consent/${c.id}/revoke`, { method: 'POST', token: patientToken });
  }
  if (stale.length > 0) console.log(`CLEANUP  revoked ${stale.length} stale active consent(s) from a previous run`);

  // 1. No consent -> doctor denied
  const deniedList = await api(`/api/records?patient_id=${PATIENT_ID}`, { token: doctorToken });
  check('Doctor denied record list before consent (403)', deniedList.status === 403, `HTTP ${deniedList.status}`);

  const deniedTimeline = await api(`/api/records/timeline?patient_id=${PATIENT_ID}`, { token: doctorToken });
  check('Doctor denied timeline before consent (403)', deniedTimeline.status === 403, `HTTP ${deniedTimeline.status}`);

  const deniedOverview = await api(`/api/patients/${PATIENT_ID}/overview`, { token: doctorToken });
  check('Doctor denied patient overview before consent (403)', deniedOverview.status === 403, `HTTP ${deniedOverview.status}`);

  // 2. Patient uploads synthetic report
  const form = new FormData();
  const syntheticReport = [
    'FACILITY: Demo Diagnostics (Synthetic) | DATE: 2026-11-18',
    'PATIENT: Kamla Devi (Health ID: SW-3P91-K2M8)',
    'TEST RESULTS:',
    '- Thyroid Stimulating Hormone (TSH): 3.1 mIU/L [Reference: 0.4 - 4.2 mIU/L] FLAG: NORMAL',
    'NOTE: Synthetic demo report generated for consent-flow testing. No real patient data.',
    `RUN: ${RUN_STAMP}`,
  ].join('\n');
  form.append('file', new Blob([syntheticReport], { type: 'text/plain' }), 'synthetic-tsh-2026-11-18.txt');
  form.append('patient_id', PATIENT_ID);
  form.append('title', `Synthetic TSH Follow-Up - Nov 2026 [run ${RUN_STAMP}]`);
  form.append('category', 'lab_report');
  form.append('facility_name', 'Demo Diagnostics (Synthetic)');
  form.append('document_date', '2026-11-18');
  const upload = await api('/api/records/upload', { method: 'POST', token: patientToken, form });
  check('Patient uploads synthetic report to own vault (201)', upload.status === 201, `HTTP ${upload.status}`);
  const uploadedDocId = upload.data.id;

  // 2b. Image upload gets real local OCR (tesseract.js on-device, no external
  // service): the photo report becomes searchable text, honestly labeled as
  // auto-extracted and unverified.
  const pngBuf = pngWithRunStamp(fs.readFileSync(new URL('./fixtures/5-synthetic-report.png', import.meta.url)), RUN_STAMP);
  const imgForm = new FormData();
  imgForm.append('file', new Blob([pngBuf], { type: 'image/png' }), 'synthetic-report.png');
  imgForm.append('patient_id', PATIENT_ID);
  imgForm.append('title', `Synthetic Photo Report - OCR check [run ${RUN_STAMP}]`);
  imgForm.append('category', 'lab_report');
  imgForm.append('facility_name', 'Demo Diagnostics (Synthetic)');
  imgForm.append('document_date', '2026-11-18');
  const imgUpload = await api('/api/records/upload', { method: 'POST', token: patientToken, form: imgForm });
  const imgDocId = imgUpload.data?.id;
  const selfDocs = (await api(`/api/records?patient_id=${PATIENT_ID}`, { token: patientToken })).data.documents || [];
  const imgDoc = selfDocs.find((d) => d.id === imgDocId);
  const ocrText = imgDoc?.raw_extracted_text || '';
  check(
    'Image upload is OCR-extracted locally: searchable text + honest auto-extract label (201)',
    imgUpload.status === 201 && ocrText.includes('TSH') && ocrText.includes('OCR auto-extracted'),
    `HTTP ${imgUpload.status}, ocr=${ocrText.length} chars`
  );

  // 3. Scoped consent grant (lab_report ONLY)
  const grant = await api('/api/consent/grant', {
    method: 'POST',
    token: patientToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: 'dr.meera.nair@demo.swasthya.in',
      purpose: 'Demo: scoped specialist review',
      scope_categories: ['lab_report'],
      duration_hours: 24,
    },
  });
  check('Patient grants scoped consent (lab_report only) (201)', grant.status === 201, `HTTP ${grant.status}`);
  const consentId = grant.data.id;

  // 4. Doctor sees ONLY permitted category
  const listAfter = await api(`/api/records?patient_id=${PATIENT_ID}`, { token: doctorToken });
  const docs = listAfter.data.documents || [];
  const onlyLab = docs.length > 0 && docs.every((d) => d.category === 'lab_report');
  const leakedConsult = docs.some((d) => d.id === 'doc-rec-6');
  check(
    'Doctor list after scoped grant shows only lab_report docs',
    listAfter.status === 200 && onlyLab && !leakedConsult,
    `${docs.length} doc(s), categories: ${[...new Set(docs.map((d) => d.category))].join(',') || 'none'}`
  );

  const timeline = await api(`/api/records/timeline?patient_id=${PATIENT_ID}`, { token: doctorToken });
  const tdocs = timeline.data.documents || [];
  check(
    'Timeline hides non-consented categories',
    timeline.status === 200 && tdocs.every((d) => d.category === 'lab_report') && !tdocs.some((d) => d.id === 'doc-rec-6'),
    `${tdocs.length} timeline doc(s)`
  );

  // Same scope rule as overview: timeline must also hide medications/diagnoses
  // whose source document is outside the consented categories.
  const tmeds = timeline.data.medications || [];
  const tdiags = timeline.data.diagnoses || [];
  check(
    'Timeline hides out-of-scope medications/diagnoses (Levothyroxine stays hidden)',
    tmeds.length === 0 && tdiags.length === 0,
    `meds=${tmeds.length} diags=${tdiags.length}`
  );

  // 4b. Consent management is not included in read access: the doctor (active
  // consent) must not be able to grant consent to anyone.
  const doctorGrant = await api('/api/consent/grant', {
    method: 'POST',
    token: doctorToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: 'admin.citycare@demo.swasthya.in',
      purpose: 'Escalation attempt (should fail)',
      scope_categories: ['lab_report', 'prescription', 'discharge_summary', 'radiology_dicom', 'consultation_note'],
      duration_hours: 1,
    },
  });
  check('Doctor with read consent cannot grant consent (403)', doctorGrant.status === 403, `HTTP ${doctorGrant.status}`);

  // 4c. Overview endpoint is category-scoped too: no profile history or
  // out-of-scope medications/diagnoses leak to the doctor.
  const docOverview = await api(`/api/patients/${PATIENT_ID}/overview`, { token: doctorToken });
  const ov = docOverview.data || {};
  const ovBlob = JSON.stringify(ov);
  check(
    'Doctor overview hides profile history + out-of-scope meds/diagnoses',
    docOverview.status === 200 &&
      ov.profile_shared === false &&
      (ov.profile?.chronic_conditions || []).length === 0 &&
      (ov.profile?.allergies || []).length === 0 &&
      (ov.medications || []).length === 0 &&
      (ov.diagnoses || []).length === 0 &&
      !ovBlob.includes('Osteoarthritis') &&
      !ovBlob.includes('Hypothyroidism') &&
      !ovBlob.includes('Levothyroxine'),
    `profile_shared=${ov.profile_shared} meds=${(ov.medications || []).length}`
  );

  const selfOverview = await api(`/api/patients/${PATIENT_ID}/overview`, { token: patientToken });
  check(
    'Patient self-overview still shows full profile (positive control)',
    selfOverview.status === 200 &&
      (selfOverview.data.profile?.chronic_conditions || []).includes('Osteoarthritis (bilateral knee)'),
    `HTTP ${selfOverview.status}`
  );

  // 5. Signed URL works while consent active
  const targetDoc = docs.find((d) => d.id === uploadedDocId) || docs[0];
  const signedUrl = targetDoc?.signed_preview_url;
  const contentOk = signedUrl ? await api(signedUrl) : { status: 0 };
  check('Signed content URL works while consent active (200)', contentOk.status === 200, `HTTP ${contentOk.status}`);

  // 6. AI abstains honestly with no key configured
  const aiDoc = await api('/api/ai/doctor-summary', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID, purpose: 'Demo honesty check' },
  });
  const aiBlob = JSON.stringify(aiDoc.data);
  const fabricated = FORBIDDEN_CLAIMS.filter((c) => aiBlob.includes(c));
  check(
    'AI doctor summary abstains: mode=demo_fallback, extraction_only status',
    aiDoc.status === 200 &&
      aiDoc.data.mode === 'demo_fallback' &&
      aiDoc.data.ai_unavailable === true &&
      aiDoc.data.validation_status === 'extraction_only_ai_unavailable',
    `mode=${aiDoc.data.mode} validation=${aiDoc.data.validation_status}`
  );
  check('AI doctor summary contains no fabricated clinical claims', fabricated.length === 0, fabricated.join('; ') || 'clean');

  const scopeLeak = ['Osteoarthritis', 'Hypothyroidism', 'Levothyroxine', 'No known drug allergies'].filter((c) =>
    aiBlob.includes(c)
  );
  check(
    'AI summary honors category scope: profile history + out-of-scope meds withheld',
    aiDoc.data.profile_shared === false &&
      (aiDoc.data.summary?.chronic_conditions || []).length === 0 &&
      (aiDoc.data.summary?.allergies || []).length === 0 &&
      (aiDoc.data.summary?.medications || []).length === 0 &&
      scopeLeak.length === 0 &&
      aiBlob.includes('not evidence of absence'),
    `profile_shared=${aiDoc.data.profile_shared} leaks=${scopeLeak.join(';') || 'none'}`
  );

  const aiPat = await api('/api/ai/patient-companion', {
    method: 'POST',
    token: patientToken,
    body: { patient_id: PATIENT_ID, language: 'en' },
  });
  const patBlob = JSON.stringify(aiPat.data);
  const patFabricated = FORBIDDEN_CLAIMS.filter((c) => patBlob.includes(c));
  check(
    'AI patient companion abstains honestly (extraction_only, no fabricated claims)',
    aiPat.status === 200 &&
      aiPat.data.validation_status === 'extraction_only_ai_unavailable' &&
      patFabricated.length === 0,
    `validation=${aiPat.data.validation_status}`
  );

  // 7. Revocation is immediate, including signed links
  const revoke = await api(`/api/consent/${consentId}/revoke`, { method: 'POST', token: patientToken });
  check('Patient revokes consent (200)', revoke.status === 200, `HTTP ${revoke.status}`);

  const listAfterRevoke = await api(`/api/records?patient_id=${PATIENT_ID}`, { token: doctorToken });
  check('Doctor denied record list immediately after revoke (403)', listAfterRevoke.status === 403, `HTTP ${listAfterRevoke.status}`);

  const contentAfterRevoke = signedUrl ? await api(signedUrl) : { status: 0 };
  check(
    'Previously issued signed URL denied immediately after revoke (403)',
    contentAfterRevoke.status === 403,
    `HTTP ${contentAfterRevoke.status}`
  );

  const aiAfterRevoke = await api('/api/ai/doctor-summary', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID },
  });
  check('AI summary denied after revoke (403)', aiAfterRevoke.status === 403, `HTTP ${aiAfterRevoke.status}`);

  // 8. Break-glass refused while policy pending
  const bg = await api('/api/consent/break-glass', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID, emergency_reason: 'Demo test of emergency override gate', clinical_unit: 'Demo ICU' },
  });
  check(
    'Reason-only break-glass refused while policy pending (403)',
    bg.status === 403 && bg.data.policy_status === 'pending_clinical_legal_review',
    `HTTP ${bg.status}`
  );

  // 9. Privileged demo login refused
  const demoSuper = await api('/api/auth/demo-login', { method: 'POST', body: { role: 'super_admin' } });
  check('Passwordless demo login refused for super_admin (403)', demoSuper.status === 403, `HTTP ${demoSuper.status}`);
  const demoDoctor = await api('/api/auth/demo-login', { method: 'POST', body: { role: 'doctor' } });
  check('Demo login still works for doctor role (200)', demoDoctor.status === 200, `HTTP ${demoDoctor.status}`);

  // 10. Patient self-access always works
  const selfList = await api(`/api/records?patient_id=${PATIENT_ID}`, { token: patientToken });
  const selfDoc = (selfList.data.documents || []).find((d) => d.id === uploadedDocId);
  const selfContent = selfDoc?.signed_preview_url ? await api(selfDoc.signed_preview_url) : { status: 0 };
  check(
    'Patient retains full self-access incl. signed content (200)',
    selfList.status === 200 && selfContent.status === 200,
    `list=${selfList.status} content=${selfContent.status}`
  );

  // 11. Caregiver consent-management distinction: view access alone cannot
  // change consent; explicit can_manage_consent can.
  const CAREGIVER_PERM_ID = 'care-1';
  const GRANTEE = 'dr.meera.nair@demo.swasthya.in';
  const manageOff = await api(`/api/patients/family/caregivers/${CAREGIVER_PERM_ID}`, {
    method: 'PATCH',
    token: patientToken,
    body: { can_manage_consent: false },
  });
  const cgGrantDenied = await api('/api/consent/grant', {
    method: 'POST',
    token: caregiverToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: GRANTEE,
      purpose: 'Caregiver view-only grant attempt (should fail)',
      scope_categories: ['lab_report'],
      duration_hours: 1,
    },
  });
  check(
    'View-only caregiver cannot grant consent (403)',
    manageOff.status === 200 && cgGrantDenied.status === 403,
    `patch=${manageOff.status} grant=${cgGrantDenied.status}`
  );

  const manageOn = await api(`/api/patients/family/caregivers/${CAREGIVER_PERM_ID}`, {
    method: 'PATCH',
    token: patientToken,
    body: { can_manage_consent: true },
  });
  const cgGrant = await api('/api/consent/grant', {
    method: 'POST',
    token: caregiverToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: GRANTEE,
      purpose: 'Caregiver consent-manager grant (demo)',
      scope_categories: ['lab_report'],
      duration_hours: 1,
    },
  });
  check(
    'Caregiver with can_manage_consent can grant (201)',
    manageOn.status === 200 && cgGrant.status === 201,
    `patch=${manageOn.status} grant=${cgGrant.status}`
  );

  const cgRevoke = cgGrant.data?.id
    ? await api(`/api/consent/${cgGrant.data.id}/revoke`, { method: 'POST', token: caregiverToken })
    : { status: 0 };
  check('Caregiver consent-manager can revoke own grant (200)', cgRevoke.status === 200, `HTTP ${cgRevoke.status}`);

  // 13. Per-document (single-report) consent: patient shares exactly one
  // document - not its whole category.
  const docGrant = await api('/api/consent/grant', {
    method: 'POST',
    token: patientToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: GRANTEE,
      purpose: 'Demo: share only the thyroid follow-up note',
      scope_categories: [],
      scope_document_ids: ['doc-rec-6'],
      duration_hours: 1,
    },
  });
  check('Patient grants consent for one specific report only (201)', docGrant.status === 201, `HTTP ${docGrant.status}`);

  const docList = await api(`/api/records?patient_id=${PATIENT_ID}`, { token: doctorToken });
  const ddocs = docList.data.documents || [];
  check(
    'Doctor list under single-report grant shows exactly that report',
    docList.status === 200 && ddocs.length === 1 && ddocs[0].id === 'doc-rec-6',
    `${ddocs.length} doc(s): ${ddocs.map((d) => d.id).join(',') || 'none'}`
  );

  const docTimeline = await api(`/api/records/timeline?patient_id=${PATIENT_ID}`, { token: doctorToken });
  const dtdocs = docTimeline.data.documents || [];
  const dtmeds = docTimeline.data.medications || [];
  check(
    'Timeline under single-report grant: only that report, linked medication visible',
    docTimeline.status === 200 && dtdocs.length === 1 && dtdocs[0].id === 'doc-rec-6' && dtmeds.some((m) => m.drug_name === 'Levothyroxine'),
    `docs=${dtdocs.length} meds=${dtmeds.map((m) => m.drug_name).join(',') || 'none'}`
  );

  const singleDocOverview = await api(`/api/patients/${PATIENT_ID}/overview`, { token: doctorToken });
  const doMeds = singleDocOverview.data.medications || [];
  const doRecent = singleDocOverview.data.recent_documents || [];
  check(
    'Overview under single-report grant: only linked meds + only that report',
    singleDocOverview.status === 200 && doMeds.length === 1 && doMeds[0].drug_name === 'Levothyroxine' && doRecent.every((d) => d.id === 'doc-rec-6') && singleDocOverview.data.profile_shared === false,
    `meds=${doMeds.length} recent=${doRecent.length} profile_shared=${singleDocOverview.data.profile_shared}`
  );

  // Signed URL for the granted report works; the old URL for the lab report
  // (shared earlier by category, now outside scope) must be refused.
  const grantedUrl = ddocs[0]?.signed_preview_url;
  const grantedContent = grantedUrl ? await api(grantedUrl) : { status: 0 };
  check('Signed URL works for the specifically shared report (200)', grantedContent.status === 200, `HTTP ${grantedContent.status}`);
  const staleLabContent = signedUrl ? await api(signedUrl) : { status: 0 };
  check(
    'Signed URL for a different, non-shared report refused under single-report grant (403)',
    staleLabContent.status === 403,
    `HTTP ${staleLabContent.status}`
  );

  // AI bundle honors single-report scope too
  const aiDocScoped = await api('/api/ai/doctor-summary', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID },
  });
  const aiScopedBlob = JSON.stringify(aiDocScoped.data);
  check(
    'AI summary honors single-report scope (TSH note in, synthetic lab report out)',
    aiDocScoped.status === 200 && aiScopedBlob.includes('Levothyroxine') && !aiScopedBlob.includes('Synthetic TSH Follow-Up'),
    `HTTP ${aiDocScoped.status}`
  );

  const docRevoke = docGrant.data?.id
    ? await api(`/api/consent/${docGrant.data.id}/revoke`, { method: 'POST', token: patientToken })
    : { status: 0 };
  const listAfterDocRevoke = await api(`/api/records?patient_id=${PATIENT_ID}`, { token: doctorToken });
  check(
    'Single-report grant revoked: doctor denied immediately (200 revoke, 403 list)',
    docRevoke.status === 200 && listAfterDocRevoke.status === 403,
    `revoke=${docRevoke.status} list=${listAfterDocRevoke.status}`
  );

  // Consent scope must not be empty
  const emptyGrant = await api('/api/consent/grant', {
    method: 'POST',
    token: patientToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: GRANTEE,
      purpose: 'Empty scope should fail',
      scope_categories: [],
      scope_document_ids: [],
      duration_hours: 1,
    },
  });
  check('Grant with empty scope refused (400)', emptyGrant.status === 400, `HTTP ${emptyGrant.status}`);

  // Consent for another patient's document refused
  const strangerGrant = await api('/api/consent/grant', {
    method: 'POST',
    token: patientToken,
    body: {
      patient_id: PATIENT_ID,
      grantee_email_or_id: GRANTEE,
      purpose: 'Foreign document id should fail',
      scope_categories: [],
      scope_document_ids: ['doc-rec-1'],
      duration_hours: 1,
    },
  });
  check("Grant naming another patient's report refused (400)", strangerGrant.status === 400, `HTTP ${strangerGrant.status}`);

  // 14. Facility separation: hospital admin sees ONLY their own facility
  const hospAdminToken = await login('admin.citycare@demo.swasthya.in', 'hospital_admin');
  const hospOverview = await api('/api/admin/hospital/overview', { token: hospAdminToken });
  const hospBlob = JSON.stringify(hospOverview.data);
  check(
    'Hospital admin overview scoped to own facility (hosp-1 only, no hosp-2/Sahyadri data)',
    hospOverview.status === 200 &&
      hospOverview.data.hospital?.id === 'hosp-1' &&
      hospOverview.data.facility_scoped === true &&
      !hospBlob.includes('hosp-2') &&
      !hospBlob.includes('Sahyadri') &&
      !hospBlob.includes('Metro General'),
    `hospital=${hospOverview.data.hospital?.id} staff=${(hospOverview.data.staff || []).length} uploads=${(hospOverview.data.recent_uploads || []).length}`
  );

  const labAdminToken = await login('lab.metropolis@demo.swasthya.in', 'lab_admin');
  const labOverview = await api('/api/admin/lab/overview', { token: labAdminToken });
  const labBlob = JSON.stringify(labOverview.data);
  check(
    'Lab admin overview scoped to own laboratory (lab-1 only, no Suburban/lab-2 data)',
    labOverview.status === 200 &&
      labOverview.data.lab?.id === 'lab-1' &&
      labOverview.data.facility_scoped === true &&
      !labBlob.includes('lab-2') &&
      !labBlob.includes('Suburban'),
    `lab=${labOverview.data.lab?.id} submissions=${(labOverview.data.submissions || []).length}`
  );

  // 15. OTP consent flow: requester authorization, attempt lockout, and the
  // full send -> verify -> consent-granted roundtrip.
  const otpNoAuth = await api('/api/patients/otp/send', { method: 'POST', body: { patient_id: PATIENT_ID } });
  check('OTP send without auth token refused (401)', otpNoAuth.status === 401, `HTTP ${otpNoAuth.status}`);

  // Kamla (pat-2 owner) is neither the owner nor a caregiver of pat-1.
  const otpForeign = await api('/api/patients/otp/send', {
    method: 'POST',
    token: patientToken,
    body: { patient_id: 'pat-1' },
  });
  check(
    'Unrelated patient cannot request OTP for another patient (403)',
    otpForeign.status === 403,
    `HTTP ${otpForeign.status}`
  );

  const otpSend = await api('/api/patients/otp/send', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID, channel: 'sms', purpose: 'Demo OTP roundtrip test' },
  });
  const demoOtp = otpSend.data?.demo_otp_preview;
  if (otpSend.status === 429) {
    // The per-patient throttle (5 OTPs / 10 min) is already engaged - almost
    // always because a full run completed within the last 10 minutes (a green
    // run deliberately saturates the budget in the throttle probe below).
    // Skip the OTP roundtrip honestly instead of failing; wait ~10 min and
    // re-run for the full flow.
    const why = '429 - per-patient OTP throttle already active (a run in the last ~10 min used the budget); wait ~10 min and re-run';
    skip('Doctor OTP send works in labelled demo mode with masked destination', why);
    skip('Wrong OTP codes are rejected with decreasing attempts_remaining', why);
    skip('After 5 wrong attempts even the correct code is locked out (429)', why);
    skip('Fresh OTP verifies and issues consent (200)', why);
    skip('Doctor lookup shows active consent after OTP verify', why);
    skip('Per-patient OTP throttle engages at 5 OTPs / 10 min (429)', why);
  } else {
  check(
    'Doctor OTP send works in labelled demo mode with masked destination',
    otpSend.status === 200 &&
      otpSend.data.provider_mode === 'demo_mode' &&
      /^\d{6}$/.test(demoOtp || '') &&
      (otpSend.data.masked_destination || '').includes('988') &&
      (otpSend.data.note || '').toLowerCase().includes('demo'),
    `HTTP ${otpSend.status} mode=${otpSend.data?.provider_mode}`
  );

  // Wrong guesses are counted; the code locks after 5 attempts.
  let lastWrong = null;
  for (let i = 0; i < 5; i++) {
    lastWrong = await api('/api/patients/otp/verify', {
      method: 'POST',
      token: doctorToken,
      body: { patient_id: PATIENT_ID, otp_code: '000000', purpose: 'Demo OTP roundtrip test' },
    });
  }
  check(
    'Wrong OTP codes are rejected with decreasing attempts_remaining',
    lastWrong.status === 400 && lastWrong.data.attempts_remaining === 0,
    `HTTP ${lastWrong.status} remaining=${lastWrong.data?.attempts_remaining}`
  );
  const locked = await api('/api/patients/otp/verify', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID, otp_code: demoOtp, purpose: 'Demo OTP roundtrip test' },
  });
  check(
    'After 5 wrong attempts even the correct code is locked out (429)',
    locked.status === 429,
    `HTTP ${locked.status}`
  );

  // Fresh OTP -> correct verify -> consent granted -> lookup authorized.
  const otpSend2 = await api('/api/patients/otp/send', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID, channel: 'sms', purpose: 'Demo OTP roundtrip test' },
  });
  const otpVerify = await api('/api/patients/otp/verify', {
    method: 'POST',
    token: doctorToken,
    body: { patient_id: PATIENT_ID, otp_code: otpSend2.data?.demo_otp_preview, purpose: 'Demo OTP roundtrip test' },
  });
  check(
    'Fresh OTP verifies and issues consent (200)',
    otpSend2.status === 200 && otpVerify.status === 200 && Boolean(otpVerify.data?.consent_id),
    `send=${otpSend2.status} verify=${otpVerify.status}`
  );
  const lookupAfterOtp = await api('/api/patients/lookup', {
    method: 'POST',
    token: doctorToken,
    body: { health_id: 'SW-3P91-K2M8' },
  });
  check(
    'Doctor lookup shows active consent after OTP verify',
    lookupAfterOtp.status === 200 && lookupAfterOtp.data.authorized === true && lookupAfterOtp.data.access_mode === 'active_consent',
    `authorized=${lookupAfterOtp.data?.authorized} mode=${lookupAfterOtp.data?.access_mode}`
  );

  // Per-patient OTP throttle: at most 5 OTPs per patient per 10 minutes.
  // pat-2 already has 2 OTPs in this window; 3 more succeed, the 6th is refused.
  let throttleHit = null;
  for (let i = 0; i < 4; i++) {
    throttleHit = await api('/api/patients/otp/send', {
      method: 'POST',
      token: doctorToken,
      body: { patient_id: PATIENT_ID, channel: 'sms', purpose: 'Throttle probe' },
    });
    if (throttleHit.status === 429) break;
  }
  check(
    'Per-patient OTP throttle engages at 5 OTPs / 10 min (429)',
    throttleHit.status === 429,
    `HTTP ${throttleHit.status}`
  );
  }

  // 16. Dedicated Health-ID SMS endpoint (simulated delivery, honest preview).
  const hidSms = await api(`/api/patients/${PATIENT_ID}/health-id/sms`, { method: 'POST', token: patientToken });
  check(
    'Patient can send own Health ID SMS - simulated with visible message preview',
    hidSms.status === 200 &&
      hidSms.data.provider_mode === 'demo_mode' &&
      (hidSms.data.message_preview || '').includes('SW-3P91-K2M8') &&
      (hidSms.data.note || '').toLowerCase().includes('simulated'),
    `HTTP ${hidSms.status} mode=${hidSms.data?.provider_mode}`
  );
  const hidSmsForeign = await api('/api/patients/pat-1/health-id/sms', { method: 'POST', token: patientToken });
  check(
    'Health ID SMS refused for a patient the requester cannot access (403)',
    hidSmsForeign.status === 403,
    `HTTP ${hidSmsForeign.status}`
  );

  // 17. Dynamic QR identity roundtrip: signed token validates; tampered fails.
  const qrResp = await api(`/api/patients/${PATIENT_ID}/qr`, { token: patientToken });
  const qrLookup = qrResp.data?.qr_payload
    ? await api('/api/patients/lookup', { method: 'POST', token: doctorToken, body: { qr_payload: qrResp.data.qr_payload } })
    : { status: 0, data: {} };
  check(
    'Signed QR payload resolves to the right patient via qr_token verification',
    qrResp.status === 200 &&
      qrLookup.status === 200 &&
      qrLookup.data.verification_method === 'qr_token' &&
      qrLookup.data.patient?.health_id === 'SW-3P91-K2M8',
    `qr=${qrResp.status} lookup=${qrLookup.status} method=${qrLookup.data?.verification_method}`
  );
  const tamperedPayload = JSON.stringify({ v: 1, health_id: 'SW-3P91-K2M8', token: 'tampered.token.value' });
  const tamperedLookup = await api('/api/patients/lookup', {
    method: 'POST',
    token: doctorToken,
    body: { qr_payload: tamperedPayload },
  });
  check(
    'Tampered QR token is rejected (400)',
    tamperedLookup.status === 400,
    `HTTP ${tamperedLookup.status}`
  );
  // An expired (but correctly signed) 5-minute token must also be rejected.
  // Minted with the same secret resolution the server uses.
  const QR_JWT_SECRET = process.env.JWT_SECRET || 'swasthya-dev-jwt-secret-change-in-prod';
  const expiredToken = jwt.sign(
    { typ: 'swasthya_qr_identity', health_id: 'SW-3P91-K2M8', nonce: 'expired-probe' },
    QR_JWT_SECRET,
    { expiresIn: -60 }
  );
  const expiredLookup = await api('/api/patients/lookup', {
    method: 'POST',
    token: doctorToken,
    body: { qr_payload: JSON.stringify({ v: 1, health_id: 'SW-3P91-K2M8', token: expiredToken }) },
  });
  check(
    'Expired QR token is rejected (400)',
    expiredLookup.status === 400,
    `HTTP ${expiredLookup.status}`
  );
  const foreignQr = await api('/api/patients/pat-1/qr', { token: patientToken });
  check(
    'Patient cannot mint a QR for another patient (403)',
    foreignQr.status === 403,
    `HTTP ${foreignQr.status}`
  );

  console.log(`\n===== RESULT: ${passed} passed, ${failed} failed, ${skipped} skipped =====`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Test suite crashed:', err);
  process.exit(1);
});
