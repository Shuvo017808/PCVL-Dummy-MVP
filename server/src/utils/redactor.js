const SENSITIVE_ENV_KEY_RE = /^([A-Za-z_][A-Za-z0-9_]*(?:SECRET|PASSWORD|PASS|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL)[A-Za-z0-9_]*)\s*=\s*(.*)$/i;
const URI_CREDS_RE = /(mongodb(?:\+srv)?:\/\/)([^/\s:@]+:[^/\s@]+@)/gi;
const TOKEN_PATTERNS = [
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /ghp_[A-Za-z0-9]{10,}/g,
  /github_pat_[A-Za-z0-9_]{10,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /sk_(?:live|test)_[A-Za-z0-9]{10,}/g
];

/**
 * Redacts secret values from plain-text .env snippets, diffs, and logs
 * before persisting to SQLite or returning in evidence packs/reports.
 */
export function redactText(input) {
  if (typeof input !== 'string') return '';
  let lines = input.split(/\r?\n/).map((line) => {
    let sanitized = line.replace(URI_CREDS_RE, '$1[REDACTED_CREDENTIALS]@');
    for (const pattern of TOKEN_PATTERNS) {
      sanitized = sanitized.replace(pattern, '[REDACTED_TOKEN]');
    }
    const keyMatch = sanitized.match(SENSITIVE_ENV_KEY_RE);
    if (keyMatch) {
      return `${keyMatch[1]}=[REDACTED]`;
    }
    return sanitized;
  });
  return lines.join('\n');
}

const SENSITIVE_OBJECT_KEY_RE = /^(password|passwordHash|secret|jwtSecret|otp|otpHash|token|apiKey|authorization|rawContent)$/i;

/**
 * Recursively scrubs secret strings and sensitive fields from structured objects
 * prior to saving SessionEvents or AuditRecords.
 */
export function redactObject(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactObject(item));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_OBJECT_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v);
      }
    }
    return out;
  }
  return value;
}
