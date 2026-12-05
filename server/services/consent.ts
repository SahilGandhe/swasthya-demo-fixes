// Consent for hospitals and insurers. A request names a purpose, the record types wanted and a
// duration. The patient can approve all of it, narrow it, or decline. Approved access ends by
// itself at expires_at. Every step is an append-only consent event (identifiers only, no medical
// content) and also goes into the tamper-evident audit chain.
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db.ts';
import { auditEvent } from './auditChain.ts';

export const CATEGORIES = ['lab_report', 'prescription', 'discharge_summary', 'radiology_dicom', 'consultation_note'] as const;
export const CATEGORY_LABEL: Record<string, string> = {
  lab_report: 'Lab reports', prescription: 'Prescriptions', discharge_summary: 'Discharge summaries',
  radiology_dicom: 'Radiology', consultation_note: 'Consultation notes',
};
export const PURPOSES: Record<string, string> = {
  treatment: 'Treatment or follow-up care',
  second_opinion: 'Second opinion',
  referral: 'Referral to this hospital',
  insurance_claim: 'Insurance claim',
  admission: 'Admission or procedure',
  other: 'Other (see note)',
};
export const DURATIONS = [1, 7, 30, 90] as const;

export const RequestDetailsSchema = z.object({
  purpose: z.enum(Object.keys(PURPOSES) as [string, ...string[]]).default('treatment'),
  purpose_note: z.string().trim().max(300).default(''),
  categories: z.array(z.enum(CATEGORIES)).max(5).default([...CATEGORIES]),
  days: z.number().int().refine((d) => (DURATIONS as readonly number[]).includes(d), 'Duration must be 1, 7, 30 or 90 days.').default(30),
});

export function parseCats(raw: unknown): string[] {
  try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String).filter((c) => (CATEGORIES as readonly string[]).includes(c)) : []; } catch { return []; }
}

export interface ConsentEvent {
  patient_id: string; org_id?: string | null; access_request_id?: string | null; actor_user_id?: string | null;
  actor_role: string; event: string; purpose?: string; detail?: string; ip?: string;
}
export function recordConsentEvent(e: ConsentEvent) {
  db.prepare(`INSERT INTO consent_events (id, ts, patient_id, org_id, access_request_id, actor_user_id, actor_role, event, purpose, detail)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(`ce-${crypto.randomUUID()}`, new Date().toISOString(), e.patient_id, e.org_id ?? null,
    e.access_request_id ?? null, e.actor_user_id ?? null, e.actor_role, e.event, e.purpose ?? '', e.detail ?? '');
  auditEvent({ actor: e.actor_user_id ?? null, action: `CONSENT_${e.event.toUpperCase()}`, subject: e.patient_id, detail: `${e.org_id ?? ''} ${e.purpose ?? ''} ${e.detail ?? ''}`.trim(), ip: e.ip });
}

/** End any approved access whose time is up. Cheap; called before every read that depends on it. */
export function expireDueAccess() {
  const now = new Date().toISOString();
  const due = db.prepare("SELECT id, patient_id, hospital_id, purpose FROM access_requests WHERE status = 'approved' AND expires_at IS NOT NULL AND expires_at <= ?").all(now) as Array<{ id: string; patient_id: string; hospital_id: string; purpose: string }>;
  for (const r of due) {
    const res = db.prepare("UPDATE access_requests SET status = 'revoked', end_reason = 'expired', decided_at = ? WHERE id = ? AND status = 'approved'").run(now, r.id);
    if (res.changes) recordConsentEvent({ patient_id: r.patient_id, org_id: r.hospital_id, access_request_id: r.id, actor_role: 'system', event: 'expired', purpose: r.purpose });
  }
}

export interface ActiveGrant { id: string; categories: string[]; expires_at: string | null; purpose: string }
/** The one place that answers "may this organisation see this patient's records beyond its own uploads?" */
export function activeGrant(orgId: string, patientId: string): ActiveGrant | null {
  expireDueAccess();
  const r = db.prepare("SELECT id, purpose, categories_json, granted_categories_json, expires_at FROM access_requests WHERE hospital_id = ? AND patient_id = ? AND status = 'approved'")
    .get(orgId, patientId) as { id: string; purpose: string; categories_json: string; granted_categories_json: string | null; expires_at: string | null } | undefined;
  if (!r) return null;
  const cats = parseCats(r.granted_categories_json ?? r.categories_json);
  return { id: r.id, purpose: r.purpose, expires_at: r.expires_at, categories: cats.length ? cats : [...CATEGORIES] };
}

/** Log that an organisation looked at a patient's records. One event per actor/patient per minute. */
export function logRecordsViewed(opts: { patientId: string; orgId: string; actorUserId: string; actorRole: string; grant: ActiveGrant; count: number; ip?: string }) {
  const since = new Date(Date.now() - 60_000).toISOString();
  const recent = db.prepare("SELECT 1 FROM consent_events WHERE patient_id = ? AND actor_user_id = ? AND event = 'records_viewed' AND ts > ?").get(opts.patientId, opts.actorUserId, since);
  if (recent) return;
  recordConsentEvent({ patient_id: opts.patientId, org_id: opts.orgId, access_request_id: opts.grant.id, actor_user_id: opts.actorUserId, actor_role: opts.actorRole, event: 'records_viewed', purpose: opts.grant.purpose, detail: `${opts.count} document(s) listed`, ip: opts.ip });
}
