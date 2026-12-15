import { db } from './db.ts';

function addColumn(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

/**
 * Additive, idempotent migrations for the enterprise layer. Nothing here drops or rewrites an
 * existing column, so databases created by earlier builds keep working and keep their data.
 */
export function runEnterpriseMigrations() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS upload_sessions (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      filename TEXT NOT NULL,
      declared_mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      chunk_size INTEGER NOT NULL,
      total_chunks INTEGER NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      facility_name TEXT NOT NULL,
      document_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'uploading'
        CHECK(status IN ('uploading','processing','ready','failed','cancelled','expired')),
      stage TEXT,
      error TEXT,
      document_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_upload_sessions_user ON upload_sessions(user_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_upload_sessions_patient ON upload_sessions(patient_id, status);

    CREATE TABLE IF NOT EXISTS upload_chunks (
      session_id TEXT NOT NULL REFERENCES upload_sessions(id) ON DELETE CASCADE,
      idx INTEGER NOT NULL,
      size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      PRIMARY KEY (session_id, idx)
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      run_after TEXT NOT NULL,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_queue ON jobs(status, run_after);


    CREATE TABLE IF NOT EXISTS audit_chain (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      actor_user_id TEXT,
      action TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL
    );

  `);

  addColumn('medical_documents', 'enc_version', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('medical_documents', 'wrapped_dek', 'TEXT');
  addColumn('medical_documents', 'kek_id', 'TEXT');
  addColumn('medical_documents', 'scan_status', "TEXT NOT NULL DEFAULT 'not_scanned'");
  addColumn('medical_documents', 'scan_detail', 'TEXT');
  addColumn('medical_documents', 'deleted_at', 'TEXT');
  addColumn('medical_documents', 'version_of', 'TEXT');
  addColumn('medical_documents', 'version_no', 'INTEGER NOT NULL DEFAULT 1');
  addColumn('medical_documents', 'original_filename', 'TEXT');
  addColumn('users', 'sessions_valid_after', 'TEXT');
  addColumn('users', 'totp_secret_wrapped', 'TEXT');
  addColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('users', 'password_changed_at', 'TEXT');
  addColumn('users', 'totp_last_step', 'INTEGER NOT NULL DEFAULT 0');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_med_docs_cat ON medical_documents(patient_id, category, document_date);
    CREATE INDEX IF NOT EXISTS idx_med_docs_live ON medical_documents(patient_id, deleted_at);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS sharing_sessions (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      scopes_json TEXT NOT NULL,
      document_ids_json TEXT NOT NULL DEFAULT '[]',
      pin_hash TEXT,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      access_count INTEGER NOT NULL DEFAULT 0,
      last_accessed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sharing_patient ON sharing_sessions(patient_id, created_at);

    CREATE TABLE IF NOT EXISTS sharing_access_logs (
      id TEXT PRIMARY KEY,
      sharing_session_id TEXT REFERENCES sharing_sessions(id) ON DELETE CASCADE,
      patient_id TEXT REFERENCES patients(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      client_hash TEXT,
      user_agent TEXT,
      accessed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sharing_logs_patient ON sharing_access_logs(patient_id, accessed_at);
    CREATE INDEX IF NOT EXISTS idx_sharing_logs_session ON sharing_access_logs(sharing_session_id, accessed_at);

    CREATE TABLE IF NOT EXISTS email_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('verify','reset')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sharing_consents (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      sharing_session_id TEXT NOT NULL REFERENCES sharing_sessions(id) ON DELETE CASCADE,
      consent_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Consent v2: every hospital/insurer request carries a purpose, record types and a duration.
  addColumn('access_requests', 'purpose', "TEXT NOT NULL DEFAULT 'treatment'");
  addColumn('access_requests', 'purpose_note', "TEXT NOT NULL DEFAULT ''");
  addColumn('access_requests', 'categories_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumn('access_requests', 'requested_days', 'INTEGER NOT NULL DEFAULT 30');
  addColumn('access_requests', 'granted_categories_json', 'TEXT');
  addColumn('access_requests', 'expires_at', 'TEXT');
  addColumn('access_requests', 'end_reason', 'TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS consent_events (
      id TEXT PRIMARY KEY,
      ts TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      org_id TEXT,
      access_request_id TEXT,
      actor_user_id TEXT,
      actor_role TEXT NOT NULL,
      event TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_consent_events_patient ON consent_events(patient_id, ts);
    CREATE INDEX IF NOT EXISTS idx_consent_events_org ON consent_events(org_id, ts);
    -- Append-only: nobody, including the app, can edit or delete a consent event.
    CREATE TRIGGER IF NOT EXISTS consent_events_no_update BEFORE UPDATE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS consent_events_no_delete BEFORE DELETE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent_events is append-only'); END;
  `);

  // Appointments (patient requests a slot, hospital confirms or declines) and hospital staff roles.
  addColumn('users', 'staff_role', 'TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      hospital_id TEXT NOT NULL,
      requested_date TEXT NOT NULL,
      requested_time TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'requested',
      hospital_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      decided_at TEXT,
      decided_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_appt_patient ON appointments(patient_id, requested_date);
    CREATE INDEX IF NOT EXISTS idx_appt_hospital ON appointments(hospital_id, requested_date);
  `);

  // --- Registration email, digital ID documents and sign-in alerts (additive only) -------------
  // Hospital verification: hospitals used to be usable the moment they signed up. They now carry an
  // explicit review state, and everything created before this column existed counts as approved so
  // no existing hospital loses its access or its dashboard.
  addColumn('hospitals', 'verification_status', "TEXT NOT NULL DEFAULT 'pending'");
  addColumn('hospitals', 'hospital_code', 'TEXT');
  const onboardingMigrationDone = Boolean(
    db.prepare('SELECT 1 AS x FROM schema_migrations WHERE id = ?').get('2026-12-15-registration-email-onboarding')
  );
  if (!onboardingMigrationDone) {
    // First run of this migration: hospitals that already existed were in use before the review
    // state existed, so they count as approved rather than being retro-actively un-verified.
    db.prepare("UPDATE hospitals SET verification_status = 'approved' WHERE hospital_code IS NULL").run();
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_hospitals_code ON hospitals(hospital_code) WHERE hospital_code IS NOT NULL');

  db.exec(`
    -- One row per outgoing message: the delivery log the admin dashboard reads and retries.
    CREATE TABLE IF NOT EXISTS email_log (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      to_email TEXT NOT NULL,
      account_type TEXT NOT NULL,
      template TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'onboarding',
      subject TEXT NOT NULL,
      dedupe_key TEXT,
      status TEXT NOT NULL DEFAULT 'queued'
        CHECK(status IN ('queued','sending','sent','delivered','failed','skipped')),
      attempts INTEGER NOT NULL DEFAULT 0,
      provider TEXT,
      provider_message_id TEXT,
      last_error TEXT,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      sent_at TEXT,
      delivered_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_email_log_dedupe ON email_log(dedupe_key) WHERE dedupe_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_email_log_created ON email_log(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_email_log_status ON email_log(status, created_at DESC);

    -- Which notification categories a person wants. Absent row means the defaults below.
    CREATE TABLE IF NOT EXISTS notification_prefs (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      onboarding_email INTEGER NOT NULL DEFAULT 1,
      login_alerts INTEGER NOT NULL DEFAULT 1,
      security_alerts INTEGER NOT NULL DEFAULT 1,
      product_updates INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    -- Sign-in history. The IP and device are stored hashed: enough to spot a new device, not a log of addresses.
    CREATE TABLE IF NOT EXISTS login_activity (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ts TEXT NOT NULL,
      ip_hash TEXT,
      device_hash TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      new_device INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_login_activity_user ON login_activity(user_id, ts DESC);

    -- Administrator switches per notification category.
    CREATE TABLE IF NOT EXISTS email_template_settings (
      template TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
  `);

  db.prepare('INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(
    '2026-11-28-enterprise-layer',
    new Date().toISOString()
  );
  db.prepare('INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(
    '2026-12-15-registration-email-onboarding',
    new Date().toISOString()
  );
}
