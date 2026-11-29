import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, DATA_DIR } from '../db.ts';

// Placeholder values that must never be accepted as a real signing secret.
const PLACEHOLDER_SECRETS = new Set([
  'swasthya-dev-jwt-secret-change-in-prod',
  'replace-with-strong-random-secret',
  'MY_JWT_SECRET',
]);

/**
 * Session/QR token signing secret.
 * Real deployments MUST set a strong JWT_SECRET env var. For the synthetic
 * demo we no longer ship a published hard-coded fallback (anyone with the
 * source could forge any session with it). Instead a random per-deployment
 * secret is generated on first boot and persisted next to the SQLite data so
 * it survives restarts. Sessions reset when the deployment's filesystem is
 * replaced (e.g. a fresh container), which is acceptable for a demo.
 */
function resolveJwtSecret(): string {
  const fromEnv = (process.env.JWT_SECRET || '').trim();
  if (fromEnv.length >= 32 && !PLACEHOLDER_SECRETS.has(fromEnv)) {
    return fromEnv;
  }
  const secretPath = path.join(DATA_DIR, '.jwt-secret');
  try {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // First boot on this filesystem: generate below.
  }
  const generated = crypto.randomBytes(32).toString('base64');
  fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  console.warn(
    '[security] JWT_SECRET is not configured. Generated a random demo secret at data/.jwt-secret. ' +
      'Set a strong JWT_SECRET environment variable before any real deployment.'
  );
  return generated;
}

const JWT_SECRET = resolveJwtSecret();

export type UserRole = 'patient' | 'doctor' | 'hospital_admin' | 'lab_admin' | 'super_admin';

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  full_name: string;
  role: UserRole;
  preferred_language: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function signSessionToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      full_name: user.full_name,
      // Unique token id so a session can be revoked server-side on logout.
      jti: crypto.randomUUID(),
    },
    JWT_SECRET,
    { expiresIn: '12h', algorithm: 'HS256' }
  );
}

/** Denylist helpers for server-side session revocation (see /api/auth/logout). */
export function revokeToken(decoded: { jti?: string; exp?: number }) {
  if (typeof decoded.jti !== 'string' || typeof decoded.exp !== 'number') return;
  // Sweep rows whose tokens are expired anyway, so the table cannot grow without bound.
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)').run(
    decoded.jti,
    new Date(decoded.exp * 1000).toISOString()
  );
}

export function isTokenRevoked(decoded: { jti?: string }): boolean {
  if (typeof decoded.jti !== 'string') return false;
  return Boolean(db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(decoded.jti));
}

/** Revokes the session presented on this request (Authorization header or session cookie). */
export function revokeRequestSession(req: Request) {
  const header = req.headers.authorization;
  const rawToken = header?.startsWith('Bearer ') ? header.slice(7) : readCookie(req, SESSION_COOKIE);
  if (!rawToken) return;
  try {
    const decoded = jwt.verify(rawToken, JWT_SECRET, { algorithms: ['HS256'] }) as { jti?: string; exp?: number };
    revokeToken(decoded);
  } catch {
    // Already invalid or expired: nothing to revoke.
  }
}

export function signShortLivedToken(payload: Record<string, unknown>, expiresInSeconds = 300): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: expiresInSeconds, algorithm: 'HS256' });
}

export function verifySignedToken<T = Record<string, unknown>>(token: string): T {
  return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as T;
}

export const SESSION_COOKIE = 'swasthya_session';
const CSRF_HEADER_VALUE = 'swasthya-web';

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** True when the browser app (not an API script) is calling: it sends the marker header. */
export function isWebClient(req: Request): boolean {
  return req.headers['x-requested-with'] === CSRF_HEADER_VALUE;
}

/**
 * Stores the session in an httpOnly cookie so page scripts (and any XSS) cannot read it.
 * SameSite=Strict plus the required marker header on state-changing requests covers CSRF.
 * Returns the value to put in the JSON body: the browser app gets a placeholder (the real
 * token never reaches JavaScript); API clients and tests still get the bearer token.
 */
export function startSession(req: Request, res: Response, token: string): string {
  const secure = req.secure || process.env.NODE_ENV === 'production';
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });
  return isWebClient(req) ? 'cookie-session' : token;
}

export function endSession(req: Request, res: Response) {
  const secure = req.secure || process.env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', secure, path: '/' });
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  // Session tokens are accepted from the Authorization header or the httpOnly session cookie,
  // never from the URL query string (that would leak into logs, history and Referer headers).
  let rawToken = header?.startsWith('Bearer ') ? header.slice(7) : null;
  if (!rawToken) {
    const cookieToken = readCookie(req, SESSION_COOKIE);
    if (cookieToken) {
      const safeMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
      if (!safeMethod && !isWebClient(req)) {
        return res.status(403).json({ error: 'Request blocked: missing client marker.' });
      }
      rawToken = cookieToken;
    }
  }

  if (!rawToken) {
    return res.status(401).json({ error: 'Authentication required. Missing bearer token.' });
  }

  try {
    const decoded = jwt.verify(rawToken, JWT_SECRET, { algorithms: ['HS256'] }) as { sub?: string; jti?: string; iat?: number };
    if (typeof decoded.sub !== 'string') throw new Error('not a session token');
    if (isTokenRevoked(decoded)) throw new Error('session revoked');
    const row = db
      .prepare('SELECT id, email, phone, full_name, role, preferred_language, status, sessions_valid_after FROM users WHERE id = ?')
      .get(decoded.sub) as (AuthUser & { status: string; sessions_valid_after: string | null }) | undefined;

    if (!row || row.status !== 'active') {
      return res.status(401).json({ error: 'Invalid or inactive user session.' });
    }

    // "Sign out everywhere" / password change: tokens issued before the cutoff are dead.
    if (row.sessions_valid_after && (decoded.iat ?? 0) * 1000 < Date.parse(row.sessions_valid_after)) {
      return res.status(401).json({ error: 'Session token expired or invalid.' });
    }

    req.user = {
      id: row.id,
      email: row.email,
      phone: row.phone,
      full_name: row.full_name,
      role: row.role,
      preferred_language: row.preferred_language,
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Session token expired or invalid.' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Role '${req.user.role}' is not permitted for this operation.`,
      });
    }
    next();
  };
}

// Simple in-memory fixed-window rate limiter for sensitive endpoints.
// Expired buckets are swept periodically so the map cannot grow without bound.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const rateSweep = setInterval(() => {
  const now = Date.now();
  for (const [k, b] of rateBuckets) if (now > b.resetAt) rateBuckets.delete(k);
}, 60_000);
rateSweep.unref();
export function rateLimit(maxRequests = 40, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
    }
    bucket.count += 1;
    next();
  };
}

// Failed-login throttle per (client IP + account identifier): slows password guessing
// without letting one attacker lock the real user out from other networks.
const loginFailures = new Map<string, { count: number; resetAt: number }>();
const LOGIN_MAX_FAILURES = 8;
const LOGIN_WINDOW_MS = 10 * 60_000;
const loginSweep = setInterval(() => {
  const now = Date.now();
  for (const [k, b] of loginFailures) if (now > b.resetAt) loginFailures.delete(k);
}, 60_000);
loginSweep.unref();
function loginKey(ip: string | undefined, identifier: string) {
  return `${ip ?? 'unknown'}|${identifier.trim().toLowerCase()}`;
}
export function loginThrottled(ip: string | undefined, identifier: string): boolean {
  const b = loginFailures.get(loginKey(ip, identifier));
  return Boolean(b && Date.now() <= b.resetAt && b.count >= LOGIN_MAX_FAILURES);
}
export function recordLoginFailure(ip: string | undefined, identifier: string) {
  const key = loginKey(ip, identifier);
  const now = Date.now();
  const b = loginFailures.get(key);
  if (!b || now > b.resetAt) loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  else b.count += 1;
}
export function clearLoginFailures(ip: string | undefined, identifier: string) {
  loginFailures.delete(loginKey(ip, identifier));
}

export const ALL_CATEGORIES = ['lab_report', 'prescription', 'discharge_summary', 'radiology_dicom', 'consultation_note'];

/** True when the actor's scope covers every record category (self, caregiver, or full-scope consent). */
export function isFullCategoryScope(allowedCategories: string[]): boolean {
  return ALL_CATEGORIES.every((c) => allowedCategories.includes(c));
}

export interface AccessVerificationResult {
  authorized: boolean;
  accessMode: 'self' | 'caregiver' | 'active_consent' | 'emergency_break_glass' | 'facility_upload' | 'denied';
  allowedCategories: string[];
  /** Specific documents the patient granted individually, on top of any category scope. */
  allowedDocumentIds: string[];
  reason?: string;
  consentId?: string;
}

/** A document is visible when its category is consented OR the document itself was specifically granted. */
export function isDocumentAllowed(
  access: Pick<AccessVerificationResult, 'allowedCategories' | 'allowedDocumentIds'>,
  doc: { id: string; category: string }
): boolean {
  return access.allowedCategories.includes(doc.category) || access.allowedDocumentIds.includes(doc.id);
}

/**
 * Backend-enforced patient data access verification.
 * Health ID identifies a patient; it NEVER independently authorizes access.
 */
export function verifyPatientAccess(
  actor: AuthUser,
  patientId: string,
  requiredCategory?: string
): AccessVerificationResult {
  const patient = db.prepare('SELECT id, user_id FROM patients WHERE id = ?').get(patientId) as
    | { id: string; user_id: string }
    | undefined;
  if (!patient) {
    return { authorized: false, accessMode: 'denied', allowedCategories: [], allowedDocumentIds: [], reason: 'Patient not found.' };
  }

  // 1. Patient viewing their own vault
  if (actor.role === 'patient' && patient.user_id === actor.id) {
    return {
      authorized: true,
      accessMode: 'self',
      allowedCategories: [...ALL_CATEGORIES],
      allowedDocumentIds: [],
    };
  }

  // 2. Authorized family/caregiver with active granular permission
  if (actor.role === 'patient') {
    const cg = db
      .prepare(
        `SELECT id, can_view_records FROM caregiver_permissions
         WHERE patient_id = ? AND caregiver_user_id = ? AND status = 'active'`
      )
      .get(patientId, actor.id) as { id: string; can_view_records: number } | undefined;
    if (cg && cg.can_view_records === 1) {
      return {
        authorized: true,
        accessMode: 'caregiver',
        allowedCategories: [...ALL_CATEGORIES],
        allowedDocumentIds: [],
      };
    }
  }

  // 3. Doctor / Hospital Staff / Lab with active unexpired consent
  const nowIso = new Date().toISOString();
  const consent = db
    .prepare(
      `SELECT id, scope_categories_json, scope_document_ids_json, verification_method FROM consent_records
       WHERE patient_id = ? AND grantee_user_id = ? AND status = 'active' AND expires_at > ?
       ORDER BY granted_at DESC LIMIT 1`
    )
    .get(patientId, actor.id, nowIso) as
    | { id: string; scope_categories_json: string; scope_document_ids_json: string | null; verification_method: string }
    | undefined;

  if (consent) {
    const categories = JSON.parse(consent.scope_categories_json) as string[];
    const documentIds = consent.scope_document_ids_json ? (JSON.parse(consent.scope_document_ids_json) as string[]) : [];
    if (requiredCategory && !categories.includes(requiredCategory)) {
      return {
        authorized: false,
        accessMode: 'denied',
        allowedCategories: categories,
        allowedDocumentIds: documentIds,
        reason: `Active consent does not include category '${requiredCategory}'.`,
      };
    }
    const isBreakGlass = consent.verification_method === 'emergency_break_glass';
    return {
      authorized: true,
      accessMode: isBreakGlass ? 'emergency_break_glass' : 'active_consent',
      allowedCategories: categories,
      allowedDocumentIds: documentIds,
      consentId: consent.id,
    };
  }

  return {
    authorized: false,
    accessMode: 'denied',
    allowedCategories: [],
    allowedDocumentIds: [],
    reason: 'No active consent found for this patient. Request QR/OTP verification or documented emergency break-glass access.',
  };
}

/**
 * Consent management (grant / revoke) is a stronger action than read access.
 * Only the patient themselves, or a caregiver explicitly holding
 * can_manage_consent, may change consent. A doctor's active consent is read
 * access only - it never authorizes re-granting, extending or revoking consent.
 */
export function verifyConsentManager(actor: AuthUser, patientId: string): { authorized: boolean; reason?: string } {
  const patient = db.prepare('SELECT id, user_id FROM patients WHERE id = ?').get(patientId) as
    | { id: string; user_id: string }
    | undefined;
  if (!patient) return { authorized: false, reason: 'Patient not found.' };
  if (actor.role === 'patient' && patient.user_id === actor.id) return { authorized: true };
  if (actor.role === 'patient') {
    const cg = db
      .prepare(
        `SELECT can_manage_consent FROM caregiver_permissions
         WHERE patient_id = ? AND caregiver_user_id = ? AND status = 'active'`
      )
      .get(patientId, actor.id) as { can_manage_consent: number } | undefined;
    if (cg && cg.can_manage_consent === 1) return { authorized: true };
    return { authorized: false, reason: 'Caregiver permission does not include consent management.' };
  }
  return {
    authorized: false,
    reason: 'Only the patient or a caregiver with consent-management permission can change consent. Clinical read access does not include consent management.',
  };
}

export function logPatientAccess(params: {
  patientId: string;
  actor: AuthUser;
  facilityName: string;
  action: string;
  purpose: string;
  recordsAccessed: string[];
  isEmergencyBreakGlass?: boolean;
  emergencyReason?: string;
  ipAddress?: string;
}) {
  db.prepare(`
    INSERT INTO access_logs (
      id, patient_id, actor_user_id, actor_name, actor_role, facility_name,
      action, purpose, records_accessed_json, is_emergency_break_glass, emergency_reason, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `log-${crypto.randomUUID()}`,
    params.patientId,
    params.actor.id,
    params.actor.full_name,
    params.actor.role,
    params.facilityName,
    params.action,
    params.purpose,
    JSON.stringify(params.recordsAccessed),
    params.isEmergencyBreakGlass ? 1 : 0,
    params.emergencyReason ?? null,
    params.ipAddress ?? '127.0.0.1',
    new Date().toISOString()
  );
}
