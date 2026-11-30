import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import AdmZip from 'adm-zip';
import { openDatabase } from '../src/db/connection.js';
import { initSchema } from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';

const TEST_JWT_SECRET = 'test_only_pcvl_jwt_secret_key_for_e2e_suite_2026';

async function startTestServer(rateLimits = {}) {
  const db = await openDatabase(':memory:');
  await initSchema(db);
  await seedDatabase(db, {
    demoAuthSeed: true,
    mentorEmail: 'mentor@pcvl.demo',
    mentorPassword: 'MentorTestPass#1',
    learnerEmail: 'learner@pcvl.demo',
    learnerPassword: 'LearnerTestPass#1',
    adminEmail: 'admin@pcvl.demo',
    adminPassword: 'AdminTestPass#1'
  });

  const app = createApp({
    db,
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '1h',
    corsOrigin: 'http://localhost:5173',
    demoPaymentMode: true,
    rateLimits
  });

  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        server,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((resClose) => {
            server.close(async () => {
              await db.close();
              resClose();
            });
          })
      });
    });
  });
}

async function api(baseUrl, path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body: json };
}

async function apiMultipart(baseUrl, path, { token, fields = {}, file } = {}) {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) formData.append(k, String(v));
  }
  if (file) {
    formData.append(
      file.fieldName || 'projectZip',
      new Blob([file.buffer], { type: 'application/zip' }),
      file.filename
    );
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body: json };
}

test('PCVL E2E & Security Suite: Auth/RBAC, Phone OTP, Lab Verification, Mentor Sign-off & Revocable Share', async () => {
  const ctx = await startTestServer({ authMax: 100, paymentMax: 100 });
  try {
    // 1. Health & Security Headers / CORS
    const health = await api(ctx.baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

    const badCors = await api(ctx.baseUrl, '/api/courses', {
      headers: { Origin: 'https://malicious.example.com' }
    });
    assert.equal(badCors.status, 403);

    // 2. Auth Signup forces LEARNER role even if ADMIN requested
    const signupRes = await api(ctx.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Alice Student',
        email: 'alice@student.test',
        password: 'Password123!',
        role: 'ADMIN'
      }
    });
    assert.equal(signupRes.status, 201);
    assert.equal(signupRes.body.user.role, 'LEARNER');
    const learnerToken = signupRes.body.token;

    // Second learner for cross-user ownership checks
    const bobRes = await api(ctx.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { fullName: 'Bob Other', email: 'bob@student.test', password: 'Password123!' }
    });
    const bobToken = bobRes.body.token;

    // Wrong password blocked
    const badLogin = await api(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@student.test', password: 'WrongPassword' }
    });
    assert.equal(badLogin.status, 401);

    // RBAC blocks LEARNER from Mentor endpoints
    const mentorBlocked = await api(ctx.baseUrl, '/api/mentor/sessions', { token: learnerToken });
    assert.equal(mentorBlocked.status, 403);

    // Unenrolled learner blocked from starting lab
    const unenrolledLab = await api(ctx.baseUrl, '/api/lab/sessions', {
      method: 'POST',
      token: learnerToken,
      body: { repoUrl: 'https://github.com/alice/mern-app' }
    });
    assert.equal(unenrolledLab.status, 403);

    // 3. Dummy Phone OTP Payment: Expiry, Wrong OTP, Valid Verification & Replay Protection
    const coursesRes = await api(ctx.baseUrl, '/api/courses');
    assert.equal(coursesRes.status, 200);
    assert.equal(coursesRes.body.courses.length, 4);
    const mernCourse = coursesRes.body.courses.find((c) => c.slug === 'complete-mern-stack-development');
    assert.ok(mernCourse);

    // Initiate expired OTP test
    const expInit = await api(ctx.baseUrl, '/api/payments/initiate', {
      method: 'POST',
      token: learnerToken,
      body: { courseId: mernCourse.id, paymentMethod: 'mobile_banking', phoneNumber: '01712345678' }
    });
    assert.equal(expInit.status, 201);
    assert.match(expInit.body.demoOtp, /^\d{6}$/);
    assert.equal(expInit.body.expiresInSeconds, 180);

    // Backdate expiry in DB to verify 180s expiry enforcement
    await ctx.db.run(
      'UPDATE transactions SET otp_expires_at = ? WHERE id = ?',
      [new Date(Date.now() - 5000).toISOString(), expInit.body.transactionId]
    );

    const expVerify = await api(ctx.baseUrl, '/api/payments/verify-otp', {
      method: 'POST',
      token: learnerToken,
      body: { transactionId: expInit.body.transactionId, otp: expInit.body.demoOtp }
    });
    assert.equal(expVerify.status, 400);
    assert.match(expVerify.body.error, /expired/i);

    // Initiate valid payment
    const initPay = await api(ctx.baseUrl, '/api/payments/initiate', {
      method: 'POST',
      token: learnerToken,
      body: { courseId: mernCourse.id, paymentMethod: 'card', phoneNumber: '01712345678' }
    });
    assert.equal(initPay.status, 201);
    assert.equal(initPay.body.phoneMasked, '017****5678');

    // Wrong OTP rejected
    const wrongOtp = initPay.body.demoOtp === '000000' ? '111111' : '000000';
    const failOtp = await api(ctx.baseUrl, '/api/payments/verify-otp', {
      method: 'POST',
      token: learnerToken,
      body: { transactionId: initPay.body.transactionId, otp: wrongOtp }
    });
    assert.equal(failOtp.status, 400);

    // Correct OTP unlocks enrollment
    const passOtp = await api(ctx.baseUrl, '/api/payments/verify-otp', {
      method: 'POST',
      token: learnerToken,
      body: { transactionId: initPay.body.transactionId, otp: initPay.body.demoOtp }
    });
    assert.equal(passOtp.status, 200);
    assert.equal(passOtp.body.transaction.status, 'PAID');
    assert.equal(passOtp.body.enrollment.course_id, mernCourse.id);

    // Replay rejected
    const replayOtp = await api(ctx.baseUrl, '/api/payments/verify-otp', {
      method: 'POST',
      token: learnerToken,
      body: { transactionId: initPay.body.transactionId, otp: initPay.body.demoOtp }
    });
    assert.equal(replayOtp.status, 409);

    // 4. Incident Lab: Start, Log Selection, Failing Fix, Passing Fix + Secret Redaction
    const startLab = await api(ctx.baseUrl, '/api/lab/sessions', {
      method: 'POST',
      token: learnerToken,
      body: { courseId: mernCourse.id, repoUrl: 'https://github.com/alice/mern-project' }
    });
    assert.equal(startLab.status, 201);
    const sessionId = startLab.body.session.id;
    assert.equal(startLab.body.scenario.code, 'SCN-MERN-DB-01');

    // Cross-user isolation check
    const bobSessionRead = await api(ctx.baseUrl, `/api/lab/sessions/${sessionId}`, { token: bobToken });
    assert.equal(bobSessionRead.status, 403);

    // Select error log line as LogEvidence
    const logSelect = await api(ctx.baseUrl, `/api/lab/sessions/${sessionId}/logs`, {
      method: 'POST',
      token: learnerToken,
      body: { logLineIndex: 0, action: 'select', learnerNote: 'wrong_db auth failure' }
    });
    assert.equal(logSelect.status, 200);
    assert.equal(logSelect.body.selectedLogs.length, 1);

    // Unfixed .env fails deterministic verification
    const failVerify = await api(ctx.baseUrl, `/api/lab/sessions/${sessionId}/verify`, {
      method: 'POST',
      token: learnerToken,
      body: { envContent: startLab.body.scenario.initialEnvContent }
    });
    assert.equal(failVerify.status, 200);
    assert.equal(failVerify.body.latestVerificationRun.overallPassed, false);
    assert.equal(failVerify.body.session.evidenceLocked, false);

    // Fixed .env with sensitive JWT_SECRET passes 4/4 and redacts secret in DB/diff
    const secretSentinel = 'super_secret_should_be_redacted_987654';
    const fixedEnv = [
      'NODE_ENV=development',
      'PORT=5000',
      'MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=admin',
      `JWT_SECRET=${secretSentinel}`
    ].join('\n');

    const passVerify = await api(ctx.baseUrl, `/api/lab/sessions/${sessionId}/verify`, {
      method: 'POST',
      token: learnerToken,
      body: { envContent: fixedEnv }
    });
    assert.equal(passVerify.status, 200);
    assert.equal(passVerify.body.latestVerificationRun.overallPassed, true);
    assert.equal(passVerify.body.latestVerificationRun.passedCount, 4);
    assert.equal(passVerify.body.session.evidenceLocked, true);
    assert.equal(passVerify.body.session.attemptCount, 2);

    const diffText = passVerify.body.latestSubmission.unified_diff_redacted;
    assert.ok(diffText.includes('-MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=wrong_db'));
    assert.ok(diffText.includes('+MONGO_URI=mongodb://127.0.0.1:27017/mern_app?authSource=admin'));
    assert.equal(diffText.includes(secretSentinel), false, 'JWT_SECRET must be redacted in diff');
    assert.equal(
      passVerify.body.latestSubmission.submitted_content_redacted.includes(secretSentinel),
      false,
      'JWT_SECRET must be redacted in stored submission'
    );

    // Locked session rejects further verification mutations
    const lockedVerify = await api(ctx.baseUrl, `/api/lab/sessions/${sessionId}/verify`, {
      method: 'POST',
      token: learnerToken,
      body: { envContent: fixedEnv }
    });
    assert.equal(lockedVerify.status, 409);

    // 5. Mentor Rubric Sign-Off & Revocable Competency Report Share Link
    const mentorLogin = await api(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'mentor@pcvl.demo', password: 'MentorTestPass#1' }
    });
    assert.equal(mentorLogin.status, 200);
    assert.equal(mentorLogin.body.user.role, 'MENTOR');
    const mentorToken = mentorLogin.body.token;

    const queueRes = await api(ctx.baseUrl, '/api/mentor/sessions', { token: mentorToken });
    assert.equal(queueRes.status, 200);
    assert.ok(queueRes.body.sessions.some((s) => s.id === sessionId));

    const reviewRes = await api(ctx.baseUrl, `/api/mentor/sessions/${sessionId}/review`, {
      method: 'POST',
      token: mentorToken,
      body: {
        decision: 'PASS',
        scoreDiagnosis: 4,
        scoreFixQuality: 4,
        scoreVerification: 4,
        scoreHygiene: 4,
        rubricNotes: 'Clean diagnosis and fix verified.'
      }
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.body.report.competencyStatus, 'ISSUED');
    const reportId = reviewRes.body.report.id;

    // Non-owner cannot share learner's report
    const bobShare = await api(ctx.baseUrl, `/api/reports/${reportId}/share`, {
      method: 'POST',
      token: bobToken
    });
    assert.equal(bobShare.status, 403);

    // Owner generates share token
    const shareCreate = await api(ctx.baseUrl, `/api/reports/${reportId}/share`, {
      method: 'POST',
      token: learnerToken,
      body: { expiresInDays: 7 }
    });
    assert.equal(shareCreate.status, 201);
    const shareToken = shareCreate.body.shareToken;
    assert.ok(shareToken.length >= 20);

    // Public read-only view succeeds without auth and protects PII/secrets & BR-09 distinction
    const publicRead = await api(ctx.baseUrl, `/api/reports/share/${shareToken}`);
    assert.equal(publicRead.status, 200);
    assert.equal(publicRead.headers.get('cache-control'), 'no-store');
    assert.equal(publicRead.body.report.mentorVerifiedCompetency, true);
    assert.equal(publicRead.body.report.courseCompleted, false);
    assert.equal(JSON.stringify(publicRead.body).includes('alice@student.test'), false);
    assert.equal(JSON.stringify(publicRead.body).includes(secretSentinel), false);

    // Revoke share link immediately blocks subsequent reads
    const revokeRes = await api(ctx.baseUrl, `/api/reports/${reportId}/share`, {
      method: 'DELETE',
      token: learnerToken
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.revoked, true);

    const revokedRead = await api(ctx.baseUrl, `/api/reports/share/${shareToken}`);
    assert.equal(revokedRead.status, 410);
  } finally {
    await ctx.close();
  }
});

test('Rate Limiting enforces 429 on /api/auth and /api/payments/initiate', async () => {
  const ctx = await startTestServer({ authMax: 2, paymentMax: 1 });
  try {
    // /api/auth rate limit (max 2)
    await api(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'learner@pcvl.demo', password: 'LearnerTestPass#1' }
    });
    const login2 = await api(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'learner@pcvl.demo', password: 'LearnerTestPass#1' }
    });
    assert.equal(login2.status, 200);
    const token = login2.body.token;

    const login3 = await api(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'learner@pcvl.demo', password: 'LearnerTestPass#1' }
    });
    assert.equal(login3.status, 429);

    // /api/payments/initiate rate limit (max 1)
    const pay1 = await api(ctx.baseUrl, '/api/payments/initiate', {
      method: 'POST',
      token,
      body: { courseId: 1, paymentMethod: 'card', phoneNumber: '01712345678' }
    });
    assert.equal(pay1.status, 201);

    const pay2 = await api(ctx.baseUrl, '/api/payments/initiate', {
      method: 'POST',
      token,
      body: { courseId: 1, paymentMethod: 'card', phoneNumber: '01712345678' }
    });
    assert.equal(pay2.status, 429);
  } finally {
    await ctx.close();
  }
});

test('Strict MERN-only ZIP validation rejects non-MERN/traversal ZIPs (400) and accepts valid MERN ZIPs (201)', async () => {
  const ctx = await startTestServer({ authMax: 100, paymentMax: 100 });
  const EXPECTED_ERR =
    'Invalid MERN ZIP: Archive must contain valid package.json files with Express/Mongoose and React dependencies.';

  try {
    const loginRes = await api(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'learner@pcvl.demo', password: 'LearnerTestPass#1' }
    });
    assert.equal(loginRes.status, 200);
    const learnerToken = loginRes.body.token;

    const enrollRes = await api(ctx.baseUrl, '/api/courses/1/enroll-demo', {
      method: 'POST',
      token: learnerToken
    });
    assert.equal(enrollRes.status, 201);

    // 1. Dummy non-MERN ZIP without MERN dependencies -> 400
    const nonMernZip = new AdmZip();
    nonMernZip.addFile('README.md', Buffer.from('# Random project'));
    nonMernZip.addFile(
      'package.json',
      Buffer.from(JSON.stringify({ name: 'plain-script', dependencies: { lodash: '^4.17.21' } }))
    );

    const rejectPlain = await apiMultipart(ctx.baseUrl, '/api/lab/sessions', {
      token: learnerToken,
      fields: { courseId: 1 },
      file: { filename: 'non-mern.zip', buffer: nonMernZip.toBuffer() }
    });
    assert.equal(rejectPlain.status, 400);
    assert.equal(rejectPlain.body.error, EXPECTED_ERR);

    // 2. Partial MERN ZIP (Express only, no React/Vite) -> 400
    const partialZip = new AdmZip();
    partialZip.addFile(
      'package.json',
      Buffer.from(JSON.stringify({ name: 'api-only', dependencies: { express: '^4.21.0' } }))
    );

    const rejectPartial = await apiMultipart(ctx.baseUrl, '/api/lab/sessions', {
      token: learnerToken,
      fields: { courseId: 1 },
      file: { filename: 'api-only.zip', buffer: partialZip.toBuffer() }
    });
    assert.equal(rejectPartial.status, 400);
    assert.equal(rejectPartial.body.error, EXPECTED_ERR);

    // 3. Path traversal entry -> 400
    const traversalZip = new AdmZip();
    traversalZip.addFile('evil.txt', Buffer.from('malicious'));
    traversalZip.getEntries()[0].entryName = '../evil.txt';
    traversalZip.addFile(
      'package.json',
      Buffer.from(JSON.stringify({ name: 'mern', dependencies: { express: '^4.21.0', react: '^18.3.0' } }))
    );

    const rejectTraversal = await apiMultipart(ctx.baseUrl, '/api/lab/sessions', {
      token: learnerToken,
      fields: { courseId: 1 },
      file: { filename: 'traversal.zip', buffer: traversalZip.toBuffer() }
    });
    assert.equal(rejectTraversal.status, 400);

    // 4. Valid single-root package.json MERN ZIP -> 201
    const validRootZip = new AdmZip();
    validRootZip.addFile(
      'package.json',
      Buffer.from(
        JSON.stringify({
          name: 'mern-monorepo',
          dependencies: { express: '^4.21.2', react: '^18.3.1' }
        })
      )
    );

    const acceptRoot = await apiMultipart(ctx.baseUrl, '/api/lab/sessions', {
      token: learnerToken,
      fields: { courseId: 1 },
      file: { filename: 'mern-root.zip', buffer: validRootZip.toBuffer() }
    });
    assert.equal(acceptRoot.status, 201);
    assert.equal(acceptRoot.body.scenario.code, 'SCN-MERN-DB-01');
    assert.equal(acceptRoot.body.environment.zip_filename, 'mern-root.zip');

    // 5. Valid split server/package.json + client/package.json MERN ZIP -> 201
    const validSplitZip = new AdmZip();
    validSplitZip.addFile(
      'server/package.json',
      Buffer.from(JSON.stringify({ name: 'server', dependencies: { mongoose: '^8.0.0' } }))
    );
    validSplitZip.addFile(
      'client/package.json',
      Buffer.from(JSON.stringify({ name: 'client', devDependencies: { vite: '^6.0.0' } }))
    );

    const acceptSplit = await apiMultipart(ctx.baseUrl, '/api/lab/sessions', {
      token: learnerToken,
      fields: { courseId: 1 },
      file: { filename: 'mern-split.zip', buffer: validSplitZip.toBuffer() }
    });
    assert.equal(acceptSplit.status, 201);
    assert.equal(acceptSplit.body.environment.zip_filename, 'mern-split.zip');

    // 6. SSLCommerz fallback when SSLCOMMERZ_STORE_ID is unset
    const sslInit = await api(ctx.baseUrl, '/api/payments/sslcommerz/init', {
      method: 'POST',
      token: learnerToken,
      body: { courseId: 1 }
    });
    assert.equal(sslInit.status, 200);
    assert.equal(sslInit.body.fallbackToDummyOtp, true);
  } finally {
    await ctx.close();
  }
});
