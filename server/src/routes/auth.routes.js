import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { authenticateJWT } from '../middleware/auth.js';
import { recordAudit } from '../utils/audit.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAuthRouter({ db, jwtSecret, jwtExpiresIn, authLimiter }) {
  const router = Router();

  function signToken(user) {
    return jwt.sign(
      { sub: user.id, role: user.role },
      jwtSecret,
      { algorithm: 'HS256', expiresIn: jwtExpiresIn }
    );
  }

  router.post(
    '/signup',
    authLimiter,
    asyncHandler(async (req, res) => {
      const fullName = String(req.body?.fullName || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (fullName.length < 2 || fullName.length > 100) {
        return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      }
      if (!EMAIL_RE.test(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (password.length < 6 || password.length > 128) {
        return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      }

      const existing = await db.get('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      // Security: Always assign LEARNER on public signup; ignore any client-supplied role.
      const learnerRole = await db.get("SELECT id, name FROM roles WHERE name = 'LEARNER'");
      const passwordHash = bcrypt.hashSync(password, 10);

      const result = await db.run(
        `
        INSERT INTO users (full_name, email, password_hash, role_id)
        VALUES (?, ?, ?, ?)
        `,
        [fullName, email, passwordHash, learnerRole.id]
      );

      const user = {
        id: result.lastInsertRowid,
        fullName,
        email,
        role: learnerRole.name
      };

      await recordAudit(db, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'AUTH_SIGNUP',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { email }
      });

      const token = signToken(user);
      return res.status(201).json({ token, user });
    })
  );

  router.post(
    '/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!EMAIL_RE.test(email) || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const row = await db.get(
        `
        SELECT u.id, u.full_name, u.email, u.password_hash, r.name AS role
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.email = ?
        `,
        [email]
      );

      if (!row || !bcrypt.compareSync(password, row.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const user = {
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        role: row.role
      };

      await recordAudit(db, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN',
        resourceType: 'user',
        resourceId: user.id,
        metadata: { email }
      });

      const token = signToken(user);
      return res.json({ token, user });
    })
  );

  router.get(
    '/me',
    authenticateJWT(db, jwtSecret),
    asyncHandler(async (req, res) => {
      const enrollments = await db.all(
        `
        SELECT e.id, e.course_id, e.enrollment_type, e.progress_pct, e.course_completed, e.created_at,
               c.slug AS course_slug, c.title AS course_title
        FROM enrollments e
        JOIN courses c ON c.id = e.course_id
        WHERE e.user_id = ?
        ORDER BY e.id DESC
        `,
        [req.user.id]
      );

      return res.json({ user: req.user, enrollments });
    })
  );

  return router;
}
