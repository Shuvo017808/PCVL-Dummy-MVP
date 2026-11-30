import { Router } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { authenticateJWT, requireRole } from '../middleware/auth.js';
import { inspectAndVerifyEnv } from '../utils/envInspector.js';
import { validateMernZip } from '../utils/zipValidator.js';
import { recordAudit, recordSessionEvent } from '../utils/audit.js';
import { buildSessionBundle } from '../utils/sessionBuilder.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const GITHUB_URL_RE = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/;
const SAFE_ZIP_RE = /^[A-Za-z0-9._-]+\.zip$/i;
const MAX_ZIP_BYTES = 25 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ZIP_BYTES, files: 1 }
});

function handleProjectZipUpload(req, res, next) {
  upload.single('projectZip')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Project ZIP exceeds 25 MB limit.' });
      }
      return res.status(400).json({ error: err.message });
    }
    return res.status(400).json({ error: err.message || 'Invalid ZIP upload.' });
  });
}

export function createLabRouter({ db, jwtSecret }) {
  const router = Router();

  router.post(
    '/sessions',
    authenticateJWT(db, jwtSecret),
    handleProjectZipUpload,
    asyncHandler(async (req, res) => {
      const rawCourseId = req.body?.courseId;
      const course = rawCourseId
        ? await db.get('SELECT * FROM courses WHERE id = ?', [Number(rawCourseId)])
        : await db.get("SELECT * FROM courses WHERE slug = 'complete-mern-stack-development'");

      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const enrollment = await db.get(
        'SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?',
        [req.user.id, course.id]
      );
      if (!enrollment) {
        return res.status(403).json({ error: 'Enrollment required before starting the Practical Incident Lab.' });
      }

      const repoUrl = req.body?.repoUrl ? String(req.body.repoUrl).trim() : null;
      const uploadedFile = req.file || null;
      const rawZip = uploadedFile ? path.basename(String(uploadedFile.originalname || '').trim()) : null;

      if (!repoUrl && !uploadedFile) {
        return res.status(400).json({ error: 'Provide either a GitHub repository URL or upload a MERN project ZIP file.' });
      }
      if (repoUrl && !GITHUB_URL_RE.test(repoUrl)) {
        return res.status(400).json({ error: 'GitHub repository URL must match https://github.com/<owner>/<repo>.' });
      }

      let zipChecksum = '';
      if (uploadedFile) {
        if (!rawZip || !SAFE_ZIP_RE.test(rawZip)) {
          return res.status(400).json({ error: 'Project archive filename must be a valid .zip filename.' });
        }
        const validation = validateMernZip(uploadedFile.buffer);
        if (!validation.valid) {
          return res.status(400).json({ error: validation.error });
        }
        zipChecksum = validation.checksumSha256;
      }

      const allScenarios = await db.all(
        "SELECT * FROM scenarios WHERE is_allowlisted = 1 ORDER BY id ASC"
      );
      const userPrevCountRow = await db.get(
        "SELECT COUNT(*) AS cnt FROM assessment_sessions WHERE user_id = ?",
        [req.user.id]
      );
      const requestedCode = String(req.body?.scenarioCode || '').trim();
      const scenario =
        allScenarios.find((s) => s.code === requestedCode) ||
        allScenarios[Number(userPrevCountRow?.cnt || 0) % Math.max(1, allScenarios.length)];
      if (!scenario) {
        return res.status(500).json({ error: 'Allowlisted scenario SCN-MERN-DB-01 is not configured.' });
      }

      const repoChecksumBefore = crypto
        .createHash('sha256')
        .update(`${repoUrl || zipChecksum}::${scenario.initial_env_content}`, 'utf8')
        .digest('hex');

      const startedAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + scenario.time_limit_seconds * 1000).toISOString();

      const sessionId = await db.transaction(async (tx) => {
        const countRow = await tx.get('SELECT COUNT(*) AS cnt FROM assessment_sessions');
        const sessionCode = `PCVL-${1024 + Number(countRow.cnt)}`;

        const insertSession = await tx.run(
          `
          INSERT INTO assessment_sessions (
            session_code, user_id, course_id, enrollment_id, scenario_id,
            status, started_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?)
          `,
          [sessionCode, req.user.id, course.id, enrollment.id, scenario.id, startedAt, expiresAt]
        );

        const newSessionId = insertSession.lastInsertRowid;

        await tx.run(
          `
          INSERT INTO practice_environments (
            session_id, repo_url, zip_filename, repo_checksum_before, env_path, status, network_isolated
          ) VALUES (?, ?, ?, ?, ?, 'PROVISIONED', 1)
          `,
          [newSessionId, repoUrl, rawZip, repoChecksumBefore, scenario.target_file_path]
        );

        await recordSessionEvent(tx, {
          sessionId: newSessionId,
          actorUserId: req.user.id,
          eventType: 'SESSION_INITIALIZED',
          payload: { repoUrl, zipFilename: rawZip, scenarioCode: scenario.code }
        });

        await recordAudit(tx, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'LAB_SESSION_STARTED',
          resourceType: 'assessment_session',
          resourceId: newSessionId,
          metadata: { sessionCode, scenarioCode: scenario.code }
        });

        return newSessionId;
      });

      const bundle = await buildSessionBundle(db, sessionId);
      return res.status(201).json(bundle);
    })
  );

  router.get(
    '/sessions/active',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const courseId = req.query.courseId ? Number(req.query.courseId) : null;
      let sql = `
        SELECT id FROM assessment_sessions
        WHERE user_id = ? AND status IN ('IN_PROGRESS', 'VERIFIED_PASS', 'VERIFIED_FAIL', 'LOCKED')
      `;
      const params = [req.user.id];
      if (courseId) {
        sql += ' AND course_id = ?';
        params.push(courseId);
      }
      sql += ' ORDER BY id DESC LIMIT 1';

      const session = await db.get(sql, params);
      if (!session) {
        return res.status(404).json({ error: 'No active assessment session found.' });
      }

      const bundle = await buildSessionBundle(db, session.id);
      return res.json(bundle);
    })
  );

  router.get(
    '/sessions/:id',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const sessionId = Number(req.params.id);
      const session = await db.get('SELECT * FROM assessment_sessions WHERE id = ?', [sessionId]);
      if (!session) {
        return res.status(404).json({ error: 'Assessment session not found.' });
      }
      if (session.user_id !== req.user.id && req.user.role !== 'MENTOR' && req.user.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Forbidden: you do not have permission to view this session.' });
      }

      const bundle = await buildSessionBundle(db, session.id);
      return res.json(bundle);
    })
  );

  router.post(
    '/sessions/:id/logs',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const sessionId = Number(req.params.id);
      const session = await db.get('SELECT * FROM assessment_sessions WHERE id = ?', [sessionId]);
      if (!session) {
        return res.status(404).json({ error: 'Assessment session not found.' });
      }
      if (session.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: session belongs to another user.' });
      }
      if (session.evidence_locked) {
        return res.status(409).json({ error: 'Evidence pack is locked and cannot be modified.' });
      }

      const { logLineIndex, action = 'select', learnerNote, lines } = req.body || {};

      if (Array.isArray(lines)) {
        if (lines.length === 0) {
          return res.status(400).json({ error: 'Select at least one error log line to include in Evidence Pack.' });
        }

        await db.transaction(async (tx) => {
          await tx.run('DELETE FROM log_evidence WHERE session_id = ?', [sessionId]);

          for (const item of lines) {
            const idx = Number(item.index ?? item.logLineIndex);
            const lvl = String(item.level || 'info').toLowerCase();
            const txt = String(item.text || '').slice(0, 1000);
            const note = item.learnerNote ? String(item.learnerNote).slice(0, 500) : null;

            await tx.run(
              `
              INSERT INTO log_evidence (session_id, log_line_index, log_level, log_text, learner_note)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(session_id, log_line_index) DO UPDATE SET learner_note = excluded.learner_note
              `,
              [sessionId, idx, lvl, txt, note]
            );
          }

          await recordSessionEvent(tx, {
            sessionId,
            actorUserId: req.user.id,
            eventType: 'LOG_EVIDENCE_ATTACHED',
            payload: { lineCount: lines.length }
          });

          await recordAudit(tx, {
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'LOG_EVIDENCE_SELECTED',
            resourceType: 'assessment_session',
            resourceId: sessionId,
            metadata: { lineCount: lines.length }
          });
        });
      } else if (typeof logLineIndex === 'number' || (logLineIndex !== undefined && !isNaN(Number(logLineIndex)))) {
        const lineIdx = Number(logLineIndex);
        const scenario = await db.get('SELECT * FROM scenarios WHERE id = ?', [session.scenario_id]);
        const initialLogs = JSON.parse(scenario?.initial_logs_json || '[]');
        const targetLog = initialLogs.find((l) => l.index === lineIdx) || {
          index: lineIdx,
          level: 'error',
          text: req.body?.text || 'Database auth error log line'
        };

        if (action === 'unselect') {
          await db.run('DELETE FROM log_evidence WHERE session_id = ? AND log_line_index = ?', [sessionId, lineIdx]);

          await recordSessionEvent(db, {
            sessionId,
            actorUserId: req.user.id,
            eventType: 'LOG_EVIDENCE_REMOVED',
            payload: { logLineIndex: lineIdx }
          });
        } else {
          await db.run(
            `
            INSERT INTO log_evidence (session_id, log_line_index, log_level, log_text, learner_note)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(session_id, log_line_index) DO UPDATE SET
              learner_note = excluded.learner_note
            `,
            [sessionId, targetLog.index, targetLog.level, targetLog.text, learnerNote || null]
          );

          await recordSessionEvent(db, {
            sessionId,
            actorUserId: req.user.id,
            eventType: 'LOG_EVIDENCE_ATTACHED',
            payload: { logLineIndex: lineIdx }
          });

          await recordAudit(db, {
            actorUserId: req.user.id,
            actorRole: req.user.role,
            action: 'LOG_EVIDENCE_SELECTED',
            resourceType: 'assessment_session',
            resourceId: sessionId,
            metadata: { logLineIndex: lineIdx }
          });
        }
      } else {
        return res.status(400).json({ error: 'Valid logLineIndex or lines array required.' });
      }

      const bundle = await buildSessionBundle(db, sessionId);
      return res.json(bundle);
    })
  );

  router.post(
    '/sessions/:id/verify',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const sessionId = Number(req.params.id);
      const session = await db.get('SELECT * FROM assessment_sessions WHERE id = ?', [sessionId]);
      if (!session) {
        return res.status(404).json({ error: 'Assessment session not found.' });
      }
      if (session.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden: session belongs to another user.' });
      }
      if (session.evidence_locked) {
        return res.status(409).json({ error: 'Evidence pack is already locked after passing verification.' });
      }

      const envContent = req.body?.envContent;
      const scenario = await db.get('SELECT * FROM scenarios WHERE id = ?', [session.scenario_id]);

      let inspection;
      try {
        inspection = inspectAndVerifyEnv({
          baselineEnv: scenario.initial_env_content,
          submittedEnv: envContent,
          scenarioCode: scenario.code
        });
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }

      const submittedAt = new Date().toISOString();
      const recoveryTimeSeconds = Math.max(1, Math.round((Date.parse(submittedAt) - Date.parse(session.started_at)) / 1000));
      const attemptNumber = Number(session.attempt_count) + 1;

      await db.transaction(async (tx) => {
        const subRes = await tx.run(
          `
          INSERT INTO submissions (
            session_id, attempt_number, file_path, submitted_content_redacted,
            unified_diff_redacted, checksum_before, checksum_after, syntax_valid
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
          [
            sessionId,
            attemptNumber,
            scenario.target_file_path,
            inspection.submittedRedacted,
            inspection.unifiedDiffRedacted,
            inspection.checksumBefore,
            inspection.checksumAfter,
            inspection.syntaxValid ? 1 : 0
          ]
        );

        const submissionId = subRes.lastInsertRowid;

        const runRes = await tx.run(
          `
          INSERT INTO verification_runs (
            session_id, submission_id, overall_passed, passed_count, total_count, recovery_time_seconds, summary_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `,
          [
            sessionId,
            submissionId,
            inspection.overallPassed ? 1 : 0,
            inspection.passedCount,
            inspection.totalCount,
            recoveryTimeSeconds,
            JSON.stringify({ passedCount: inspection.passedCount, totalCount: inspection.totalCount })
          ]
        );

        const runId = runRes.lastInsertRowid;
        for (const chk of inspection.checks) {
          await tx.run(
            `
            INSERT INTO verification_checks (
              verification_run_id, check_key, check_label, status, detail_message, duration_ms
            ) VALUES (?, ?, ?, ?, ?, ?)
            `,
            [runId, chk.check_key, chk.check_label, chk.status, chk.detail_message, chk.duration_ms]
          );
        }

        const evidenceHash = inspection.overallPassed
          ? crypto
              .createHash('sha256')
              .update(`${session.session_code}:${submissionId}:${inspection.checksumAfter}:${runId}`, 'utf8')
              .digest('hex')
          : null;

        await tx.run(
          `
          UPDATE assessment_sessions
          SET attempt_count = ?,
              submitted_at = ?,
              recovery_time_seconds = ?,
              status = ?,
              evidence_locked = ?,
              evidence_hash = ?
          WHERE id = ?
          `,
          [
            attemptNumber,
            submittedAt,
            recoveryTimeSeconds,
            inspection.overallPassed ? 'VERIFIED_PASS' : 'VERIFIED_FAIL',
            inspection.overallPassed ? 1 : 0,
            evidenceHash,
            sessionId
          ]
        );

        if (inspection.overallPassed) {
          await tx.run("UPDATE practice_environments SET status = 'LOCKED' WHERE session_id = ?", [sessionId]);
        }

        await recordSessionEvent(tx, {
          sessionId,
          actorUserId: req.user.id,
          eventType: 'FIX_SUBMITTED',
          payload: { attemptNumber, checksumAfter: inspection.checksumAfter }
        });

        await recordSessionEvent(tx, {
          sessionId,
          actorUserId: req.user.id,
          eventType: 'VERIFICATION_RUN',
          payload: {
            passedCount: inspection.passedCount,
            totalCount: inspection.totalCount,
            overallPassed: inspection.overallPassed
          }
        });

        if (inspection.overallPassed) {
          await recordSessionEvent(tx, {
            sessionId,
            actorUserId: req.user.id,
            eventType: 'EVIDENCE_LOCKED',
            payload: { evidenceHash }
          });
        }

        await recordAudit(tx, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: inspection.overallPassed ? 'LAB_VERIFICATION_PASSED' : 'LAB_VERIFICATION_FAILED',
          resourceType: 'assessment_session',
          resourceId: sessionId,
          metadata: { attemptNumber, passedCount: inspection.passedCount }
        });
      });

      const bundle = await buildSessionBundle(db, sessionId);
      return res.json({
        ...bundle,
        simulatedLogs: inspection.simulatedLogs
      });
    })
  );

  // Admin audit visibility endpoint
  router.get(
    '/audit-records',
    authenticateJWT(db, jwtSecret),
    requireRole('ADMIN'),
    asyncHandler(async (_req, res) => {
      const records = await db.all('SELECT * FROM audit_records ORDER BY id DESC LIMIT 100');
      return res.json({ records });
    })
  );

  return router;
}
