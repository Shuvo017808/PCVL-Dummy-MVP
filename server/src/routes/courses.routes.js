import { Router } from 'express';
import { authenticateJWT, optionalAuth } from '../middleware/auth.js';
import { recordAudit } from '../utils/audit.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createCoursesRouter({ db, jwtSecret }) {
  const router = Router();

  router.get(
    '/',
    optionalAuth(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const courses = await db.all(`
        SELECT c.*, p.title AS pathway_title, p.slug AS pathway_slug
        FROM courses c
        JOIN pathways p ON p.id = c.pathway_id
        ORDER BY c.id ASC
      `);

      let enrollmentMap = new Map();
      if (req.user) {
        const enrollments = await db.all('SELECT * FROM enrollments WHERE user_id = ?', [req.user.id]);
        for (const e of enrollments) {
          enrollmentMap.set(e.course_id, e);
        }
      }

      return res.json({
        courses: courses.map((c) => ({
          ...c,
          enrollment: enrollmentMap.get(c.id) || null
        }))
      });
    })
  );

  router.get(
    '/:slug',
    optionalAuth(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const course = await db.get(
        `
        SELECT c.*, p.title AS pathway_title, p.slug AS pathway_slug
        FROM courses c
        JOIN pathways p ON p.id = c.pathway_id
        WHERE c.slug = ?
        `,
        [req.params.slug]
      );

      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const enrollment = req.user
        ? (await db.get('SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?', [req.user.id, course.id])) || null
        : null;

      return res.json({ course, enrollment });
    })
  );

  router.post(
    '/:id/enroll-demo',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const courseId = Number(req.params.id);
      const course = await db.get('SELECT * FROM courses WHERE id = ?', [courseId]);
      if (!course) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      let enrollment = await db.get('SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?', [req.user.id, courseId]);
      if (!enrollment) {
        const resInsert = await db.run(
          `
          INSERT INTO enrollments (user_id, course_id, transaction_id, enrollment_type, progress_pct, course_completed)
          VALUES (?, ?, NULL, 'DEMO', 34, 0)
          `,
          [req.user.id, courseId]
        );

        enrollment = await db.get('SELECT * FROM enrollments WHERE id = ?', [resInsert.lastInsertRowid]);

        await recordAudit(db, {
          actorUserId: req.user.id,
          actorRole: req.user.role,
          action: 'COURSE_DEMO_ENROLLED',
          resourceType: 'enrollment',
          resourceId: enrollment.id,
          metadata: { courseId, courseSlug: course.slug }
        });
      }

      return res.status(201).json({ enrollment });
    })
  );

  router.patch(
    '/:id/progress',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const courseId = Number(req.params.id);
      const enrollment = await db.get('SELECT * FROM enrollments WHERE user_id = ? AND course_id = ?', [req.user.id, courseId]);
      if (!enrollment) {
        return res.status(403).json({ error: 'You are not enrolled in this course.' });
      }

      const rawProgress = Number(req.body?.progressPct);
      if (!Number.isFinite(rawProgress) || rawProgress < 0 || rawProgress > 100) {
        return res.status(400).json({ error: 'progressPct must be between 0 and 100.' });
      }

      const progressPct = Math.round(rawProgress);
      const courseCompleted = progressPct === 100 ? 1 : enrollment.course_completed;

      await db.run(
        `
        UPDATE enrollments SET progress_pct = ?, course_completed = ? WHERE id = ?
        `,
        [progressPct, courseCompleted, enrollment.id]
      );

      const updated = await db.get('SELECT * FROM enrollments WHERE id = ?', [enrollment.id]);
      return res.json({ enrollment: updated });
    })
  );

  return router;
}
