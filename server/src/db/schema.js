async function ensureColumn(db, tableName, columnName, columnDef) {
  const cols = await db.all(`PRAGMA table_info(${tableName})`);
  const exists = cols.some((c) => c.name === columnName);
  if (!exists) {
    await db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef};`);
  }
}

/**
 * Idempotent relational schema aligned with the 16-entity PCVL ERD.
 */
export async function initSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE CHECK (name IN ('LEARNER', 'MENTOR', 'ADMIN')),
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS pathways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pathway_id INTEGER NOT NULL REFERENCES pathways(id),
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      instructor_name TEXT NOT NULL,
      rating REAL NOT NULL,
      review_count INTEGER NOT NULL,
      price_bdt INTEGER NOT NULL,
      original_price_bdt INTEGER NOT NULL,
      badge TEXT,
      thumb_class TEXT NOT NULL,
      thumb_label TEXT NOT NULL,
      is_pcvl_enabled INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      course_id INTEGER NOT NULL REFERENCES courses(id),
      amount_bdt INTEGER NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'mobile_banking', 'paypal')),
      phone_masked TEXT NOT NULL,
      phone_last4 TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      otp_expires_at TEXT NOT NULL,
      otp_attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'EXPIRED', 'FAILED', 'CANCELLED')),
      gateway_provider TEXT NOT NULL DEFAULT 'DUMMY_OTP',
      gateway_tran_id TEXT,
      gateway_val_id TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      course_id INTEGER NOT NULL REFERENCES courses(id),
      transaction_id INTEGER REFERENCES transactions(id),
      enrollment_type TEXT NOT NULL CHECK (enrollment_type IN ('PAID', 'DEMO')),
      progress_pct INTEGER NOT NULL DEFAULT 34,
      course_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (user_id, course_id)
    );

    CREATE TABLE IF NOT EXISTS scenarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      pathway_id INTEGER NOT NULL REFERENCES pathways(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      severity TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      time_limit_seconds INTEGER NOT NULL,
      target_file_path TEXT NOT NULL,
      initial_env_content TEXT NOT NULL,
      initial_logs_json TEXT NOT NULL,
      ai_hint TEXT NOT NULL,
      is_allowlisted INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS assessment_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      course_id INTEGER NOT NULL REFERENCES courses(id),
      enrollment_id INTEGER NOT NULL REFERENCES enrollments(id),
      scenario_id INTEGER NOT NULL REFERENCES scenarios(id),
      status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'VERIFIED_PASS', 'VERIFIED_FAIL', 'LOCKED')),
      started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      expires_at TEXT NOT NULL,
      submitted_at TEXT,
      recovery_time_seconds INTEGER,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      evidence_locked INTEGER NOT NULL DEFAULT 0,
      evidence_hash TEXT
    );

    CREATE TABLE IF NOT EXISTS practice_environments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL UNIQUE REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      repo_url TEXT,
      zip_filename TEXT,
      repo_checksum_before TEXT NOT NULL,
      env_path TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PROVISIONED',
      network_isolated INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS session_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      actor_user_id INTEGER REFERENCES users(id),
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS log_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      log_line_index INTEGER NOT NULL,
      log_level TEXT NOT NULL,
      log_text TEXT NOT NULL,
      learner_note TEXT,
      selected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (session_id, log_line_index)
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      attempt_number INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      submitted_content_redacted TEXT NOT NULL,
      unified_diff_redacted TEXT NOT NULL,
      checksum_before TEXT NOT NULL,
      checksum_after TEXT NOT NULL,
      syntax_valid INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS verification_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      overall_passed INTEGER NOT NULL,
      passed_count INTEGER NOT NULL,
      total_count INTEGER NOT NULL,
      recovery_time_seconds INTEGER NOT NULL,
      summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS verification_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      verification_run_id INTEGER NOT NULL REFERENCES verification_runs(id) ON DELETE CASCADE,
      check_key TEXT NOT NULL,
      check_label TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PASSED', 'FAILED')),
      detail_message TEXT NOT NULL,
      duration_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mentor_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      mentor_user_id INTEGER NOT NULL REFERENCES users(id),
      decision TEXT NOT NULL CHECK (decision IN ('PASS', 'NEEDS_REVISION')),
      score_diagnosis INTEGER NOT NULL CHECK (score_diagnosis BETWEEN 1 AND 4),
      score_fix_quality INTEGER NOT NULL CHECK (score_fix_quality BETWEEN 1 AND 4),
      score_verification INTEGER NOT NULL CHECK (score_verification BETWEEN 1 AND 4),
      score_hygiene INTEGER NOT NULL CHECK (score_hygiene BETWEEN 1 AND 4),
      overall_level INTEGER NOT NULL CHECK (overall_level BETWEEN 1 AND 4),
      rubric_notes TEXT NOT NULL,
      reviewed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS competency_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_code TEXT NOT NULL UNIQUE,
      session_id INTEGER NOT NULL UNIQUE REFERENCES assessment_sessions(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      mentor_review_id INTEGER NOT NULL REFERENCES mentor_reviews(id),
      pathway_id INTEGER NOT NULL REFERENCES pathways(id),
      scenario_id INTEGER NOT NULL REFERENCES scenarios(id),
      competency_status TEXT NOT NULL CHECK (competency_status IN ('ISSUED', 'REVISION_REQUIRED')),
      share_token_hash TEXT,
      share_token_prefix TEXT,
      share_expires_at TEXT,
      share_revoked_at TEXT,
      issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS audit_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users(id),
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      metadata_redacted_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, course_id);
    CREATE INDEX IF NOT EXISTS idx_enrollments_user ON enrollments(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON assessment_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_reports_token_hash ON competency_reports(share_token_hash);
    CREATE INDEX IF NOT EXISTS idx_audit_resource ON audit_records(resource_type, resource_id);
  `);

  // Non-destructive column upgrades for existing local SQLite databases
  await ensureColumn(db, 'transactions', 'gateway_provider', "TEXT NOT NULL DEFAULT 'DUMMY_OTP'");
  await ensureColumn(db, 'transactions', 'gateway_tran_id', 'TEXT');
  await ensureColumn(db, 'transactions', 'gateway_val_id', 'TEXT');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_gateway_tran ON transactions(gateway_tran_id);');
}
