import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.ts';
import { requireAuth, requireRole, verifyPatientAccess, type AuthedRequest } from '../middleware/auth.ts';
import { generateDoctorClinicalSummary, generatePatientCompanionSummary } from '../services/geminiAgentService.ts';

const router = Router();

/** AI summaries send record text to an external model, so the patient must have opted in first. */
function aiConsentGiven(patientId: string): boolean {
  const r = db.prepare('SELECT ai_consent_at FROM patients WHERE id = ?').get(patientId) as { ai_consent_at: string | null } | undefined;
  return !!r?.ai_consent_at;
}
const CONSENT_MSG = 'The patient has not turned on AI summaries. They can allow it under Account security, AI consent.';

// Authorization/validation errors thrown by the service carry a 4xx status and a safe message.
// Anything else (SDK/network/internal) is logged server-side and returned as a generic message.
function sendAiError(res: import('express').Response, err: unknown, fallback: string) {
  const status = (err as { status?: number })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500 && err instanceof Error) {
    return res.status(status).json({ error: err.message });
  }
  console.error('[ai] request failed:', err instanceof Error ? err.name : 'unknown error');
  return res.status(500).json({ error: fallback });
}

router.post(
  '/doctor-summary',
  requireAuth,
  requireRole('doctor', 'hospital_admin'),
  async (req: AuthedRequest, res) => {
    const schema = z.object({
      patient_id: z.string(),
      document_ids: z.array(z.string().max(100)).max(100).optional(),
      purpose: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'patient_id is required.' });

    if (!aiConsentGiven(parsed.data.patient_id)) return res.status(428).json({ error: CONSENT_MSG, code: 'ai_consent_required' });
    try {
      const result = await generateDoctorClinicalSummary({
        actor: req.user!,
        patientId: parsed.data.patient_id,
        documentIds: parsed.data.document_ids,
        purpose: parsed.data.purpose,
      });
      res.json(result);
    } catch (err: unknown) {
      sendAiError(res, err, 'Failed to generate clinical summary.');
    }
  }
);

router.post('/patient-companion', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    patient_id: z.string(),
    // Language code is placed into the AI prompt, so only a plain BCP-47-style code is accepted.
    language: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/).catch('en').default('en'),
    document_ids: z.array(z.string().max(100)).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'patient_id is required.' });

  if (!aiConsentGiven(parsed.data.patient_id)) return res.status(428).json({ error: 'Turn on AI summaries first. Your records are only sent to the AI service after you agree.', code: 'ai_consent_required' });
  try {
    const result = await generatePatientCompanionSummary({
      actor: req.user!,
      patientId: parsed.data.patient_id,
      language: parsed.data.language,
      documentIds: parsed.data.document_ids,
    });
    res.json(result);
  } catch (err: unknown) {
    sendAiError(res, err, 'Failed to generate plain-language explanation.');
  }
});

router.post('/feedback', requireAuth, requireRole('doctor', 'hospital_admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    ai_summary_id: z.string(),
    accuracy_rating: z.enum(['accurate', 'needs_correction', 'flagged_conflict']),
    correction_notes: z.string().min(2),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide rating and correction notes.' });

  const feedback = {
    reviewer_id: req.user!.id,
    reviewer_name: req.user!.full_name,
    accuracy_rating: parsed.data.accuracy_rating,
    correction_notes: parsed.data.correction_notes,
    reviewed_at: new Date().toISOString(),
  };

  db.prepare('UPDATE ai_summaries SET reviewer_feedback_json = ? WHERE id = ?').run(
    JSON.stringify(feedback),
    parsed.data.ai_summary_id
  );

  res.json({ saved: true, feedback });
});

router.get('/history', requireAuth, (req: AuthedRequest, res) => {
  const patientId = String(req.query.patient_id || '');
  if (!patientId) return res.status(400).json({ error: 'patient_id is required.' });

  const access = verifyPatientAccess(req.user!, patientId);
  if (!access.authorized) return res.status(403).json({ error: access.reason });

  const rows = db
    .prepare(
      `SELECT id, summary_type, language, model_name, prompt_version, validation_status, latency_ms, token_usage_json, estimated_cost_usd, reviewer_feedback_json, created_at
       FROM ai_summaries WHERE patient_id = ? ORDER BY created_at DESC LIMIT 20`
    )
    .all(patientId);

  res.json({ summaries: rows });
});

export default router;
