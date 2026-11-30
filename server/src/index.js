import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { openDatabase } from './db/connection.js';
import { ensureDatabaseReady } from './db/seed.js';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const port = Number(process.env.PORT || 4000);
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
const jwtSecret = process.env.JWT_SECRET;
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '2h';
const demoPaymentMode = process.env.DEMO_PAYMENT_MODE === 'true';

if (!jwtSecret || jwtSecret.length < 16 || jwtSecret.startsWith('replace_with_')) {
  throw new Error('Fatal: JWT_SECRET must be set to a non-placeholder secret (at least 16 chars) in server/.env.');
}

const sqlitePath = process.env.SQLITE_PATH
  ? path.resolve(__dirname, '../..', process.env.SQLITE_PATH)
  : path.resolve(__dirname, '../../data/pcvl.sqlite');

(async () => {
  const db = await openDatabase({
    tursoUrl: process.env.TURSO_DATABASE_URL,
    tursoAuthToken: process.env.TURSO_AUTH_TOKEN,
    sqlitePath
  });

  await ensureDatabaseReady(db, {
    demoAuthSeed: true,
    mentorEmail: process.env.MENTOR_EMAIL || 'mentor@pcvl.demo',
    mentorPassword: process.env.MENTOR_PASSWORD || 'MentorDemo#2026',
    learnerEmail: process.env.LEARNER_EMAIL || 'learner@pcvl.demo',
    learnerPassword: process.env.LEARNER_PASSWORD || 'LearnerDemo#2026',
    adminEmail: process.env.ADMIN_EMAIL || 'admin@pcvl.demo',
    adminPassword: process.env.ADMIN_PASSWORD || 'AdminDemo#2026'
  });

  const app = createApp({
    db,
    jwtSecret,
    jwtExpiresIn,
    corsOrigin,
    demoPaymentMode
  });

  app.listen(port, () => {
    console.log(`[pcvl-server] listening on http://localhost:${port} (CORS: ${corsOrigin}, driver: ${db.driver})`);
  });
})();
