import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

// Medical data directories are private to the server process (owner-only permissions).
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 });
try {
  fs.chmodSync(DATA_DIR, 0o700);
  fs.chmodSync(UPLOADS_DIR, 0o700);
} catch {
  // Some mounted volumes do not allow chmod; the directories are still outside the web root.
}

export const DB_PATH = path.join(DATA_DIR, 'swasthya.db');
export const UPLOAD_ROOT = UPLOADS_DIR;

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
// Wait briefly instead of failing with SQLITE_BUSY when two requests write at the same moment.
db.exec('PRAGMA busy_timeout = 5000;');
try {
  fs.chmodSync(DB_PATH, 0o600);
} catch {
  // ignore
}

export function runMigrations() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      phone TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('patient','hospital','insurer','super_admin')),
      preferred_language TEXT NOT NULL DEFAULT 'en',
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      is_verified INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      hospital_id TEXT REFERENCES hospitals(id)
    );





    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_of_birth TEXT NOT NULL,
      gender TEXT NOT NULL,
      blood_group TEXT NOT NULL,
      has_smartphone INTEGER NOT NULL DEFAULT 1,
      emergency_contact_name TEXT,
      emergency_contact_phone TEXT,
      jurisdiction TEXT NOT NULL DEFAULT 'IN',
      created_at TEXT NOT NULL,
      govt_id_type TEXT CHECK(govt_id_type IN ('aadhaar','pan')),
      govt_id_last4 TEXT,
      govt_id_hash TEXT UNIQUE,
      created_by TEXT NOT NULL DEFAULT 'self',
      consent_confirmed_at TEXT,
      claimed INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS patient_health_ids (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      health_id TEXT UNIQUE NOT NULL,
      qr_token_secret TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      issued_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_health_id_lookup ON patient_health_ids(health_id);

    CREATE TABLE IF NOT EXISTS patient_profiles (
      id TEXT PRIMARY KEY,
      patient_id TEXT UNIQUE NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      chronic_conditions_json TEXT NOT NULL DEFAULT '[]',
      allergies_json TEXT NOT NULL DEFAULT '[]',
      baseline_notes TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS access_requests (
      id TEXT PRIMARY KEY,
      hospital_id TEXT NOT NULL REFERENCES hospitals(id),
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      requested_by_user_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied','revoked')),
      created_at TEXT NOT NULL,
      decided_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_access_requests_open ON access_requests(hospital_id, patient_id) WHERE status IN ('pending','approved');

        CREATE TABLE IF NOT EXISTS medical_documents (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      uploaded_by_user_id TEXT NOT NULL REFERENCES users(id),
      source_hospital_id TEXT,
      source_lab_id TEXT,
      facility_name TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('lab_report','prescription','discharge_summary','radiology_dicom','consultation_note')),
      document_date TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      raw_extracted_text TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      verification_status TEXT NOT NULL DEFAULT 'verified',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_med_docs_patient ON medical_documents(patient_id, document_date);
    CREATE INDEX IF NOT EXISTS idx_med_docs_hash ON medical_documents(patient_id, sha256_hash);

    CREATE TABLE IF NOT EXISTS medical_records (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES medical_documents(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      record_type TEXT NOT NULL,
      summary_headline TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      clinician_name TEXT NOT NULL,
      facility_name TEXT NOT NULL,
      provenance_status TEXT NOT NULL DEFAULT 'verified'
    );

    CREATE TABLE IF NOT EXISTS clinical_observations (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES medical_documents(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      test_name TEXT NOT NULL,
      canonical_code TEXT NOT NULL,
      value_numeric REAL,
      value_text TEXT NOT NULL,
      unit TEXT NOT NULL,
      ref_low REAL,
      ref_high REAL,
      methodology TEXT NOT NULL,
      lab_name TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      is_abnormal INTEGER NOT NULL DEFAULT 0,
      flag TEXT NOT NULL DEFAULT 'normal'
    );
    CREATE INDEX IF NOT EXISTS idx_obs_patient_code ON clinical_observations(patient_id, canonical_code, observed_at);

    CREATE TABLE IF NOT EXISTS diagnoses (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      document_id TEXT REFERENCES medical_documents(id),
      icd_code TEXT NOT NULL,
      condition_name TEXT NOT NULL,
      diagnosed_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      clinician_name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medications (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      document_id TEXT REFERENCES medical_documents(id),
      drug_name TEXT NOT NULL,
      dose TEXT NOT NULL,
      route TEXT NOT NULL,
      frequency TEXT NOT NULL,
      duration TEXT NOT NULL,
      prescribed_by TEXT NOT NULL,
      started_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );





    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL
    );









    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      admin_notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

  `);

  // Indexes for lookups that run on every request or dashboard load (no schema/data change).
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_diagnoses_patient ON diagnoses(patient_id);
    CREATE INDEX IF NOT EXISTS idx_medications_patient ON medications(patient_id);
  `);

  // Column adds for the refocus model (idempotent: SQLite errors on duplicates, so guard each).
  const colsOf = (t: string) => new Set((db.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string }>).map((c) => c.name));
  const addCol = (t: string, name: string, ddl: string) => {
    if (!colsOf(t).has(name)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${ddl}`);
  };
  addCol('users', 'hospital_id', 'hospital_id TEXT REFERENCES hospitals(id)');
  addCol('patients', 'govt_id_type', "govt_id_type TEXT CHECK(govt_id_type IN ('aadhaar','pan'))");
  addCol('patients', 'govt_id_last4', 'govt_id_last4 TEXT');
  addCol('patients', 'govt_id_hash', 'govt_id_hash TEXT');
  addCol('patients', 'created_by', "created_by TEXT NOT NULL DEFAULT 'self'");
  addCol('patients', 'consent_confirmed_at', 'consent_confirmed_at TEXT');
  addCol('hospitals', 'org_type', "org_type TEXT NOT NULL DEFAULT 'hospital'");
  addCol('patients', 'profile_status', "profile_status TEXT NOT NULL DEFAULT 'approved'");
  addCol('patients', 'profile_requested_at', 'profile_requested_at TEXT');
  addCol('patients', 'profile_reviewed_at', 'profile_reviewed_at TEXT');
  addCol('medical_documents', 'compressed', 'compressed INTEGER NOT NULL DEFAULT 0');
  addCol('medical_documents', 'compress_checked', 'compress_checked INTEGER NOT NULL DEFAULT 0');
  addCol('medical_documents', 'stored_bytes', 'stored_bytes INTEGER');
  addCol('medical_documents', 'last_accessed_at', 'last_accessed_at TEXT');
  addCol('patients', 'claimed', 'claimed INTEGER NOT NULL DEFAULT 1');

  // Older databases have a users CHECK that rejects the hospital role. Rebuild the table when so,
  // preserving every column older migrations added (built from PRAGMA table_info, never a fixed list).
  const usersSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get() as { sql: string }).sql;
  if (!usersSql.includes("'insurer'")) {
    const colDefs = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string; type: string; notnull: number; dflt_value: string | null; pk: number }>)
      .filter((c) => c.name !== 'hospital_id')
      .map((c) => {
        if (c.name === 'role') return "role TEXT NOT NULL CHECK(role IN ('patient','hospital','insurer','super_admin'))";
        const unique = c.name === 'email' || c.name === 'phone' ? ' UNIQUE' : '';
        const dflt = c.dflt_value !== null ? ` DEFAULT ${c.dflt_value}` : '';
        return `${c.name} ${c.type || 'TEXT'}${c.pk ? ' PRIMARY KEY' : ''}${unique}${c.notnull && !c.pk ? ' NOT NULL' : ''}${dflt}`;
      });
    colDefs.push('hospital_id TEXT REFERENCES hospitals(id)');
    // Keep hospital_id in the data copy when the old table already has it (a v1-migrated DB),
    // otherwise hospital/insurer staff lose their organisation link on the rebuild.
    const keepCols = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name);
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec(`CREATE TABLE users_new (${colDefs.join(', ')})`);
      db.exec(`INSERT INTO users_new (${keepCols.join(',')}) SELECT ${keepCols.join(',')} FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_new RENAME TO users');
      const bad = db.prepare('PRAGMA foreign_key_check').all();
      if (bad.length) throw new Error('users table rebuild left broken references');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }

}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * The administrator account comes from the environment: ADMIN_BOOTSTRAP_EMAIL and
 * ADMIN_BOOTSTRAP_PASSWORD (12+ characters). If they are not set, no administrator is created
 * (production) or a local-only account with a random password is created and the password is
 * printed once to the server log (development).
 */
function seedAdminFromEnv(now: string) {
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  let password = (process.env.ADMIN_BOOTSTRAP_PASSWORD || '').trim();
  if (!email || password.length < 12) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[admin] ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD not set (12+ chars). No administrator account was created.');
      return;
    }
    password = crypto.randomBytes(12).toString('base64url');
    console.warn(`[admin] Development administrator: admin@swasthya.local / ${password}  (shown once)`);
    insertAdmin('admin@swasthya.local', password, now);
    return;
  }
  insertAdmin(email, password, now);
}

function insertAdmin(email: string, password: string, now: string) {
  db.prepare(`INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at)
              VALUES ('usr-admin-1', ?, NULL, ?, 'Administrator', 'super_admin', 'en', 0, 1, 'active', ?)`)
    .run(email, bcrypt.hashSync(password, 12), now);
}

// Synthetic demo hospital for the hospital desk. Added only where the demo patients exist (never on real-data
// deployments) and only once, so it also appears on a database that was seeded before hospitals existed.
function ensureDemoHospital() {
  if (process.env.SEED_DEMO_DATA === 'off') return;
  const demoPatient = db.prepare("SELECT id FROM users WHERE email = 'aarav.sharma@demo.swasthya.in'").get();
  if (!demoPatient) return;
  // Heal demo staff whose hospital_id was nulled by a users-table rebuild on an already-migrated DB.
  db.prepare("UPDATE users SET hospital_id = 'hos-demo-1' WHERE id = 'usr-hospital-1' AND hospital_id IS NULL").run();
  db.prepare("UPDATE users SET hospital_id = 'ins-demo-1' WHERE id = 'usr-insurer-1' AND hospital_id IS NULL").run();
  if (db.prepare("SELECT id FROM hospitals WHERE id = 'ins-demo-1'").get()) return;
  const now = new Date().toISOString();
  db.prepare("INSERT OR IGNORE INTO hospitals (id, name, city, status, created_at) VALUES ('hos-demo-1', 'CityCare Hospital (demo)', 'Bhopal', 'active', ?)").run(now);
  db.prepare("INSERT OR IGNORE INTO hospitals (id, name, city, status, created_at, org_type) VALUES ('ins-demo-1', 'Sample Health Insurance (demo)', 'Mumbai', 'active', ?, 'insurer')").run(now);
  db.prepare(`INSERT OR IGNORE INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at, hospital_id)
    VALUES ('usr-insurer-1', 'claims@insurer.demo.swasthya.in', NULL, ?, 'Claims Desk', 'insurer', 'en', 0, 1, 'active', ?, 'ins-demo-1')`).run(bcrypt.hashSync('Swasthya@2026', 10), now);
  db.prepare(`INSERT OR IGNORE INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at, hospital_id)
    VALUES ('usr-hospital-1', 'desk@citycare.demo.swasthya.in', NULL, ?, 'Front Desk', 'hospital', 'en', 0, 1, 'active', ?, 'hos-demo-1')`).run(bcrypt.hashSync('Swasthya@2026', 10), now);
}

export function seedDatabaseIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (countRow.c > 0) { ensureDemoHospital(); return; }
  // SEED_DEMO_DATA=off: start empty (only the administrator from the environment). Use this for real data.
  if (process.env.SEED_DEMO_DATA === 'off') { seedAdminFromEnv(new Date().toISOString()); return; }

  const now = new Date().toISOString();
  const demoPassHash = bcrypt.hashSync('Swasthya@2026', 10);

  // 1. Users: two synthetic demo patients plus the administrator from environment settings
  const insertUser = db.prepare(`
    INSERT INTO users (id, email, phone, password_hash, full_name, role, preferred_language, mfa_enabled, is_verified, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `);

  insertUser.run('usr-patient-1', 'aarav.sharma@demo.swasthya.in', '+919820112233', demoPassHash, 'Aarav Sharma', 'patient', 'en', 0, 1, now);
  insertUser.run('usr-patient-2', 'kamla.devi@demo.swasthya.in', '+919415009988', demoPassHash, 'Kamla Devi', 'patient', 'en', 0, 1, now);
  seedAdminFromEnv(now);
  ensureDemoHospital();

  // 4. Patients & Health IDs
  db.prepare(`
    INSERT INTO patients (id, user_id, date_of_birth, gender, blood_group, has_smartphone, emergency_contact_name, emergency_contact_phone, jurisdiction, created_at)
    VALUES ('pat-1', 'usr-patient-1', '1982-06-14', 'Male', 'B+', 1, 'Priya Sharma (Spouse)', '+919820112299', 'IN', ?)
  `).run(now);
  db.prepare(`
    INSERT INTO patients (id, user_id, date_of_birth, gender, blood_group, has_smartphone, emergency_contact_name, emergency_contact_phone, jurisdiction, created_at)
    VALUES ('pat-2', 'usr-patient-2', '1954-11-02', 'Female', 'O+', 0, 'Aarav Sharma (Son)', '+919820112233', 'IN', ?)
  `).run(now);

  db.prepare(`
    INSERT INTO patient_health_ids (id, patient_id, health_id, qr_token_secret, status, issued_at)
    VALUES ('hid-1', 'pat-1', 'SW-8K29-X7P4', ?, 'active', ?)
  `).run(crypto.randomBytes(16).toString('hex'), now);

  db.prepare(`
    INSERT INTO patient_health_ids (id, patient_id, health_id, qr_token_secret, status, issued_at)
    VALUES ('hid-2', 'pat-2', 'SW-3P91-K2M8', ?, 'active', ?)
  `).run(crypto.randomBytes(16).toString('hex'), now);

  // 5. Patient Clinical Profiles
  db.prepare(`
    INSERT INTO patient_profiles (id, patient_id, chronic_conditions_json, allergies_json, baseline_notes, updated_at)
    VALUES ('prof-1', 'pat-1', ?, ?, ?, ?)
  `).run(
    JSON.stringify(['Type 2 Diabetes Mellitus (diagnosed 2021)', 'Essential Hypertension (controlled)', 'Dyslipidemia']),
    JSON.stringify(['Penicillin (maculopapular rash, documented 2019)', 'Sulfa drugs (mild urticaria)']),
    'Non-smoker. Prior laparoscopic appendectomy in 2014.',
    now
  );

  db.prepare(`
    INSERT INTO patient_profiles (id, patient_id, chronic_conditions_json, allergies_json, baseline_notes, updated_at)
    VALUES ('prof-2', 'pat-2', ?, ?, ?, ?)
  `).run(
    JSON.stringify(['Osteoarthritis (bilateral knee)', 'Hypothyroidism']),
    JSON.stringify(['No known drug allergies documented']),
    'Uses basic keypad mobile phone; SMS Health ID and printed QR card active.',
    now
  );

  // 6. Medical Documents (Synthetic longitudinal dataset across Hospital A, Hospital B, Lab 1, Lab 2)
  const docs = [
    {
      id: 'doc-rec-1',
      patient_id: 'pat-1',
      uploaded_by: 'usr-patient-1',
      hosp_id: null,
      lab_id: null,
      facility: 'Suburban Clinical Pathology Network (Demo)',
      title: 'Comprehensive Metabolic & Glycemic Panel — May 2025',
      category: 'lab_report',
      date: '2025-05-12',
      pages: 2,
      text: `FACILITY: Suburban Clinical Pathology Network (Demo) | DATE: 2025-05-12 | PAGE 1 of 2
PATIENT: Aarav Sharma (Health ID: SW-8K29-X7P4) | METHOD: HPLC & Enzymatic Hexokinase
TEST RESULTS:
- HbA1c (Glycated Hemoglobin): 7.9 % [Reference: 4.0 - 5.6 %] FLAG: HIGH (HPLC method)
- Fasting Plasma Glucose: 146 mg/dL [Reference: 70 - 99 mg/dL] FLAG: HIGH
- LDL Cholesterol (Direct): 138 mg/dL [Reference: < 100 mg/dL] FLAG: HIGH
- Serum Creatinine: 1.02 mg/dL [Reference: 0.70 - 1.30 mg/dL] FLAG: NORMAL
- Hemoglobin: 14.1 g/dL [Reference: 13.5 - 17.5 g/dL] FLAG: NORMAL
PAGE 2: Sample collected fasting 08:15 AM. Verified by Dr. S. Kulkarni, MD Pathology.`
    },
    {
      id: 'doc-rec-2',
      patient_id: 'pat-1',
      uploaded_by: 'usr-patient-1',
      hosp_id: null,
      lab_id: null,
      facility: 'Sahyadri Heart & Metabolic Institute (Demo)',
      title: 'Cardiometabolic Consultation & Prescription',
      category: 'prescription',
      date: '2025-05-18',
      pages: 1,
      text: `FACILITY: Sahyadri Heart & Metabolic Institute (Demo) | DATE: 2025-05-18 | PAGE 1 of 1
CLINICIAN: Dr. Rajesh Deshpande, MD Cardiology
CHIEF COMPLAINT: Routine glycemic & blood pressure review; mild evening fatigue.
ALLERGIES NOTED: Penicillin (rash), Sulfa drugs.
DIAGNOSES: Type 2 Diabetes Mellitus (E11.9), Essential Hypertension (I10), Dyslipidemia (E78.5).
DOCUMENTED MEDICATIONS:
1. Metformin SR 500 mg — Oral — Once daily after dinner — Continue 90 days
2. Telmisartan 40 mg — Oral — Once daily in the morning — Continue 90 days
3. Atorvastatin 10 mg — Oral — Once daily at bedtime — Continue 90 days
CLINICIAN INSTRUCTIONS: 30 minutes brisk walk daily, limit refined carbohydrates, repeat HbA1c and Lipid Profile in 6 months.`
    },
    {
      id: 'doc-rec-3',
      patient_id: 'pat-1',
      uploaded_by: 'usr-patient-1',
      hosp_id: null,
      lab_id: null,
      facility: 'MetroPath Diagnostics & Reference Lab (Demo)',
      title: '6-Month Follow-Up Glycemic, Lipid & Renal Panel — Nov 2025',
      category: 'lab_report',
      date: '2025-11-10',
      pages: 2,
      text: `FACILITY: MetroPath Diagnostics & Reference Lab (Demo) | DATE: 2025-11-10 | PAGE 1 of 2
PATIENT: Aarav Sharma (Health ID: SW-8K29-X7P4) | METHOD: HPLC (NGSP certified) & Enzymatic
TEST RESULTS:
- HbA1c (Glycated Hemoglobin): 7.1 % [Reference: 4.0 - 5.6 %] FLAG: BORDERLINE HIGH (Improved from 7.9%)
- Fasting Plasma Glucose: 124 mg/dL [Reference: 70 - 99 mg/dL] FLAG: HIGH
- LDL Cholesterol (Direct): 112 mg/dL [Reference: < 100 mg/dL] FLAG: BORDERLINE HIGH
- Serum Creatinine: 0.98 mg/dL [Reference: 0.70 - 1.30 mg/dL] FLAG: NORMAL
- Hemoglobin: 14.3 g/dL [Reference: 13.5 - 17.5 g/dL] FLAG: NORMAL
PAGE 2: Fasting venous sample. Verified by Dr. Ananya Iyer, MD Pathology.`
    },
    {
      id: 'doc-rec-4',
      patient_id: 'pat-1',
      uploaded_by: 'usr-patient-1',
      hosp_id: null,
      lab_id: null,
      facility: 'City Care Multi-Specialty Hospital (Demo)',
      title: 'Day-Care Emergency Observation & Discharge Summary',
      category: 'discharge_summary',
      date: '2026-04-22',
      pages: 3,
      text: `FACILITY: City Care Multi-Specialty Hospital (Demo) | DATE: 2026-04-22 | PAGE 1 of 3
SUMMARY: Admitted to Day-Care Observation for acute viral gastroenteritis and mild dehydration.
VITALS AT DISCHARGE: BP 126/78 mmHg, HR 76 bpm, Afebrile, SpO2 99% RA.
INVESTIGATIONS: Serum Creatinine transient mild elevation 1.18 mg/dL (resolved post IV hydration). Electrolytes normal.
PAGE 2: DISCHARGE MEDICATIONS:
1. Metformin SR 500 mg — Oral — Once daily after dinner — Resume after 48 hours of normal oral intake
2. Telmisartan 40 mg — Oral — Once daily morning — Continue
3. Atorvastatin 10 mg — Oral — Once daily at bedtime — Continue
4. Oral Rehydration Salts (ORS) — Oral — 1 sachet in 1L water over 24 hours — For 3 days
PAGE 3: RED FLAG INSTRUCTIONS: Return immediately if persistent vomiting, dizziness, or inability to keep fluids down.`
    },
    {
      id: 'doc-rec-5',
      patient_id: 'pat-1',
      uploaded_by: 'usr-patient-1',
      hosp_id: null,
      lab_id: null,
      facility: 'MetroPath Diagnostics & Reference Lab (Demo)',
      title: 'Annual Preventive Cardiometabolic & Renal Panel — Nov 2026',
      category: 'lab_report',
      date: '2026-11-11',
      pages: 2,
      text: `FACILITY: MetroPath Diagnostics & Reference Lab (Demo) | DATE: 2026-11-11 | PAGE 1 of 2
PATIENT: Aarav Sharma (Health ID: SW-8K29-X7P4) | METHOD: HPLC (NGSP certified) & Enzymatic
TEST RESULTS:
- HbA1c (Glycated Hemoglobin): 6.6 % [Reference: 4.0 - 5.6 %] FLAG: MILDLY ELEVATED (Target <7.0% achieved)
- Fasting Plasma Glucose: 108 mg/dL [Reference: 70 - 99 mg/dL] FLAG: BORDERLINE HIGH
- LDL Cholesterol (Direct): 94 mg/dL [Reference: < 100 mg/dL] FLAG: NORMAL
- Serum Creatinine: 0.96 mg/dL [Reference: 0.70 - 1.30 mg/dL] FLAG: NORMAL
- Hemoglobin: 14.4 g/dL [Reference: 13.5 - 17.5 g/dL] FLAG: NORMAL
- Vitamin D (25-OH): 19.4 ng/mL [Reference: 30.0 - 100.0 ng/mL] FLAG: LOW (Deficient)
PAGE 2: Verified by Dr. Ananya Iyer, MD Pathology. Note: Recent HbA1c performed 4 days ago.`
    },
    {
      id: 'doc-rec-6',
      patient_id: 'pat-2',
      uploaded_by: 'usr-patient-1',
      hosp_id: null,
      lab_id: null,
      facility: 'City Care Multi-Specialty Hospital (Demo)',
      title: 'Thyroid & Knee Orthopedic Follow-Up Note',
      category: 'consultation_note',
      date: '2026-10-05',
      pages: 1,
      text: `FACILITY: City Care Multi-Specialty Hospital (Demo) | DATE: 2026-10-05 | PAGE 1 of 1
PATIENT: Kamla Devi (Health ID: SW-3P91-K2M8) | ASSISTED ACCESS: Keypad Phone / Caregiver Aarav Sharma
TESTS: TSH 3.4 mIU/L [0.4 - 4.2 mIU/L] NORMAL.
MEDICATIONS: Levothyroxine 50 mcg — Oral — Once daily empty stomach morning — Ongoing.`
    }
  ];

  const insertDoc = db.prepare(`
    INSERT INTO medical_documents (id, patient_id, uploaded_by_user_id, source_hospital_id, source_lab_id, facility_name, title, category, document_date, mime_type, file_size_bytes, sha256_hash, storage_path, raw_extracted_text, page_count, verification_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'text/plain', ?, ?, ?, ?, ?, 'verified', ?)
  `);
  const insertRec = db.prepare(`
    INSERT INTO medical_records (id, document_id, patient_id, record_type, summary_headline, recorded_at, clinician_name, facility_name, provenance_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'verified')
  `);

  for (const d of docs) {
    const relPath = path.join(UPLOADS_DIR, `${d.id}.txt`);
    fs.writeFileSync(relPath, d.text, 'utf8');
    insertDoc.run(
      d.id,
      d.patient_id,
      d.uploaded_by,
      d.hosp_id,
      d.lab_id,
      d.facility,
      d.title,
      d.category,
      d.date,
      Buffer.byteLength(d.text, 'utf8'),
      sha256(d.text),
      relPath,
      d.text,
      d.pages,
      now
    );
    insertRec.run(`rec-${d.id}`, d.id, d.patient_id, d.category, d.title, d.date, d.lab_id ? 'Pathology Sign-off' : 'Attending Clinician', d.facility);
  }

  // 7. Structured Clinical Observations (for Old vs New Report Comparison + Recharts + Repetition Guardrail)
  const obsList = [
    ['obs-1', 'doc-rec-1', 'pat-1', 'HbA1c (Glycated Hemoglobin)', 'HBA1C', 7.9, '7.9', '%', 4.0, 5.6, 'HPLC', 'Suburban Clinical Pathology Network (Demo)', '2025-05-12', 1, 'high'],
    ['obs-2', 'doc-rec-3', 'pat-1', 'HbA1c (Glycated Hemoglobin)', 'HBA1C', 7.1, '7.1', '%', 4.0, 5.6, 'HPLC', 'MetroPath Diagnostics & Reference Lab (Demo)', '2025-11-10', 1, 'high'],
    ['obs-3', 'doc-rec-5', 'pat-1', 'HbA1c (Glycated Hemoglobin)', 'HBA1C', 6.6, '6.6', '%', 4.0, 5.6, 'HPLC', 'MetroPath Diagnostics & Reference Lab (Demo)', '2026-11-11', 1, 'high'],

    ['obs-4', 'doc-rec-1', 'pat-1', 'Fasting Plasma Glucose', 'FPG', 146, '146', 'mg/dL', 70, 99, 'Hexokinase', 'Suburban Clinical Pathology Network (Demo)', '2025-05-12', 1, 'high'],
    ['obs-5', 'doc-rec-3', 'pat-1', 'Fasting Plasma Glucose', 'FPG', 124, '124', 'mg/dL', 70, 99, 'Hexokinase', 'MetroPath Diagnostics & Reference Lab (Demo)', '2025-11-10', 1, 'high'],
    ['obs-6', 'doc-rec-5', 'pat-1', 'Fasting Plasma Glucose', 'FPG', 108, '108', 'mg/dL', 70, 99, 'Hexokinase', 'MetroPath Diagnostics & Reference Lab (Demo)', '2026-11-11', 1, 'high'],

    ['obs-7', 'doc-rec-1', 'pat-1', 'LDL Cholesterol (Direct)', 'LDL_C', 138, '138', 'mg/dL', 0, 100, 'Direct Enzymatic', 'Suburban Clinical Pathology Network (Demo)', '2025-05-12', 1, 'high'],
    ['obs-8', 'doc-rec-3', 'pat-1', 'LDL Cholesterol (Direct)', 'LDL_C', 112, '112', 'mg/dL', 0, 100, 'Direct Enzymatic', 'MetroPath Diagnostics & Reference Lab (Demo)', '2025-11-10', 1, 'high'],
    ['obs-9', 'doc-rec-5', 'pat-1', 'LDL Cholesterol (Direct)', 'LDL_C', 94, '94', 'mg/dL', 0, 100, 'Direct Enzymatic', 'MetroPath Diagnostics & Reference Lab (Demo)', '2026-11-11', 0, 'normal'],

    ['obs-10', 'doc-rec-1', 'pat-1', 'Serum Creatinine', 'CREATININE', 1.02, '1.02', 'mg/dL', 0.7, 1.3, 'Jaffe Kinetic', 'Suburban Clinical Pathology Network (Demo)', '2025-05-12', 0, 'normal'],
    ['obs-11', 'doc-rec-3', 'pat-1', 'Serum Creatinine', 'CREATININE', 0.98, '0.98', 'mg/dL', 0.7, 1.3, 'Enzymatic', 'MetroPath Diagnostics & Reference Lab (Demo)', '2025-11-10', 0, 'normal'],
    ['obs-12', 'doc-rec-5', 'pat-1', 'Serum Creatinine', 'CREATININE', 0.96, '0.96', 'mg/dL', 0.7, 1.3, 'Enzymatic', 'MetroPath Diagnostics & Reference Lab (Demo)', '2026-11-11', 0, 'normal'],

    ['obs-13', 'doc-rec-5', 'pat-1', 'Vitamin D (25-OH)', 'VIT_D', 19.4, '19.4', 'ng/mL', 30, 100, 'CLIA', 'MetroPath Diagnostics & Reference Lab (Demo)', '2026-11-11', 1, 'low'],
    ['obs-14', 'doc-rec-6', 'pat-2', 'Thyroid Stimulating Hormone (TSH)', 'TSH', 3.4, '3.4', 'mIU/L', 0.4, 4.2, 'CLIA', 'City Care Multi-Specialty Hospital (Demo)', '2026-10-05', 0, 'normal']
  ];

  const insertObs = db.prepare(`
    INSERT INTO clinical_observations (id, document_id, patient_id, test_name, canonical_code, value_numeric, value_text, unit, ref_low, ref_high, methodology, lab_name, observed_at, is_abnormal, flag)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const o of obsList) {
    insertObs.run(...(o as [string, string, string, string, string, number, string, string, number, number, string, string, string, number, string]));
  }

  // 8. Diagnoses & Medications
  const insertDiag = db.prepare(`INSERT INTO diagnoses (id, patient_id, document_id, icd_code, condition_name, diagnosed_at, status, clinician_name) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`);
  insertDiag.run('diag-1', 'pat-1', 'doc-rec-2', 'E11.9', 'Type 2 Diabetes Mellitus without complications', '2021-03-15', 'Dr. Rajesh Deshpande, MD');
  insertDiag.run('diag-2', 'pat-1', 'doc-rec-2', 'I10', 'Essential (primary) hypertension', '2022-08-10', 'Dr. Rajesh Deshpande, MD');
  insertDiag.run('diag-3', 'pat-1', 'doc-rec-2', 'E78.5', 'Dyslipidemia', '2024-01-20', 'Dr. Rajesh Deshpande, MD');

  const insertMed = db.prepare(`INSERT INTO medications (id, patient_id, document_id, drug_name, dose, route, frequency, duration, prescribed_by, started_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`);
  insertMed.run('med-1', 'pat-1', 'doc-rec-2', 'Metformin SR', '500 mg', 'Oral', 'Once daily after dinner', 'Ongoing (90-day review)', 'Dr. Rajesh Deshpande, MD', '2025-05-18');
  insertMed.run('med-2', 'pat-1', 'doc-rec-2', 'Telmisartan', '40 mg', 'Oral', 'Once daily in the morning', 'Ongoing (90-day review)', 'Dr. Rajesh Deshpande, MD', '2025-05-18');
  insertMed.run('med-3', 'pat-1', 'doc-rec-2', 'Atorvastatin', '10 mg', 'Oral', 'Once daily at bedtime', 'Ongoing (90-day review)', 'Dr. Rajesh Deshpande, MD', '2025-05-18');
  insertMed.run('med-4', 'pat-2', 'doc-rec-6', 'Levothyroxine', '50 mcg', 'Oral', 'Once daily empty stomach', 'Ongoing', 'Dr. Meera Nair, MD', '2026-10-05');

  // Demo support request so the administrator view has an example.
  db.prepare("INSERT INTO support_tickets (id, user_id, category, subject, description, status, created_at) VALUES ('tkt-1', 'usr-patient-1', 'help', 'How do I stop sharing early?', 'I created a QR session for a clinic visit and want to end it before it expires.', 'open', ?)").run(now);
}
