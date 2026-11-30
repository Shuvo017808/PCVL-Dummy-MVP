import { Router } from 'express';
import crypto from 'node:crypto';
import { authenticateJWT } from '../middleware/auth.js';
import { recordAudit, recordSessionEvent } from '../utils/audit.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function hashShareToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

async function buildPublicSafeReport(db, reportRow) {
  const details = await db.get(
    `
    SELECT
      cr.id,
      cr.report_code,
      cr.competency_status,
      cr.share_expires_at,
      cr.share_revoked_at,
      cr.issued_at,
      u.full_name AS learner_name,
      p.title AS pathway_title,
      c.title AS course_title,
      e.progress_pct AS course_progress_pct,
      e.course_completed AS course_completed,
      sc.code AS scenario_code,
      sc.title AS scenario_title,
      sc.difficulty AS scenario_difficulty,
      s.session_code,
      s.recovery_time_seconds,
      s.attempt_count,
      s.evidence_hash,
      mr.decision AS mentor_decision,
      mr.score_diagnosis,
      mr.score_fix_quality,
      mr.score_verification,
      mr.score_hygiene,
      mr.overall_level,
      mr.rubric_notes,
      mr.reviewed_at,
      mu.full_name AS mentor_name
    FROM competency_reports cr
    JOIN users u ON u.id = cr.user_id
    JOIN pathways p ON p.id = cr.pathway_id
    JOIN scenarios sc ON sc.id = cr.scenario_id
    JOIN assessment_sessions s ON s.id = cr.session_id
    JOIN courses c ON c.id = s.course_id
    JOIN enrollments e ON e.id = s.enrollment_id
    JOIN mentor_reviews mr ON mr.id = cr.mentor_review_id
    JOIN users mu ON mu.id = mr.mentor_user_id
    WHERE cr.id = ?
    `,
    [reportRow.id]
  );

  const latestSubmission = await db.get(
    `
    SELECT file_path, unified_diff_redacted, checksum_before, checksum_after, created_at
    FROM submissions
    WHERE session_id = ?
    ORDER BY attempt_number DESC
    LIMIT 1
    `,
    [reportRow.session_id]
  );

  const latestRun = await db.get(
    `
    SELECT id, overall_passed, passed_count, total_count, recovery_time_seconds, created_at
    FROM verification_runs
    WHERE session_id = ?
    ORDER BY id DESC
    LIMIT 1
    `,
    [reportRow.session_id]
  );

  const checks = latestRun
    ? await db.all(
        `
        SELECT check_key, check_label, status, detail_message
        FROM verification_checks
        WHERE verification_run_id = ?
        ORDER BY id ASC
        `,
        [latestRun.id]
      )
    : [];

  const selectedLogs = await db.all(
    `
    SELECT log_line_index, log_level, log_text, learner_note
    FROM log_evidence
    WHERE session_id = ?
    ORDER BY log_line_index ASC
    `,
    [reportRow.session_id]
  );

  return {
    reportCode: details.report_code,
    learnerName: details.learner_name,
    pathwayTitle: details.pathway_title,
    courseTitle: details.course_title,
    courseCompleted: Boolean(details.course_completed),
    courseProgressPct: details.course_progress_pct,
    competencyStatus: details.competency_status,
    mentorVerifiedCompetency: details.competency_status === 'ISSUED' && details.mentor_decision === 'PASS',
    scenario: {
      code: details.scenario_code,
      title: details.scenario_title,
      difficulty: details.scenario_difficulty
    },
    session: {
      sessionCode: details.session_code,
      recoveryTimeSeconds: details.recovery_time_seconds,
      attemptCount: details.attempt_count,
      evidenceHash: details.evidence_hash
    },
    mentorReview: {
      mentorName: details.mentor_name,
      decision: details.mentor_decision,
      overallLevel: details.overall_level,
      scores: {
        diagnosis: details.score_diagnosis,
        fixQuality: details.score_fix_quality,
        verification: details.score_verification,
        hygiene: details.score_hygiene
      },
      rubricNotes: details.rubric_notes,
      reviewedAt: details.reviewed_at
    },
    verification: latestRun
      ? {
          passedCount: latestRun.passed_count,
          totalCount: latestRun.total_count,
          checks
        }
      : null,
    selectedLogs,
    redactedDiff: latestSubmission?.unified_diff_redacted || null,
    shareExpiresAt: details.share_expires_at,
    issuedAt: details.issued_at
  };
}

export function createReportsRouter({ db, jwtSecret, shareReadLimiter }) {
  const router = Router();

  // Public consent-controlled employer view (must be registered before /:id)
  router.get(
    '/share/:token',
    shareReadLimiter,
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const token = String(req.params.token || '').trim();
      if (token.length < 16) {
        return res.status(404).json({ error: 'Shared competency report not found.' });
      }

      const tokenHash = hashShareToken(token);
      const reportRow = await db.get('SELECT * FROM competency_reports WHERE share_token_hash = ?', [tokenHash]);
      if (!reportRow) {
        return res.status(404).json({ error: 'Shared competency report not found.' });
      }
      if (reportRow.share_revoked_at) {
        return res.status(410).json({ error: 'This competency report link has been revoked by the learner.' });
      }
      if (!reportRow.share_expires_at || Date.now() > Date.parse(reportRow.share_expires_at)) {
        return res.status(410).json({ error: 'This competency report link has expired.' });
      }

      const report = await buildPublicSafeReport(db, reportRow);
      return res.json({ report });
    })
  );

  router.get(
    '/:id',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const reportId = Number(req.params.id);
      const reportRow = await db.get('SELECT * FROM competency_reports WHERE id = ?', [reportId]);
      if (!reportRow) {
        return res.status(404).json({ error: 'Competency report not found.' });
      }
      if (reportRow.user_id !== req.user.id && req.user.role !== 'MENTOR' && req.user.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Forbidden: you do not have access to this report.' });
      }

      const report = await buildPublicSafeReport(db, reportRow);
      return res.json({
        report,
        shareMeta: {
          shareActive: Boolean(
            reportRow.share_token_prefix &&
              !reportRow.share_revoked_at &&
              reportRow.share_expires_at &&
              Date.parse(reportRow.share_expires_at) > Date.now()
          ),
          shareTokenPrefix: reportRow.share_token_prefix,
          shareExpiresAt: reportRow.share_expires_at,
          shareRevokedAt: reportRow.share_revoked_at
        }
      });
    })
  );

  router.post(
    '/:id/share',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const reportId = Number(req.params.id);
      const reportRow = await db.get('SELECT * FROM competency_reports WHERE id = ?', [reportId]);
      if (!reportRow) {
        return res.status(404).json({ error: 'Competency report not found.' });
      }
      if (reportRow.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: only the learner owning this report can manage share consent.' });
      }
      if (reportRow.competency_status !== 'ISSUED') {
        return res.status(400).json({ error: 'Only Mentor-approved ISSUED reports can be shared.' });
      }

      const daysRaw = Number(req.body?.expiresInDays ?? 7);
      const expiresInDays = Number.isFinite(daysRaw) ? Math.min(30, Math.max(1, Math.round(daysRaw))) : 7;
      const rawToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = hashShareToken(rawToken);
      const tokenPrefix = rawToken.slice(0, 6);
      const expiresAt = new Date(Date.now() + expiresInDays * 86_400_000).toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `
          UPDATE competency_reports
          SET share_token_hash = ?,
              share_token_prefix = ?,
              share_expires_at = ?,
              share_revoked_at = NULL
          WHERE id = ?
          `,
          [tokenHash, tokenPrefix, expiresAt, reportId]
        );

        await recordSessionEvent(tx, {
          sessionId: reportRow.session_id,
          actorUserId: req.user.id,
          eventType: 'REPORT_SHARED',
          payload: { reportCode: reportRow.report_code, tokenPrefix, expiresAt }
        });

        await recordAudit(tx, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'REPORT_SHARE_CREATED',
          resourceType: 'competency_report',
          resourceId: reportId,
          metadata: { reportCode: reportRow.report_code, expiresAt }
        });
      });

      return res.status(201).json({
        shareToken: rawToken,
        sharePath: `/?share=${rawToken}`,
        tokenPrefix,
        expiresAt
      });
    })
  );

  router.delete(
    '/:id/share',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const reportId = Number(req.params.id);
      const reportRow = await db.get('SELECT * FROM competency_reports WHERE id = ?', [reportId]);
      if (!reportRow) {
        return res.status(404).json({ error: 'Competency report not found.' });
      }
      if (reportRow.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: only the learner owning this report can revoke share access.' });
      }

      const revokedAt = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `
          UPDATE competency_reports
          SET share_revoked_at = ?
          WHERE id = ?
          `,
          [revokedAt, reportId]
        );

        await recordSessionEvent(tx, {
          sessionId: reportRow.session_id,
          actorUserId: req.user.id,
          eventType: 'SHARE_REVOKED',
          payload: { reportCode: reportRow.report_code, revokedAt }
        });

        await recordAudit(tx, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'REPORT_SHARE_REVOKED',
          resourceType: 'competency_report',
          resourceId: reportId,
          metadata: { reportCode: reportRow.report_code, revokedAt }
        });
      });

      return res.json({ revoked: true, revokedAt });
    })
  );

  return router;
}
