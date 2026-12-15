// One place that issues the public identifiers SWASTHYA prints on cards, PDFs and emails.
// Registration (self sign-up) and front-desk profile creation both used to carry their own copy
// of this generator; they now call in here so the format can never drift apart.
import crypto from 'node:crypto';
import { db } from '../db.ts';

// No 0/O, 1/I: the ID gets read out loud and typed at a hospital desk.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function block(len: number): string {
  return Array.from({ length: len }, () => ALPHABET[crypto.randomInt(0, ALPHABET.length)]).join('');
}

export function newHealthIdCandidate(): string {
  return `SW-${block(4)}-${block(4)}`;
}

export function newHospitalCodeCandidate(): string {
  return `HS-${block(4)}-${block(4)}`;
}

export function newProviderCodeCandidate(): string {
  return `PV-${block(4)}-${block(4)}`;
}

/** Issues the next free Health ID and stores it on the patient. Retries on the (rare) collision. */
export function issuePatientHealthId(patientId: string, now = new Date().toISOString()): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = newHealthIdCandidate();
    const taken = db.prepare('SELECT 1 AS x FROM patient_health_ids WHERE health_id = ?').get(candidate);
    if (taken) continue;
    db.prepare(`
      INSERT INTO patient_health_ids (id, patient_id, health_id, qr_token_secret, status, issued_at)
      VALUES (?, ?, ?, ?, 'active', ?)
    `).run(`hid-${crypto.randomUUID()}`, patientId, candidate, crypto.randomBytes(16).toString('hex'), now);
    return candidate;
  }
  throw new Error('could not allocate a unique Health ID');
}

/** The human-readable Hospital ID shown in emails and the registration PDF. */
export function issueHospitalCode(hospitalId: string): string {
  const existing = db.prepare('SELECT hospital_code FROM hospitals WHERE id = ?').get(hospitalId) as { hospital_code: string | null } | undefined;
  if (existing?.hospital_code) return existing.hospital_code;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = newHospitalCodeCandidate();
    const taken = db.prepare('SELECT 1 AS x FROM hospitals WHERE hospital_code = ?').get(candidate);
    if (taken) continue;
    db.prepare('UPDATE hospitals SET hospital_code = ? WHERE id = ?').run(candidate, hospitalId);
    return candidate;
  }
  throw new Error('could not allocate a unique Hospital ID');
}

export function activeHealthIdFor(patientId: string): string | null {
  const row = db.prepare("SELECT health_id FROM patient_health_ids WHERE patient_id = ? AND status = 'active'").get(patientId) as { health_id: string } | undefined;
  return row?.health_id ?? null;
}
