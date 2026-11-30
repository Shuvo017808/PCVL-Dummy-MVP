/**
 * Assembles a sanitized session + EvidencePack + MentorReview + CompetencyReport bundle.
 */
export async function buildSessionBundle(db, sessionId) {
  const session = await db.get(
    `
    SELECT
      s.*,
      u.full_name AS learner_name,
      u.email AS learner_email,
      c.title AS course_title,
      c.slug AS course_slug,
      e.progress_pct AS course_progress_pct,
      e.course_completed AS course_completed,
      sc.code AS scenario_code,
      sc.title AS scenario_title,
      sc.description AS scenario_description,
      sc.severity AS scenario_severity,
      sc.difficulty AS scenario_difficulty,
      sc.time_limit_seconds AS scenario_time_limit_seconds,
      sc.target_file_path AS scenario_target_file_path,
      sc.initial_env_content AS scenario_initial_env,
      sc.initial_logs_json AS scenario_initial_logs_json,
      sc.ai_hint AS scenario_ai_hint
    FROM assessment_sessions s
    JOIN users u ON u.id = s.user_id
    JOIN courses c ON c.id = s.course_id
    JOIN enrollments e ON e.id = s.enrollment_id
    JOIN scenarios sc ON sc.id = s.scenario_id
    WHERE s.id = ?
    `,
    [sessionId]
  );

  if (!session) return null;

  const [environment, selectedLogs, rawEvents, submissions, latestVerificationRun, mentorReview, reportRow] =
    await Promise.all([
      db.get(
        `
        SELECT id, repo_url, zip_filename, repo_checksum_before, env_path, status, network_isolated, created_at
        FROM practice_environments
        WHERE session_id = ?
        `,
        [sessionId]
      ),
      db.all(
        `
        SELECT id, log_line_index, log_level, log_text, learner_note, selected_at
        FROM log_evidence
        WHERE session_id = ?
        ORDER BY log_line_index ASC
        `,
        [sessionId]
      ),
      db.all(
        `
        SELECT id, event_type, payload_json, created_at
        FROM session_events
        WHERE session_id = ?
        ORDER BY id ASC
        `,
        [sessionId]
      ),
      db.all(
        `
        SELECT id, attempt_number, file_path, submitted_content_redacted, unified_diff_redacted,
               checksum_before, checksum_after, syntax_valid, created_at
        FROM submissions
        WHERE session_id = ?
        ORDER BY attempt_number DESC
        `,
        [sessionId]
      ),
      db.get(
        `
        SELECT *
        FROM verification_runs
        WHERE session_id = ?
        ORDER BY id DESC
        LIMIT 1
        `,
        [sessionId]
      ),
      db.get(
        `
        SELECT mr.*, mu.full_name AS mentor_name
        FROM mentor_reviews mr
        JOIN users mu ON mu.id = mr.mentor_user_id
        WHERE mr.session_id = ?
        ORDER BY mr.id DESC
        LIMIT 1
        `,
        [sessionId]
      ),
      db.get(
        `
        SELECT id, report_code, session_id, user_id, mentor_review_id, pathway_id, scenario_id,
               competency_status, share_token_prefix, share_expires_at, share_revoked_at, issued_at
        FROM competency_reports
        WHERE session_id = ?
        `,
        [sessionId]
      )
    ]);

  const events = rawEvents.map((ev) => ({
    ...ev,
    payload: JSON.parse(ev.payload_json)
  }));

  const verificationChecks = latestVerificationRun
    ? await db.all(
        `
        SELECT id, check_key, check_label, status, detail_message, duration_ms
        FROM verification_checks
        WHERE verification_run_id = ?
        ORDER BY id ASC
        `,
        [latestVerificationRun.id]
      )
    : [];

  return {
    session: {
      id: session.id,
      sessionCode: session.session_code,
      userId: session.user_id,
      learnerName: session.learner_name,
      courseId: session.course_id,
      courseTitle: session.course_title,
      courseSlug: session.course_slug,
      courseProgressPct: session.course_progress_pct,
      courseCompleted: Boolean(session.course_completed),
      status: session.status,
      startedAt: session.started_at,
      expiresAt: session.expires_at,
      submittedAt: session.submitted_at,
      recoveryTimeSeconds: session.recovery_time_seconds,
      attemptCount: session.attempt_count,
      evidenceLocked: Boolean(session.evidence_locked),
      evidenceHash: session.evidence_hash
    },
    scenario: {
      id: session.scenario_id,
      code: session.scenario_code,
      title: session.scenario_title,
      description: session.scenario_description,
      severity: session.scenario_severity,
      difficulty: session.scenario_difficulty,
      timeLimitSeconds: session.scenario_time_limit_seconds,
      targetFilePath: session.scenario_target_file_path,
      initialEnvContent: session.scenario_initial_env,
      initialLogs: JSON.parse(session.scenario_initial_logs_json),
      aiHint: session.scenario_ai_hint
    },
    environment,
    selectedLogs,
    events,
    latestSubmission: submissions[0] || null,
    submissions,
    latestVerificationRun: latestVerificationRun
      ? {
          id: latestVerificationRun.id,
          overallPassed: Boolean(latestVerificationRun.overall_passed),
          passedCount: latestVerificationRun.passed_count,
          totalCount: latestVerificationRun.total_count,
          recoveryTimeSeconds: latestVerificationRun.recovery_time_seconds,
          createdAt: latestVerificationRun.created_at,
          checks: verificationChecks
        }
      : null,
    mentorReview: mentorReview || null,
    report: reportRow
      ? {
          id: reportRow.id,
          reportCode: reportRow.report_code,
          competencyStatus: reportRow.competency_status,
          shareActive: Boolean(
            reportRow.share_token_prefix &&
              !reportRow.share_revoked_at &&
              reportRow.share_expires_at &&
              Date.parse(reportRow.share_expires_at) > Date.now()
          ),
          shareTokenPrefix: reportRow.share_token_prefix,
          shareExpiresAt: reportRow.share_expires_at,
          shareRevokedAt: reportRow.share_revoked_at,
          issuedAt: reportRow.issued_at
        }
      : null
  };
}
