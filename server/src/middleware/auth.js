import jwt from 'jsonwebtoken';

async function loadUserFromPayload(db, payload) {
  if (!payload || !payload.sub) return null;
  const user = await db.get(
    `
    SELECT u.id, u.full_name, u.email, r.name AS role
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = ?
    `,
    [payload.sub]
  );
  return user ? { id: user.id, fullName: user.full_name, email: user.email, role: user.role } : null;
}

export function authenticateJWT(db, jwtSecret) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    try {
      const payload = jwt.verify(match[1], jwtSecret, { algorithms: ['HS256'] });
      const user = await loadUserFromPayload(db, payload);
      if (!user) {
        return res.status(401).json({ error: 'Invalid or expired authentication token.' });
      }
      req.user = user;
      return next();
    } catch (err) {
      if (err?.name === 'JsonWebTokenError' || err?.name === 'TokenExpiredError' || err?.name === 'NotBeforeError') {
        return res.status(401).json({ error: 'Invalid or expired authentication token.' });
      }
      return next(err);
    }
  };
}

export function optionalAuth(db, jwtSecret) {
  return async (req, _res, next) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) return next();
    try {
      const payload = jwt.verify(match[1], jwtSecret, { algorithms: ['HS256'] });
      const user = await loadUserFromPayload(db, payload);
      if (user) req.user = user;
    } catch {
      // Ignore invalid optional token on public catalog routes
    }
    return next();
  };
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient role permissions.' });
    }
    return next();
  };
}
