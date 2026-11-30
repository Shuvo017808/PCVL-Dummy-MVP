import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createRateLimiters } from './middleware/rateLimits.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCoursesRouter } from './routes/courses.routes.js';
import { createPaymentsRouter } from './routes/payments.routes.js';
import { createLabRouter } from './routes/lab.routes.js';
import { createMentorRouter } from './routes/mentor.routes.js';
import { createReportsRouter } from './routes/reports.routes.js';

export function createApp({
  db,
  jwtSecret,
  jwtExpiresIn = '2h',
  corsOrigin = 'http://localhost:5173',
  demoPaymentMode = true,
  rateLimits = {}
}) {
  const app = express();
  const limiters = createRateLimiters(rateLimits);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests without Origin (curl/node tests) or matching configured frontend origin
        const cleanOrigin = origin ? origin.replace(/\/+$/, "") : "";
      const allowed = String(corsOrigin || "").split(",").map(s => s.trim().replace(/\/+$/, ""));
      if (!cleanOrigin || allowed.includes("*") || allowed.includes(cleanOrigin) || cleanOrigin.endsWith(".vercel.app") || cleanOrigin.endsWith(".sslcommerz.com")) {
        return callback(null, true);
      }
      return callback(new Error('CORS policy: origin not allowed'));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization']
    })
  );
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'pcvl-server', sqliteDriver: db.driver });
  });

  app.use('/api/auth', createAuthRouter({ db, jwtSecret, jwtExpiresIn, authLimiter: limiters.authLimiter }));
  app.use('/api/courses', createCoursesRouter({ db, jwtSecret }));
  app.use(
    '/api/payments',
    createPaymentsRouter({
      db,
      jwtSecret,
      paymentInitiateLimiter: limiters.paymentInitiateLimiter,
      demoPaymentMode
    })
  );
  app.use('/api/lab', createLabRouter({ db, jwtSecret }));
  app.use('/api/mentor', createMentorRouter({ db, jwtSecret }));
  app.use('/api/reports', createReportsRouter({ db, jwtSecret, shareReadLimiter: limiters.shareReadLimiter }));

  app.use((err, _req, res, _next) => {
    if (err?.message?.startsWith('CORS policy')) {
      return res.status(403).json({ error: err.message });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload exceeds 64 KB limit.' });
    }
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
