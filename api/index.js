import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/src/db/connection.js';
import { ensureDatabaseReady } from '../server/src/db/seed.js';
import { createApp } from '../server/src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../server/.env') });

let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const jwtSecret = process.env.JWT_SECRET || 'fallback_production_jwt_secret_min32chars_pcvl';
      const sqlitePath = process.env.SQLITE_PATH
        ? path.resolve(__dirname, '..', process.env.SQLITE_PATH)
        : path.resolve(__dirname, '../server/data/pcvl.sqlite');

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

      return createApp({
        db,
        jwtSecret,
        jwtExpiresIn: process.env.JWT_EXPIRES_IN || '2h',
        corsOrigin: process.env.CORS_ORIGIN || '*',
        demoPaymentMode: process.env.DEMO_PAYMENT_MODE === 'true'
      });
    })();
  }
  return appPromise;
}

export default async function handler(req, res) {
  const app = await getApp();
  return app(req, res);
}
