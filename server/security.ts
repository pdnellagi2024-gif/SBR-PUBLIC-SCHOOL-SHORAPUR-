import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function timingSafeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Still run a dummy comparison to keep timing uniform
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  return { token, tokenHash };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface SignedSessionPayload {
  uid: number;
  role: 'student' | 'teacher' | 'admin';
  code: string;
  iat: number;
  exp: number;
  jti: string;
}

let cachedSigningKey: Buffer | null = null;

function getSessionSigningKey(): Buffer {
  if (cachedSigningKey) return cachedSigningKey;
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    cachedSigningKey = crypto.createHash('sha256').update(`sbr-session-v1:${envSecret}`).digest();
    return cachedSigningKey;
  }
  // Derive deterministic server-only signing key from provisioned project config so sessions
  // survive Cloud Run scale-to-zero cold starts without any hardcoded secrets in code.
  let seedMaterial = '';
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        appId?: string;
        firestoreDatabaseId?: string;
      };
      seedMaterial = `${cfg.projectId || ''}:${cfg.appId || ''}:${cfg.firestoreDatabaseId || ''}`;
    }
  } catch {
    // fallback handled below
  }
  if (!seedMaterial) {
    seedMaterial = `sbr-local-${process.cwd()}`;
  }
  cachedSigningKey = crypto
    .createHash('sha256')
    .update(`sbr-school-portal-session-key-v1:${seedMaterial}`)
    .digest();
  return cachedSigningKey;
}

export function createSignedSessionToken(
  user: { id: number; role: 'student' | 'teacher' | 'admin'; code: string },
  ttlMs = 14 * 24 * 60 * 60 * 1000
): { token: string; tokenHash: string; expiresAt: string } {
  const now = Date.now();
  const exp = now + ttlMs;
  const payload: SignedSessionPayload = {
    uid: user.id,
    role: user.role,
    code: user.code,
    iat: now,
    exp,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(`sbr1.${encodedPayload}`)
    .digest('base64url');
  const token = `sbr1.${encodedPayload}.${sig}`;
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifySignedSessionToken(token: string): SignedSessionPayload | null {
  if (!token || !token.startsWith('sbr1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(`sbr1.${encodedPayload}`)
    .digest('base64url');

  if (!timingSafeStringCompare(providedSig, expectedSig)) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SignedSessionPayload>;
    if (
      typeof decoded.uid !== 'number' ||
      !Number.isInteger(decoded.uid) ||
      decoded.uid <= 0 ||
      (decoded.role !== 'student' && decoded.role !== 'teacher' && decoded.role !== 'admin') ||
      typeof decoded.code !== 'string' ||
      !decoded.code ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now()
    ) {
      return null;
    }
    return decoded as SignedSessionPayload;
  } catch {
    return null;
  }
}

export function isValidPdfBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 5) return false;
  return buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

export function detectImageMime(buf: Buffer): { mime: string; ext: string } | null {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

export function resolveConfinedPath(baseDir: string, filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function sanitizeFilenameDisplay(name: string): string {
  return name.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'document.pdf';
}

export function computeResultGrade(
  subjects: Array<{ subject: string; maxMarks: number; obtainedMarks: number }>
): {
  total_max: number;
  total_obtained: number;
  percentage: number;
  grade: string;
  status: 'Pass' | 'Fail';
} {
  let total_max = 0;
  let total_obtained = 0;
  let allPassed = true;

  for (const s of subjects) {
    const max = Number(s.maxMarks) || 0;
    const obt = Number(s.obtainedMarks) || 0;
    total_max += max;
    total_obtained += obt;
    if (max > 0 && (obt / max) * 100 < 35) {
      allPassed = false;
    }
  }

  const percentage = total_max > 0 ? Number(((total_obtained / total_max) * 100).toFixed(2)) : 0;
  const passed = allPassed && percentage >= 35;

  let grade = 'F';
  if (!passed) {
    grade = 'F';
  } else if (percentage >= 90) {
    grade = 'A+';
  } else if (percentage >= 80) {
    grade = 'A';
  } else if (percentage >= 70) {
    grade = 'B+';
  } else if (percentage >= 60) {
    grade = 'B';
  } else if (percentage >= 50) {
    grade = 'C';
  } else {
    grade = 'D';
  }

  return {
    total_max,
    total_obtained,
    percentage,
    grade,
    status: passed ? 'Pass' : 'Fail',
  };
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function cleanString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Generates the permanent password for a teacher using the official school format:
 * FIRST FOUR LETTERS OF THE TEACHER'S NAME IN CAPITAL LETTERS (after stripping honorific
 * prefixes like Sri/Shri/Smt/Miss/Mr/Mrs/Ms/Dr) + "@2026".
 * Examples: "Shri Prakash" -> "PRAK@2026", "Sunita" -> "SUNI@2026",
 * "Kaveri" -> "KAVE@2026", "Swaroop" -> "SWAR@2026", "Amogh" -> "AMOG@2026".
 */
export function generateTeacherPermanentPassword(fullName: string, teacherCode = ''): string {
  const honorificPattern =
    /^(?:shri|sri|smt|miss|mrs|mr|ms|dr|prof|kumari|kum|master|sr|jr)\.?\s+/i;

  let cleaned = (fullName || '').trim();
  // Strip one or more leading honorific prefixes (e.g., "Dr. Smt. ...")
  for (let i = 0; i < 3; i++) {
    const next = cleaned.replace(honorificPattern, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  // Extract letters from the first meaningful name token (or combined letters if first token is an initial like "R. Kumar")
  const tokens = cleaned
    .split(/[\s.]+/)
    .map((t) => t.replace(/[^a-zA-Z]/g, ''))
    .filter(Boolean);

  let letters = '';
  if (tokens.length > 0) {
    // If the first token has 2+ letters (normal name like "Prakash", "Sunita", "Amogh"), use it;
    // otherwise combine tokens (handles "R. Kumar" -> "RKumar")
    letters = tokens[0].length >= 2 ? tokens[0] : tokens.join('');
  }

  // Fallback if name somehow has < 2 letters
  if (letters.length < 2) {
    const allLetters = cleaned.replace(/[^a-zA-Z]/g, '');
    letters = allLetters.length >= 2 ? allLetters : (teacherCode || 'TCHR').replace(/[^a-zA-Z0-9]/g, '');
  }

  const prefixRaw = letters.slice(0, 4);
  const formattedPrefix = prefixRaw.length > 0 ? prefixRaw.toUpperCase() : 'TCHR';

  return `${formattedPrefix}@2026`;
}

/** Backwards-compatible alias for generateTeacherPermanentPassword. */
export const generateTeacherInitialPassword = generateTeacherPermanentPassword;


