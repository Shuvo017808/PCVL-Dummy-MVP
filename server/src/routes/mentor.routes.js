import { Router } from 'express';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { recordAudit, recordSessionEvent } from '../utils/audit.js';
import { buildSessionBundle } from '../utils/sessionBuilder.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function validateRubricScore(val, label) {
  const num = Number(val);
  if (!Number.isInteger(num) || num < 1 || num > 4) {
    throw new Error(`${label} must be an integer between 1 (Novice) and 4 (Job-Ready).`);
  }
  return num;
}

export function createMentorRouter({ db, jwtSecret }) {
  const router = Router();

  router.use(authenticateJWT(db, jwtSecret), requireRole('MENTOR', 'ADMIN'));

  router.get(
    '/sessions',
    asyncHandler(async (_req, res) => {
      const sessions = await db.all(`
        SELECT
          s.id,
          s.session_code,
          s.status,
          s.started_at,
          s.submitted_at,
          s.recovery_time_seconds,
          s.attempt_count,
          s.evidence_locked,
          u.full_name AS learner_name,
          u.email AS learner_email,
          c.title AS course_title,
          sc.code AS scenario_code,
          sc.title AS scenario_title,
          (
            SELECT mr.decision
            FROM mentor_reviews mr
            WHERE mr.session_id = s.id
            ORDER BY mr.id DESC
            LIMIT 1
          ) AS latest_decision,
          (
            SELECT cr.id
            FROM competency_reports cr
            WHERE cr.session_id = s.id
          ) AS report_id
        FROM assessment_sessions s
        JOIN users u ON u.id = s.user_id
        JOIN courses c ON c.id = s.course_id
        JOIN scenarios sc ON sc.id = s.scenario_id
        ORDER BY s.id DESC
      `);

      return res.json({ sessions });
    })
  );

  router.post(
    '/sessions/:id/review',
    asyncHandler(async (req, res) => {
      const sessionId = Number(req.params.id);
      const session = await db.get(
        `
        SELECT s.*, sc.pathway_id
        FROM assessment_sessions s
        JOIN scenarios sc ON sc.id = s.scenario_id
        WHERE s.id = ?
        `,
        [sessionId]
      );

      if (!session) {
        return res.status(404).json({ error: 'Assessment session not found.' });
      }
      if (!session.evidence_locked && session.status !== 'VERIFIED_PASS' && session.status !== 'LOCKED') {
        return res.status(400).json({
          error: 'Session must pass deterministic verification and lock evidence before mentor sign-off.'
        });
      }

      const decision = String(req.body?.decision || '').trim().toUpperCase();
      if (!['PASS', 'NEEDS_REVISION'].includes(decision)) {
        return res.status(400).json({ error: 'Decision must be PASS or NEEDS_REVISION.' });
      }

      let scoreDiagnosis;
      let scoreFixQuality;
      let scoreVerification;
      let scoreHygiene;
      try {
        scoreDiagnosis = validateRubricScore(req.body?.scoreDiagnosis, 'scoreDiagnosis');
        scoreFixQuality = validateRubricScore(req.body?.scoreFixQuality, 'scoreFixQuality');
        scoreVerification = validateRubricScore(req.body?.scoreVerification, 'scoreVerification');
        scoreHygiene = validateRubricScore(req.body?.scoreHygiene, 'scoreHygiene');
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }

      const rubricNotes = String(req.body?.rubricNotes || '').trim();
      if (rubricNotes.length < 3 || rubricNotes.length > 2000) {
        return res.status(400).json({ error: 'Rubric notes must be between 3 and 2000 characters.' });
      }

      const overallLevel = Math.round((scoreDiagnosis + scoreFixQuality + scoreVerification + scoreHygiene) / 4);
      const competencyStatus = decision === 'PASS' ? 'ISSUED' : 'REVISION_REQUIRED';
      const reportCode = `RPT-${session.session_code}`;
      const reviewedAt = new Date().toISOString();

      await db.transaction(async (tx) => {
        const revRes = await tx.run(
          `
          INSERT INTO mentor_reviews (
            session_id, mentor_user_id, decision,
            score_diagnosis, score_fix_quality, score_verification, score_hygiene,
            overall_level, rubric_notes, reviewed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          [
            sessionId,
            req.user.id,
            decision,
            scoreDiagnosis,
            scoreFixQuality,
            scoreVerification,
            scoreHygiene,
            overallLevel,
            rubricNotes,
            reviewedAt
          ]
        );

        const mentorReviewId = revRes.lastInsertRowid;

        await tx.run(
          `
          INSERT INTO competency_reports (
            report_code, session_id, user_id, mentor_review_id, pathway_id, scenario_id, competency_status, issued_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(session_id) DO UPDATE SET
            mentor_review_id = excluded.mentor_review_id,
            competency_status = excluded.competency_status,
            issued_at = excluded.issued_at
          `,
          [
            reportCode,
            sessionId,
            session.user_id,
            mentorReviewId,
            session.pathway_id,
            session.scenario_id,
            competencyStatus,
            reviewedAt
          ]
        );

        if (decision === 'PASS') {
          await tx.run("UPDATE assessment_sessions SET status = 'LOCKED', evidence_locked = 1 WHERE id = ?", [sessionId]);
        } else {
          await tx.run("UPDATE assessment_sessions SET status = 'IN_PROGRESS', evidence_locked = 0 WHERE id = ?", [sessionId]);
        }

        await recordSessionEvent(tx, {
          sessionId,
          actorUserId: req.user.id,
          eventType: 'MENTOR_REVIEWED',
          payload: { decision, overallLevel, competencyStatus }
        });

        await recordAudit(tx, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'MENTOR_REVIEW_SUBMITTED',
          resourceType: 'assessment_session',
          resourceId: sessionId,
          metadata: { decision, overallLevel, reportCode }
        });
      });

      const bundle = await buildSessionBundle(db, sessionId);
      return res.json(bundle);
    })
  );

  return router;
}
