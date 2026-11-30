import crypto from 'node:crypto';
import { createPatch } from 'diff';
import { redactText } from './redactor.js';

const MAX_ENV_BYTES = 16384;
const ENV_LINE_RE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Strictly parses a .env string as plain text without executing code or shell commands.
 */
export function parseEnvText(rawText) {
  if (typeof rawText !== 'string') {
    throw new Error('Submitted .env payload must be plain text.');
  }
  if (Buffer.byteLength(rawText, 'utf8') > MAX_ENV_BYTES) {
    throw new Error('Submitted .env payload exceeds 16 KB limit.');
  }
  if (rawText.includes('\0')) {
    throw new Error('Submitted .env payload contains invalid null bytes.');
  }

  const vars = {};
  const syntaxErrors = [];
  const lines = rawText.split(/\r?\n/);

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) return;

    const match = trimmed.match(ENV_LINE_RE);
    if (!match) {
      syntaxErrors.push({ line: idx + 1, reason: 'Invalid KEY=VALUE syntax' });
      return;
    }

    const key = match[1];
    let val = match[2].trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  });

  return { vars, syntaxErrors };
}

function inspectMongoUri(mongoUri) {
  if (!mongoUri || typeof mongoUri !== 'string') {
    return { validStructure: false, dbName: '', authSource: null, reason: 'MONGO_URI is missing' };
  }
  const schemeMatch = mongoUri.match(/^(mongodb(?:\+srv)?):\/\/([^/?#]+)(\/([^?#]*))?(\?([^#]*))?$/i);
  if (!schemeMatch) {
    return { validStructure: false, dbName: '', authSource: null, reason: 'MONGO_URI must start with mongodb:// or mongodb+srv://' };
  }
  const hostPart = schemeMatch[2] || '';
  const dbName = (schemeMatch[4] || '').trim();
  const queryString = schemeMatch[6] || '';

  if (!hostPart || !dbName) {
    return { validStructure: false, dbName, authSource: null, reason: 'MONGO_URI must include both host and database name' };
  }

  let authSource = null;
  if (queryString) {
    const params = new URLSearchParams(queryString);
    for (const [k, v] of params.entries()) {
      if (k.toLowerCase() === 'authsource') {
        authSource = v.trim();
      }
    }
  }

  return { validStructure: true, dbName, authSource, reason: 'Valid MongoDB URI format' };
}

/**
 * Runs deterministic 4-point inspection for SCN-MERN-DB-01 strictly via in-memory
 * string/regex analysis and generates a redacted unified diff.
 */
export function inspectAndVerifyEnv({ baselineEnv, submittedEnv, scenarioCode = 'SCN-MERN-DB-01' }) {
  const { vars, syntaxErrors } = parseEnvText(submittedEnv);
  const checksumBefore = sha256(baselineEnv);
  const checksumAfter = sha256(submittedEnv);

  const redactedBefore = redactText(baselineEnv);
  const redactedAfter = redactText(submittedEnv);
  const unifiedDiffRedacted = createPatch(
    'server/.env',
    redactedBefore,
    redactedAfter,
    'baseline',
    'submitted'
  );


  if (scenarioCode === 'SCN-MERN-CORS-02') {
    const portNum = Number(vars.PORT);
    const serviceHealthPassed =
      syntaxErrors.length === 0 &&
      Boolean(vars.NODE_ENV && vars.NODE_ENV.trim()) &&
      Number.isInteger(portNum) &&
      portNum >= 1024 &&
      portNum <= 65535 &&
      Boolean(vars.JWT_SECRET && vars.JWT_SECRET.trim());

    const allowedOrigins = String(vars.CORS_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/+$/, ''));
    const corsPassed = serviceHealthPassed && (allowedOrigins.includes('*') || allowedOrigins.includes('http://localhost:5173'));
    const mongoInfo = inspectMongoUri(vars.MONGO_URI);
    const dbReadWritePassed = corsPassed && mongoInfo.validStructure;
    const regressionPassed = dbReadWritePassed && Boolean(vars.CORS_ORIGIN);

    const checks = [
      {
        check_key: 'service_health',
        check_label: 'Service health',
        status: serviceHealthPassed ? 'PASSED' : 'FAILED',
        detail_message: serviceHealthPassed
          ? `Express process configured cleanly on port ${portNum}`
          : 'Invalid .env syntax or missing PORT / JWT_SECRET',
        duration_ms: 38
      },
      {
        check_key: 'api_endpoints',
        check_label: 'API endpoints',
        status: corsPassed ? 'PASSED' : 'FAILED',
        detail_message: corsPassed
          ? "CORS preflight passed for frontend origin 'http://localhost:5173'"
          : `CorsError: Blocked request from origin 'http://localhost:5173' (configured: '${vars.CORS_ORIGIN || 'none'}')`,
        duration_ms: 61
      },
      {
        check_key: 'db_read_write',
        check_label: 'Database read/write',
        status: dbReadWritePassed ? 'PASSED' : 'FAILED',
        detail_message: dbReadWritePassed
          ? `MongoDB connection handshake succeeded for '${mongoInfo.dbName}'`
          : 'Database check skipped until CORS policy allows API traffic',
        duration_ms: 94
      },
      {
        check_key: 'regression_checks',
        check_label: 'Regression checks',
        status: regressionPassed ? 'PASSED' : 'FAILED',
        detail_message: regressionPassed
          ? 'All baseline environment variables intact and no regression detected'
          : 'Regression suite blocked until CORS and API endpoint checks pass',
        duration_ms: 49
      }
    ];
    const passedCount = checks.filter((c) => c.status === 'PASSED').length;
    const overallPassed = passedCount === checks.length;
    const simulatedLogs = overallPassed
      ? [
          { index: 0, level: 'ok', text: "✓ [cors] Allowed origin 'http://localhost:5173' on POST /api/auth/login" },
          { index: 1, level: 'ok', text: `✓ [server] API started on port ${portNum} — GET /api/health 200 OK` },
          { index: 2, level: 'info', text: '[worker] sandbox running · 4/4 deterministic checks passed' }
        ]
      : [
          { index: 0, level: 'error', text: `✖ CorsError: Blocked request from origin 'http://localhost:5173' (allowed: '${vars.CORS_ORIGIN || ''}')` },
          { index: 1, level: 'error', text: '✖ ExpressMiddlewareError: Access-Control-Allow-Origin mismatch on POST /api/auth/login' },
          { index: 2, level: 'info', text: '[worker] sandbox running · verification failed' }
        ];
    return {
      syntaxValid: syntaxErrors.length === 0,
      checksumBefore,
      checksumAfter,
      submittedRedacted: redactedAfter,
      unifiedDiffRedacted,
      overallPassed,
      passedCount,
      totalCount: checks.length,
      checks,
      simulatedLogs
    };
  }

  if (scenarioCode === 'SCN-MERN-AUTH-03') {
    const portNum = Number(vars.PORT);
    const secretVal = String(vars.JWT_SECRET || '').trim();
    const weakSecrets = new Set(['', 'changeme', 'secret', 'demo_secret', '123456', 'jwt_secret']);
    const secretStrong = secretVal.length >= 16 && !weakSecrets.has(secretVal.toLowerCase());
    const expiresVal = String(vars.JWT_EXPIRES_IN || '').trim();
    const expiresValid = /^([1-9][0-9]*)(m|h|d)$/i.test(expiresVal);

    const serviceHealthPassed =
      syntaxErrors.length === 0 &&
      Boolean(vars.NODE_ENV && vars.NODE_ENV.trim()) &&
      Number.isInteger(portNum) &&
      portNum >= 1024 &&
      portNum <= 65535 &&
      secretStrong;

    const apiEndpointsPassed = serviceHealthPassed && expiresValid;
    const mongoInfo = inspectMongoUri(vars.MONGO_URI);
    const dbReadWritePassed = apiEndpointsPassed && mongoInfo.validStructure;
    const regressionPassed = dbReadWritePassed && Boolean(vars.JWT_SECRET) && Boolean(vars.JWT_EXPIRES_IN);

    const checks = [
      {
        check_key: 'service_health',
        check_label: 'Service health',
        status: serviceHealthPassed ? 'PASSED' : 'FAILED',
        detail_message: serviceHealthPassed
          ? 'Strong JWT signing secret verified (length >= 16 chars)'
          : 'JsonWebTokenError: Weak or placeholder JWT_SECRET rejected (requires >= 16 chars)',
        duration_ms: 40
      },
      {
        check_key: 'api_endpoints',
        check_label: 'API endpoints',
        status: apiEndpointsPassed ? 'PASSED' : 'FAILED',
        detail_message: apiEndpointsPassed
          ? `Authenticated routes verified with token TTL '${expiresVal}'`
          : `TokenExpiredError: Invalid or zero TTL JWT_EXPIRES_IN='${expiresVal || 'unset'}' (use e.g. 2h or 1d)`,
        duration_ms: 65
      },
      {
        check_key: 'db_read_write',
        check_label: 'Database read/write',
        status: dbReadWritePassed ? 'PASSED' : 'FAILED',
        detail_message: dbReadWritePassed
          ? `MongoDB session store ready on '${mongoInfo.dbName}'`
          : 'Database session verification blocked until JWT authentication passes',
        duration_ms: 98
      },
      {
        check_key: 'regression_checks',
        check_label: 'Regression checks',
        status: regressionPassed ? 'PASSED' : 'FAILED',
        detail_message: regressionPassed
          ? 'All baseline environment variables intact and no regression detected'
          : 'Regression suite blocked until auth and endpoint checks pass',
        duration_ms: 51
      }
    ];
    const passedCount = checks.filter((c) => c.status === 'PASSED').length;
    const overallPassed = passedCount === checks.length;
    const simulatedLogs = overallPassed
      ? [
          { index: 0, level: 'ok', text: `✓ [auth] JWT signed & verified cleanly (TTL=${expiresVal})` },
          { index: 1, level: 'ok', text: `✓ [server] API started on port ${portNum} — GET /api/dashboard 200 OK` },
          { index: 2, level: 'info', text: '[worker] sandbox running · 4/4 deterministic checks passed' }
        ]
      : [
          { index: 0, level: 'error', text: secretStrong ? `✖ TokenExpiredError: jwt expired immediately (JWT_EXPIRES_IN=${expiresVal})` : '✖ JsonWebTokenError: Weak placeholder JWT_SECRET rejected in production mode' },
          { index: 1, level: 'error', text: '✖ AuthMiddlewareError: 401 Unauthorized on protected route' },
          { index: 2, level: 'info', text: '[worker] sandbox running · verification failed' }
        ];
    return {
      syntaxValid: syntaxErrors.length === 0,
      checksumBefore,
      checksumAfter,
      submittedRedacted: redactedAfter,
      unifiedDiffRedacted,
      overallPassed,
      passedCount,
      totalCount: checks.length,
      checks,
      simulatedLogs
    };
  }

  const portNum = Number(vars.PORT);
  const serviceHealthPassed =
    syntaxErrors.length === 0 &&
    Boolean(vars.NODE_ENV && vars.NODE_ENV.trim()) &&
    Number.isInteger(portNum) &&
    portNum >= 1024 &&
    portNum <= 65535 &&
    Boolean(vars.JWT_SECRET && vars.JWT_SECRET.trim());

  const mongoInfo = inspectMongoUri(vars.MONGO_URI);
  const apiEndpointsPassed = serviceHealthPassed && mongoInfo.validStructure;

  const authSourceLower = mongoInfo.authSource ? mongoInfo.authSource.toLowerCase() : null;
  const authSourceValid =
    authSourceLower === null ||
    authSourceLower === 'admin' ||
    authSourceLower === mongoInfo.dbName.toLowerCase();

  const dbReadWritePassed = apiEndpointsPassed && authSourceValid;
  const regressionPassed =
    dbReadWritePassed &&
    Boolean(vars.NODE_ENV) &&
    Boolean(vars.PORT) &&
    Boolean(vars.MONGO_URI) &&
    Boolean(vars.JWT_SECRET);

  const checks = [
    {
      check_key: 'service_health',
      check_label: 'Service health',
      status: serviceHealthPassed ? 'PASSED' : 'FAILED',
      detail_message: serviceHealthPassed
        ? `Express process configured cleanly on port ${portNum} (${vars.NODE_ENV})`
        : syntaxErrors.length > 0
          ? `Syntax error at line ${syntaxErrors[0].line}: ${syntaxErrors[0].reason}`
          : 'Missing or invalid NODE_ENV, PORT (1024-65535), or JWT_SECRET',
      duration_ms: 42
    },
    {
      check_key: 'api_endpoints',
      check_label: 'API endpoints',
      status: apiEndpointsPassed ? 'PASSED' : 'FAILED',
      detail_message: apiEndpointsPassed
        ? `API routes ready for database '${mongoInfo.dbName}'`
        : mongoInfo.reason,
      duration_ms: 68
    },
    {
      check_key: 'db_read_write',
      check_label: 'Database read/write',
      status: dbReadWritePassed ? 'PASSED' : 'FAILED',
      detail_message: dbReadWritePassed
        ? `MongoDB connection handshake succeeded for '${mongoInfo.dbName}'`
        : authSourceLower === 'wrong_db'
          ? "MongoServerError: Authentication failed for database 'wrong_db'"
          : `MongoServerError: Invalid authSource '${mongoInfo.authSource || ''}'`,
      duration_ms: 115
    },
    {
      check_key: 'regression_checks',
      check_label: 'Regression checks',
      status: regressionPassed ? 'PASSED' : 'FAILED',
      detail_message: regressionPassed
        ? 'All baseline environment variables intact and no regression detected'
        : 'Regression suite blocked until service health and database connectivity pass',
      duration_ms: 54
    }
  ];

  const passedCount = checks.filter((c) => c.status === 'PASSED').length;
  const overallPassed = passedCount === checks.length;

  const simulatedLogs = overallPassed
    ? [
        { index: 0, level: 'ok', text: `✓ [db] Connected to MongoDB database '${mongoInfo.dbName}'` },
        { index: 1, level: 'ok', text: `✓ [server] API started on port ${portNum} — GET /api/health 200 OK` },
        { index: 2, level: 'info', text: '[worker] sandbox running · 4/4 deterministic checks passed' }
      ]
    : [
        {
          index: 0,
          level: 'error',
          text:
            authSourceLower === 'wrong_db'
              ? "✖ MongoServerError: Authentication failed for database 'wrong_db'"
              : `✖ ${checks.find((c) => c.status === 'FAILED')?.detail_message || 'Configuration check failed'}`
        },
        { index: 1, level: 'error', text: '✖ Error: MongooseServerSelectionError: connection failed' },
        { index: 2, level: 'info', text: '[worker] sandbox running · verification failed' }
      ];

  return {
    syntaxValid: syntaxErrors.length === 0,
    checksumBefore,
    checksumAfter,
    submittedRedacted: redactedAfter,
    unifiedDiffRedacted,
    overallPassed,
    passedCount,
    totalCount: checks.length,
    checks,
    simulatedLogs
  };
}
