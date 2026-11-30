import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { openDatabase } from './connection.js';
import { initSchema } from './schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const INITIAL_ENV_CONTENT = [
  'NODE_ENV=development',
  'PORT=5000',
  'MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=wrong_db',
  'JWT_SECRET=demo_secret'
].join('\n');

export const INITIAL_SERVER_LOGS = [
  {
    index: 0,
    level: 'error',
    text: "✖ MongoServerError: Authentication failed for database 'wrong_db'"
  },
  {
    index: 1,
    level: 'error',
    text: '✖ Error: MongooseServerSelectionError: connection failed'
  },
  {
    index: 2,
    level: 'info',
    text: '[server] API started on port 5000'
  },
  {
    index: 3,
    level: 'info',
    text: '[worker] sandbox running · network isolated'
  }
];

/**
 * Populates roles, demo accounts (when DEMO_AUTH_SEED=true), pathway,
 * 4 catalog courses matching index.html, and allowlisted scenario SCN-MERN-DB-01.
 */
export async function seedDatabase(db, options = {}) {
  const demoSeed = options.demoAuthSeed ?? process.env.DEMO_AUTH_SEED !== 'false';
  const mentorEmail = (options.mentorEmail || process.env.DEMO_MENTOR_EMAIL || 'mentor@pcvl.demo').toLowerCase();
  const mentorPass = options.mentorPassword || process.env.DEMO_MENTOR_PASSWORD || 'MentorDemo#2026';
  const learnerEmail = (options.learnerEmail || process.env.DEMO_LEARNER_EMAIL || 'learner@pcvl.demo').toLowerCase();
  const learnerPass = options.learnerPassword || process.env.DEMO_LEARNER_PASSWORD || 'LearnerDemo#2026';
  const adminEmail = (options.adminEmail || process.env.DEMO_ADMIN_EMAIL || 'admin@pcvl.demo').toLowerCase();
  const adminPass = options.adminPassword || process.env.DEMO_ADMIN_PASSWORD || 'AdminDemo#2026';

  const mentorHash = demoSeed ? bcrypt.hashSync(mentorPass, 10) : null;
  const learnerHash = demoSeed ? bcrypt.hashSync(learnerPass, 10) : null;
  const adminHash = demoSeed ? bcrypt.hashSync(adminPass, 10) : null;

  await db.transaction(async (tx) => {
    const upsertRoleSql = `
      INSERT INTO roles (name, description) VALUES (?, ?)
      ON CONFLICT(name) DO UPDATE SET description = excluded.description
    `;
    await tx.run(upsertRoleSql, ['LEARNER', 'Enrolled student able to complete courses, labs, and share competency reports']);
    await tx.run(upsertRoleSql, ['MENTOR', 'Certified reviewer authorized to inspect Evidence Packs and sign off rubrics']);
    await tx.run(upsertRoleSql, ['ADMIN', 'Platform administrator with audit and full governance visibility']);

    const getRoleId = async (name) => (await tx.get('SELECT id FROM roles WHERE name = ?', [name])).id;

    if (demoSeed) {
      const insertUserSql = `
        INSERT INTO users (full_name, email, password_hash, role_id)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(email) DO NOTHING
      `;

      await tx.run(insertUserSql, ['Demo Mentor (PCVL)', mentorEmail, mentorHash, await getRoleId('MENTOR')]);
      await tx.run(insertUserSql, ['Demo Learner', learnerEmail, learnerHash, await getRoleId('LEARNER')]);
      await tx.run(insertUserSql, ['Demo Admin', adminEmail, adminHash, await getRoleId('ADMIN')]);
    }

    await tx.run(
      `
      INSERT INTO pathways (slug, title, description)
      VALUES (?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET title = excluded.title, description = excluded.description
      `,
      [
        'junior-mern-fullstack',
        'Junior MERN Full-Stack Developer',
        'Production-oriented MongoDB, Express, React, and Node.js debugging and delivery pathway.'
      ]
    );

    const pathwayId = (await tx.get('SELECT id FROM pathways WHERE slug = ?', ['junior-mern-fullstack'])).id;

    const courses = [
      {
        slug: 'complete-mern-stack-development',
        title: 'Complete MERN Stack Development',
        subtitle: 'Build modern web applications from scratch',
        instructor_name: 'John Developer',
        rating: 4.7,
        review_count: 2430,
        price_bdt: 1499,
        original_price_bdt: 3999,
        badge: 'Bestseller',
        thumb_class: 'thumb-one',
        thumb_label: 'MERN STACK',
        is_pcvl_enabled: 1
      },
      {
        slug: 'nodejs-express-mongodb',
        title: 'Node.js, Express & MongoDB',
        subtitle: 'Build reliable REST APIs',
        instructor_name: 'Alex Morgan',
        rating: 4.6,
        review_count: 1120,
        price_bdt: 999,
        original_price_bdt: 2499,
        badge: null,
        thumb_class: 'thumb-two',
        thumb_label: 'NODE.JS',
        is_pcvl_enabled: 1
      },
      {
        slug: 'react-the-complete-guide',
        title: 'React — The Complete Guide',
        subtitle: 'Learn React with hands-on projects',
        instructor_name: 'Sarah Wilson',
        rating: 4.8,
        review_count: 3180,
        price_bdt: 1199,
        original_price_bdt: 2999,
        badge: null,
        thumb_class: 'thumb-three',
        thumb_label: 'REACT',
        is_pcvl_enabled: 0
      },
      {
        slug: 'full-stack-web-developer-bootcamp',
        title: 'Full-Stack Web Developer Bootcamp',
        subtitle: 'Frontend to backend development',
        instructor_name: 'Code Academy',
        rating: 4.7,
        review_count: 1890,
        price_bdt: 1699,
        original_price_bdt: 3999,
        badge: null,
        thumb_class: 'thumb-four',
        thumb_label: 'FULL STACK',
        is_pcvl_enabled: 1
      }
    ];

    const upsertCourseSql = `
      INSERT INTO courses (
        pathway_id, slug, title, subtitle, instructor_name,
        rating, review_count, price_bdt, original_price_bdt,
        badge, thumb_class, thumb_label, is_pcvl_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        title = excluded.title,
        subtitle = excluded.subtitle,
        price_bdt = excluded.price_bdt,
        original_price_bdt = excluded.original_price_bdt,
        is_pcvl_enabled = excluded.is_pcvl_enabled
    `;

    for (const c of courses) {
      await tx.run(upsertCourseSql, [
        pathwayId,
        c.slug,
        c.title,
        c.subtitle,
        c.instructor_name,
        c.rating,
        c.review_count,
        c.price_bdt,
        c.original_price_bdt,
        c.badge,
        c.thumb_class,
        c.thumb_label,
        c.is_pcvl_enabled
      ]);
    }

    await tx.run(
      `
      INSERT INTO scenarios (
        code, pathway_id, title, description, severity, difficulty,
        time_limit_seconds, target_file_path, initial_env_content,
        initial_logs_json, ai_hint, is_allowlisted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        initial_env_content = excluded.initial_env_content,
        initial_logs_json = excluded.initial_logs_json,
        ai_hint = excluded.ai_hint
      `,
      [
        'SCN-MERN-DB-01',
        pathwayId,
        'MongoDB Connection Failure',
        'Your React frontend loads, but API requests fail. The backend cannot establish a connection with MongoDB.',
        'MEDIUM',
        'Medium',
        45 * 60,
        'server/.env',
        INITIAL_ENV_CONTENT,
        JSON.stringify(INITIAL_SERVER_LOGS),
        'Start by checking the database connection configuration and the authentication parameters.',
        1
      ]
    );
  });
}

/**
 * Ensures schema exists and automatically seeds initial catalog/demo data
 * if the users table is empty (ideal for Turso cold starts & local startup).
 */

export const EXTRA_SCENARIOS = [
  {
    code: 'SCN-MERN-CORS-02',
    title: 'CORS Origin Mismatch Failure',
    description: 'Your React Vite app runs on port 5173, but API login and fetch requests fail with CORS policy blocking.',
    severity: 'HIGH',
    difficulty: 'Medium',
    timeLimitSeconds: 45 * 60,
    targetFilePath: 'server/.env',
    initialEnvContent: [
      'NODE_ENV=development',
      'PORT=5000',
      'MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=admin',
      'CORS_ORIGIN=http://localhost:3000',
      'JWT_SECRET=demo_secret'
    ].join('\n'),
    initialLogs: [
      { index: 0, level: 'error', text: "✖ CorsError: Blocked request from origin 'http://localhost:5173' (allowed: 'http://localhost:3000')" },
      { index: 1, level: 'error', text: '✖ ExpressMiddlewareError: Access-Control-Allow-Origin mismatch on POST /api/auth/login' },
      { index: 2, level: 'info', text: '[server] API started on port 5000' },
      { index: 3, level: 'info', text: '[worker] sandbox running · network isolated' }
    ],
    aiHint: 'Compare the frontend Vite dev server origin (http://localhost:5173) against the configured CORS_ORIGIN variable.'
  },
  {
    code: 'SCN-MERN-AUTH-03',
    title: 'JWT Signing Secret Misconfiguration',
    description: 'Users log in successfully, but every subsequent dashboard API request immediately fails with 401 Unauthorized.',
    severity: 'HIGH',
    difficulty: 'Hard',
    timeLimitSeconds: 45 * 60,
    targetFilePath: 'server/.env',
    initialEnvContent: [
      'NODE_ENV=production',
      'PORT=5000',
      'MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=admin',
      'JWT_SECRET=changeme',
      'JWT_EXPIRES_IN=0s'
    ].join('\n'),
    initialLogs: [
      { index: 0, level: 'error', text: '✖ JsonWebTokenError: Weak placeholder JWT_SECRET rejected in production mode' },
      { index: 1, level: 'error', text: '✖ TokenExpiredError: jwt expired immediately (JWT_EXPIRES_IN=0s)' },
      { index: 2, level: 'info', text: '[server] API started on port 5000' },
      { index: 3, level: 'info', text: '[worker] sandbox running · network isolated' }
    ],
    aiHint: 'Inspect JWT_SECRET strength (minimum 16 characters, non-placeholder) and check JWT_EXPIRES_IN token lifetime.'
  }
];

async function upsertExtraScenarios(db) {
  const pathway = await db.get('SELECT id FROM pathways LIMIT 1');
  if (!pathway) return;
  for (const sc of EXTRA_SCENARIOS) {
    await db.run(
      `INSERT INTO scenarios (
        code, pathway_id, title, description, severity, difficulty,
        time_limit_seconds, target_file_path, initial_env_content,
        initial_logs_json, ai_hint, is_allowlisted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(code) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        severity = excluded.severity,
        difficulty = excluded.difficulty,
        initial_env_content = excluded.initial_env_content,
        initial_logs_json = excluded.initial_logs_json,
        ai_hint = excluded.ai_hint,
        is_allowlisted = 1`,
      [
        sc.code,
        pathway.id,
        sc.title,
        sc.description,
        sc.severity,
        sc.difficulty,
        sc.timeLimitSeconds,
        sc.targetFilePath,
        sc.initialEnvContent,
        JSON.stringify(sc.initialLogs),
        sc.aiHint
      ]
    );
  }
}

export async function ensureDatabaseReady(db, options = {}) {
  await initSchema(db);
  await upsertExtraScenarios(db);
  const countRow = await db.get('SELECT COUNT(*) AS cnt FROM users');
  if (Number(countRow?.cnt || 0) > 0) { await upsertExtraScenarios(db); }
  if (!countRow || Number(countRow.cnt) === 0) {
    await seedDatabase(db, options);
  }
}

// Allow running standalone via `npm run seed`
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  const sqlitePath = process.env.SQLITE_PATH
    ? path.resolve(__dirname, '../..', process.env.SQLITE_PATH)
    : path.resolve(__dirname, '../../data/pcvl.sqlite');
  const db = await openDatabase({ sqlitePath });
  await initSchema(db);
  await seedDatabase(db);
  console.log(`[seed] Database initialized and seeded (${db.driver})`);
  await db.close();
}
