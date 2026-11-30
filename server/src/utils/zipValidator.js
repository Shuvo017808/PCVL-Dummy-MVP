import crypto from 'node:crypto';
import AdmZip from 'adm-zip';

export const INVALID_MERN_ZIP_MSG =
  'Invalid MERN ZIP: Archive must contain valid package.json files with Express/Mongoose and React dependencies.';

const MAX_PACKAGE_JSON_BYTES = 1024 * 1024;
const BACKEND_DEPS = ['express', 'mongoose', 'mongodb'];
const FRONTEND_DEPS = ['react', 'vite'];

function hasUnsafeEntryPath(rawName) {
  if (typeof rawName !== 'string' || !rawName || rawName.includes('\0')) return true;
  if (rawName.startsWith('/') || rawName.startsWith('\\') || /^[A-Za-z]:/.test(rawName)) {
    return true;
  }
  const segments = rawName.split(/[\\/]+/);
  return segments.some((seg) => seg === '..');
}

function getAllDependencies(pkg) {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return null;
  const deps = pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {};
  const devDeps = pkg.devDependencies && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {};
  return new Set([...Object.keys(deps), ...Object.keys(devDeps)].map((k) => k.toLowerCase()));
}

function normalizeCandidatePaths(entries) {
  const normalized = entries
    .filter((e) => !e.isDirectory)
    .map((e) => ({
      entry: e,
      path: e.entryName.replace(/\\/g, '/').replace(/\/+$/, '')
    }))
    .filter((item) => !item.path.split('/').includes('node_modules'));

  // Support archives created by zipping a single top-level project folder
  const topSegments = new Set(normalized.map((item) => item.path.split('/')[0]));
  const hasTopRootPackage = normalized.some((item) => item.path === 'package.json');
  const hasDirectSplit = normalized.some(
    (item) => item.path === 'server/package.json' || item.path === 'client/package.json'
  );

  let stripPrefix = '';
  if (!hasTopRootPackage && !hasDirectSplit && topSegments.size === 1) {
    const onlyTop = [...topSegments][0];
    if (onlyTop && normalized.some((item) => item.path.includes('/'))) {
      stripPrefix = `${onlyTop}/`;
    }
  }

  return normalized.map((item) => ({
    entry: item.entry,
    relPath: stripPrefix && item.path.startsWith(stripPrefix) ? item.path.slice(stripPrefix.length) : item.path
  }));
}

/**
 * Validates an uploaded project .zip strictly in memory (never extracts to disk).
 * Rejects path traversal entries and requires valid package.json files containing
 * both backend (express/mongoose/mongodb) and frontend (react/vite) dependencies.
 */
export function validateMernZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: INVALID_MERN_ZIP_MSG };
  }

  let zip;
  let entries;
  try {
    zip = new AdmZip(buffer);
    entries = zip.getEntries();
  } catch {
    return { valid: false, error: INVALID_MERN_ZIP_MSG };
  }

  if (!Array.isArray(entries) || entries.length === 0) {
    return { valid: false, error: INVALID_MERN_ZIP_MSG };
  }

  for (const entry of entries) {
    if (hasUnsafeEntryPath(entry.entryName)) {
      return { valid: false, error: 'Invalid ZIP archive: unsafe path traversal entry detected.' };
    }
  }

  const candidates = normalizeCandidatePaths(entries);
  const allowedTargets = new Set(['package.json', 'server/package.json', 'client/package.json']);
  const packageEntries = candidates.filter((item) => allowedTargets.has(item.relPath));

  if (packageEntries.length === 0) {
    return { valid: false, error: INVALID_MERN_ZIP_MSG };
  }

  let hasBackend = false;
  let hasFrontend = false;
  const matchedFiles = [];

  for (const { entry, relPath } of packageEntries) {
    if (entry.header?.size > MAX_PACKAGE_JSON_BYTES) {
      return { valid: false, error: INVALID_MERN_ZIP_MSG };
    }

    let parsed;
    try {
      const rawJson = entry.getData().toString('utf8');
      parsed = JSON.parse(rawJson);
    } catch {
      return { valid: false, error: INVALID_MERN_ZIP_MSG };
    }

    const depSet = getAllDependencies(parsed);
    if (!depSet) {
      return { valid: false, error: INVALID_MERN_ZIP_MSG };
    }

    matchedFiles.push(relPath);
    if (BACKEND_DEPS.some((d) => depSet.has(d))) hasBackend = true;
    if (FRONTEND_DEPS.some((d) => depSet.has(d))) hasFrontend = true;
  }

  if (!hasBackend || !hasFrontend) {
    return { valid: false, error: INVALID_MERN_ZIP_MSG };
  }

  return {
    valid: true,
    matchedPackageFiles: matchedFiles,
    checksumSha256: crypto.createHash('sha256').update(buffer).digest('hex')
  };
}
