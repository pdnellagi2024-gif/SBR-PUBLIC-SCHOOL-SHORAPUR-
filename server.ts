import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import multer from 'multer';
import {
  bumpDataRevision,
  checkDatabaseHealth,
  checkpointAndCloseDatabase,
  computeClassSortOrder,
  db,
  ensureDatabaseConnection,
  initializeDatabase,
  logAdminAudit,
  UPLOAD_GALLERY_DIR,
  UPLOAD_HOMEWORK_DIR,
  UPLOAD_MATERIALS_DIR,
} from './server/database.ts';
import { registerExtendedRoutes } from './server/extendedRoutes.ts';
import { registerLeaveRoutes } from './server/leaveRoutes.ts';
import { registerHallTicketRoutes } from './server/hallTicketRoutes.ts';
import { registerAdminEnhancementsRoutes } from './server/adminEnhancementsRoutes.ts';
import { registerFeeAndSyncRoutes } from './server/feeAndSyncRoutes.ts';
import { registerTransportRoutes } from './server/transportRoutes.ts';
import { registerSignatureRoutes } from './server/signatureRoutes.ts';
import { getLatestPublishedStars, registerStarOfWeekRoutes } from './server/starOfWeekRoutes.ts';
import {
  cleanString,
  computeResultGrade,
  createSignedSessionToken,
  detectImageMime,
  generateTeacherPermanentPassword,
  hashPassword,
  hashToken,
  isIsoDate,
  isValidPdfBuffer,
  resolveConfinedPath,
  sanitizeFilenameDisplay,
  timingSafeStringCompare,
  verifyPassword,
  verifySignedSessionToken,
} from './server/security.ts';
import type { AuthUser, UserRole } from './src/types/school.ts';

initializeDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Security headers (iframe-compatible & Google OAuth popup-compatible)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!req.path.startsWith('/api/')) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
  next();
});

// ============================================================================
// FIRST-PARTY FIREBASE AUTH HANDLER PROXY (/__/auth/*)
// Serves Firebase OAuth handler/iframe on the same origin as the app so
// modern browsers (Chrome 115+, Android Chrome, Safari, installed PWAs) never
// fail Google Sign-In due to third-party cookie/storage partitioning.
// ============================================================================
const FIREBASE_AUTH_UPSTREAM_ORIGIN = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { authDomain?: string };
    const domain = (parsed.authDomain || '').trim();
    if (domain && /^[a-z0-9.-]+\.(firebaseapp\.com|web\.app)$/i.test(domain)) {
      return `https://${domain}`;
    }
  } catch {
    // fallback handled below
  }
  return '';
})();

app.all('/__/auth/*', async (req: Request, res: Response) => {
  if (!FIREBASE_AUTH_UPSTREAM_ORIGIN) {
    res.status(503).send('Firebase Auth domain is not configured.');
    return;
  }

  // Strictly confine proxied path to /__/auth/* (no traversal or open proxy)
  if (!req.path.startsWith('/__/auth/') || req.path.includes('..')) {
    res.status(400).send('Invalid auth path.');
    return;
  }

  try {
    const targetUrl = `${FIREBASE_AUTH_UPSTREAM_ORIGIN}${req.originalUrl}`;
    const forwardHeaders: Record<string, string> = {};
    const accept = req.headers.accept;
    if (typeof accept === 'string') forwardHeaders['accept'] = accept;
    const acceptLang = req.headers['accept-language'];
    if (typeof acceptLang === 'string') forwardHeaders['accept-language'] = acceptLang;
    const cookie = req.headers.cookie;
    if (typeof cookie === 'string') forwardHeaders['cookie'] = cookie;
    const contentType = req.headers['content-type'];
    if (typeof contentType === 'string') forwardHeaders['content-type'] = contentType;
    const userAgent = req.headers['user-agent'];
    if (typeof userAgent === 'string') forwardHeaders['user-agent'] = userAgent;

    const method = req.method.toUpperCase();
    let bodyPayload: string | undefined;
    if (method === 'POST' || method === 'PUT') {
      if (typeof req.body === 'string') {
        bodyPayload = req.body;
      } else if (req.body && Object.keys(req.body).length > 0) {
        if ((contentType || '').includes('application/x-www-form-urlencoded')) {
          const formParams = new URLSearchParams();
          for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
            if (v !== undefined && v !== null) formParams.set(k, String(v));
          }
          bodyPayload = formParams.toString();
        } else {
          bodyPayload = JSON.stringify(req.body);
        }
      }
    }

    const upstream = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: bodyPayload,
      redirect: 'manual',
    });

    res.status(upstream.status);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    const upstreamCt = upstream.headers.get('content-type');
    if (upstreamCt) res.setHeader('Content-Type', upstreamCt);
    const upstreamLocation = upstream.headers.get('location');
    if (upstreamLocation) res.setHeader('Location', upstreamLocation);

    const setCookies =
      typeof (upstream.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
      'function'
        ? (upstream.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : [];
    if (setCookies.length > 0) {
      res.setHeader('Set-Cookie', setCookies);
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    console.error('Firebase auth proxy error:', err);
    res.status(502).send('Unable to reach Google/Firebase authentication handler.');
  }
});

// ============================================================================
// CLOUD RUN HEALTH & LIVENESS PROBES (/health and /api/health)
// ============================================================================
function handleHealthCheck(_req: Request, res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const health = checkDatabaseHealth();
  if (!health.ok) {
    res.status(503).json({
      ok: false,
      status: 'unavailable',
      error: health.error || 'Database unavailable',
      timestamp: new Date().toISOString(),
    });
    return;
  }
  res.json({
    ok: true,
    status: 'healthy',
    uptimeSeconds: Math.round(process.uptime()),
    database: {
      students: health.students,
      teachers: health.teachers,
      classes: health.classes,
    },
    timestamp: new Date().toISOString(),
  });
}

app.get('/health', handleHealthCheck);
app.get('/api/health', handleHealthCheck);

// Ensure SQLite connection is open, disable stale caching on all API routes,
// and bump durable sync revision + flush WAL synchronously before every successful mutation response.
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  const skipRevisionBump =
    req.path.startsWith('/auth/login') ||
    req.path.startsWith('/auth/logout') ||
    req.path.startsWith('/admin/cloud-sync');

  if (isMutation && !skipRevisionBump) {
    let bumped = false;
    const ensureBumpedBeforeSend = () => {
      if (!bumped && res.statusCode >= 200 && res.statusCode < 300) {
        bumped = true;
        bumpDataRevision();
      }
    };
    const origJson = res.json.bind(res);
    res.json = ((body?: unknown) => {
      ensureBumpedBeforeSend();
      return origJson(body);
    }) as typeof res.json;
    res.on('finish', ensureBumpedBeforeSend);
  }

  try {
    ensureDatabaseConnection();
    next();
  } catch (err) {
    console.error('Database readiness middleware error:', err);
    res.status(503).json({
      error: 'The school database is temporarily waking up. Please try again in a few seconds.',
    });
  }
});

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function parseJsonArray<T>(raw: string | null | undefined, fallback: T[] = []): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function loadUserFromSession(userId: number, role: UserRole): AuthUser | null {
  if (role === 'student') {
    const row = db
      .prepare(
        `SELECT s.id, s.student_code, s.full_name, s.roll_number, s.class_id,
                c.name || ' - ' || c.section AS class_name
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(userId) as
      | {
          id: number;
          student_code: string;
          full_name: string;
          roll_number: number;
          class_id: number;
          class_name: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      code: row.student_code,
      name: row.full_name,
      role: 'student',
      classId: row.class_id,
      className: row.class_name,
      rollNumber: row.roll_number,
    };
  }

  if (role === 'teacher') {
    const row = db
      .prepare(
        `SELECT id, teacher_code, full_name, designation, subject_specialization, assigned_class_ids,
                COALESCE(must_change_password, 0) AS must_change_password
         FROM teachers WHERE id = ?`
      )
      .get(userId) as
      | {
          id: number;
          teacher_code: string;
          full_name: string;
          designation: string;
          subject_specialization: string;
          assigned_class_ids: string;
          must_change_password: number;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      code: row.teacher_code,
      name: row.full_name,
      role: 'teacher',
      designation: row.designation || 'Assistant Teacher',
      subjectSpecialization: row.subject_specialization,
      assignedClassIds: parseJsonArray<number>(row.assigned_class_ids, []),
      mustChangePassword: false,
    };
  }

  if (role === 'admin') {
    const row = db
      .prepare(`SELECT id, admin_code, full_name, designation FROM administrators WHERE id = ?`)
      .get(userId) as
      | { id: number; admin_code: string; full_name: string; designation: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      code: row.admin_code,
      name: row.full_name,
      role: 'admin',
      designation: row.designation,
    };
  }

  return null;
}

function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    next();
    return;
  }

  const tokenHash = hashToken(token);

  // Always reject explicitly logged-out tokens
  try {
    const revoked = db
      .prepare(`SELECT 1 FROM revoked_sessions WHERE token_hash = ?`)
      .get(tokenHash);
    if (revoked) {
      next();
      return;
    }
  } catch {
    // ignore if table not yet initialized
  }

  const session = db
    .prepare(`SELECT token_hash, user_id, role, expires_at FROM sessions WHERE token_hash = ?`)
    .get(tokenHash) as
    | { token_hash: string; user_id: number; role: UserRole; expires_at: string }
    | undefined;

  if (session) {
    if (new Date(session.expires_at).getTime() < Date.now()) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
      next();
      return;
    }

    const user = loadUserFromSession(session.user_id, session.role);
    if (user) {
      req.user = user;
      req.tokenHash = tokenHash;
    }
    next();
    return;
  }

  // Fallback after Cloud Run cold start / container restart: verify HMAC-signed session token
  const verified = verifySignedSessionToken(token);
  if (!verified) {
    next();
    return;
  }

  const user = loadUserFromSession(verified.uid, verified.role);
  if (user && user.code.toUpperCase() === verified.code.toUpperCase()) {
    // Re-hydrate session row in local SQLite automatically
    try {
      db.prepare(
        `INSERT OR REPLACE INTO sessions (token_hash, user_id, user_code, role, expires_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(tokenHash, user.id, user.code, user.role, new Date(verified.exp).toISOString());
    } catch {
      // non-fatal
    }
    req.user = user;
    req.tokenHash = tokenHash;
  }
  next();
}

function requireAuth(roles?: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    attachOptionalAuth(req, res, () => {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
        return;
      }
      if (roles && !roles.includes(req.user.role)) {
        res.status(403).json({ error: 'You do not have permission to perform this action.' });
        return;
      }
      next();
    });
  };
}

function teacherCanManageClass(user: AuthUser, classId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'teacher') {
    return (user.assignedClassIds || []).includes(classId);
  }
  return false;
}

function createSessionForUser(user: AuthUser): string {
  // Clean up expired sessions periodically
  db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(new Date().toISOString());
  const { token, tokenHash, expiresAt } = createSignedSessionToken(user);
  db.prepare(
    `INSERT OR REPLACE INTO sessions (token_hash, user_id, user_code, role, expires_at) VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, user.id, user.code, user.role, expiresAt);
  return token;
}

function isSafeRelativeAssetUrl(value: string): boolean {
  if (!value) return true;
  if (value.includes('..') || value.includes('\\')) return false;
  return value.startsWith('/api/files/photos/') || value.startsWith('/assets/');
}

function isValidEmailOptional(value: string): boolean {
  if (!value) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidPhoneOptional(value: string): boolean {
  if (!value) return true;
  const digits = value.replace(/[^0-9]/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

function formatSchoolInfo(row: Record<string, unknown>) {
  return {
    id: row.id,
    school_name: row.school_name,
    full_name: row.full_name,
    motto: row.motto || 'Quality Education, Strong Values, Bright Futures.',
    location: row.location,
    established_year: row.established_year,
    affiliation: row.affiliation,
    about: row.about,
    vision: row.vision,
    mission: row.mission,
    principal_name: row.principal_name,
    principal_qualification: row.principal_qualification,
    principal_message: row.principal_message,
    facilities: parseJsonArray<string>(String(row.facilities_json || '[]')),
    academic_activities: parseJsonArray<string>(String(row.academic_activities_json || '[]')),
    achievements: parseJsonArray<string>(String(row.achievements_json || '[]')),
    poster_url: String(row.poster_url || ''),
    logo_url: String(row.logo_url || ''),
    phone: row.phone,
    whatsapp: row.whatsapp || row.phone || '7795315210',
    email: row.email,
    website: row.website,
    address: row.address,
    office_hours: row.office_hours,
    weekly_holiday: row.weekly_holiday || 'Monday',
    updated_at: row.updated_at,
  };
}

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================

app.get('/api/auth/admin-status', (_req, res) => {
  const envPasscode = getEnvAdminPasscode();
  const adminCount = (
    db.prepare(`SELECT COUNT(*) AS c FROM administrators`).get() as { c: number }
  ).c;
  res.json({
    envManaged: envPasscode.length > 0,
    needsSetup: envPasscode.length === 0 && adminCount === 0,
  });
});

app.post('/api/auth/admin-setup', (req, res) => {
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode.length > 0) {
    res
      .status(409)
      .json({ error: 'Administrator passcode is managed via server environment settings.' });
    return;
  }

  const fullName = cleanString(req.body?.full_name, 100) || 'Principal / School Administrator';
  const email = cleanString(req.body?.email, 120) || 'admin@sbrpublicshorapur.edu.in';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (password.length < 8 || password.length > 128) {
    res
      .status(400)
      .json({ error: 'Administrator password must be between 8 and 128 characters.' });
    return;
  }

  const passwordHash = hashPassword(password);

  try {
    const setupTx = db.transaction(() => {
      const existing = (
        db.prepare(`SELECT COUNT(*) AS c FROM administrators`).get() as { c: number }
      ).c;
      if (existing > 0) {
        return null;
      }
      const result = db
        .prepare(
          `INSERT INTO administrators (admin_code, full_name, designation, email, password_hash)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run('SBR-ADM-01', fullName, 'Chief School Administrator', email, passwordHash);
      return Number(result.lastInsertRowid);
    });

    const newAdminId = setupTx();
    if (!newAdminId) {
      res.status(409).json({
        error: 'Administrator account has already been configured. Please sign in normally.',
      });
      return;
    }

    const user = loadUserFromSession(newAdminId, 'admin');
    if (!user) {
      res.status(500).json({ error: 'Unable to initialize administrator session.' });
      return;
    }
    const token = createSessionForUser(user);
    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Admin setup error:', err);
    res.status(500).json({ error: 'Failed to configure administrator account.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const role = req.body?.role as UserRole;
  const identifier = cleanString(req.body?.identifier, 64).toUpperCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!['student', 'teacher', 'admin'].includes(role)) {
    res.status(400).json({ error: 'Invalid portal role selected.' });
    return;
  }
  if (!identifier || !password) {
    res.status(400).json({ error: 'Please enter both your ID and password.' });
    return;
  }

  if (role === 'student') {
    const row = db
      .prepare(`SELECT id, password_hash, status FROM students WHERE UPPER(student_code) = ?`)
      .get(identifier) as { id: number; password_hash: string; status: string } | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid Student ID or password.' });
      return;
    }
    if (row.status === 'Inactive') {
      res.status(403).json({ error: 'This student account is currently inactive. Please contact the school office.' });
      return;
    }
    const user = loadUserFromSession(row.id, 'student');
    if (!user) {
      res.status(401).json({ error: 'Student account is unavailable.' });
      return;
    }
    const token = createSessionForUser(user);
    res.json({ token, user });
    return;
  }

  if (role === 'teacher') {
    const row = db
      .prepare(`SELECT id, password_hash, status FROM teachers WHERE UPPER(teacher_code) = ?`)
      .get(identifier) as { id: number; password_hash: string; status: string } | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid Teacher ID or password.' });
      return;
    }
    if (row.status === 'Inactive') {
      res.status(403).json({ error: 'This teacher account is currently inactive. Please contact the school office.' });
      return;
    }
    const user = loadUserFromSession(row.id, 'teacher');
    if (!user) {
      res.status(401).json({ error: 'Teacher account is unavailable.' });
      return;
    }
    const token = createSessionForUser(user);
    res.json({ token, user });
    return;
  }

  // Administrator login
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode.length > 0) {
    if (identifier !== 'SBR-ADM-01' && identifier !== 'ADMIN') {
      res.status(401).json({ error: 'Invalid Administrator ID or passcode.' });
      return;
    }
    if (!timingSafeStringCompare(password, envPasscode)) {
      res.status(401).json({ error: 'Invalid Administrator ID or passcode.' });
      return;
    }
    let adminRow = db
      .prepare(`SELECT id FROM administrators WHERE UPPER(admin_code) = 'SBR-ADM-01'`)
      .get() as { id: number } | undefined;
    if (!adminRow) {
      const inserted = db
        .prepare(
          `INSERT INTO administrators (admin_code, full_name, designation, email, password_hash)
           VALUES ('SBR-ADM-01', 'Principal / School Administrator', 'Chief School Administrator', 'admin@sbrpublicshorapur.edu.in', ?)`
        )
        .run('env-managed');
      adminRow = { id: Number(inserted.lastInsertRowid) };
    }
    const user = loadUserFromSession(adminRow.id, 'admin');
    if (!user) {
      res.status(500).json({ error: 'Unable to load administrator account.' });
      return;
    }
    const token = createSessionForUser(user);
    res.json({ token, user });
    return;
  }

  const adminRow = db
    .prepare(`SELECT id, password_hash FROM administrators WHERE UPPER(admin_code) = ?`)
    .get(identifier) as { id: number; password_hash: string } | undefined;
  if (!adminRow) {
    const totalAdmins = (
      db.prepare(`SELECT COUNT(*) AS c FROM administrators`).get() as { c: number }
    ).c;
    if (totalAdmins === 0) {
      res.status(400).json({
        error: 'Administrator password has not been set up yet. Complete first-run setup first.',
      });
      return;
    }
    res.status(401).json({ error: 'Invalid Administrator ID or password.' });
    return;
  }
  if (!verifyPassword(password, adminRow.password_hash)) {
    res.status(401).json({ error: 'Invalid Administrator ID or password.' });
    return;
  }
  const user = loadUserFromSession(adminRow.id, 'admin');
  if (!user) {
    res.status(401).json({ error: 'Administrator account is unavailable.' });
    return;
  }
  const token = createSessionForUser(user);
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth(), (req: AuthedRequest, res) => {
  // Sliding session renewal & transparent upgrade to restart-resilient signed token
  let refreshedToken: string | undefined;
  const authHeader = req.headers.authorization || '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (req.user) {
    const parsedSigned = verifySignedSessionToken(rawToken);
    const shouldRotate =
      !parsedSigned || parsedSigned.exp - Date.now() < 7 * 24 * 60 * 60 * 1000;

    if (shouldRotate) {
      refreshedToken = createSessionForUser(req.user);
    } else if (req.tokenHash) {
      const extendedExpiry = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare(`UPDATE sessions SET expires_at = ? WHERE token_hash = ?`).run(
        extendedExpiry,
        req.tokenHash
      );
    }
  }
  res.json({ user: req.user, ...(refreshedToken ? { refreshedToken } : {}) });
});

app.post('/api/auth/logout', requireAuth(), (req: AuthedRequest, res) => {
  if (req.tokenHash) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.tokenHash);
    db.prepare(`INSERT OR IGNORE INTO revoked_sessions (token_hash) VALUES (?)`).run(
      req.tokenHash
    );
  }
  res.json({ success: true });
});

app.post('/api/auth/change-password', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.role === 'teacher') {
    res.status(403).json({
      error:
        'Teacher accounts use the permanent school-assigned password format and do not require password changes.',
    });
    return;
  }

  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    return;
  }

  if (user.role === 'admin' && getEnvAdminPasscode().length > 0) {
    res.status(400).json({
      error: 'Administrator passcode is managed through server environment settings.',
    });
    return;
  }

  const table = user.role === 'student' ? 'students' : 'administrators';

  const row = db.prepare(`SELECT password_hash FROM ${table} WHERE id = ?`).get(user.id) as
    | { password_hash: string }
    | undefined;
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  if (newPassword === currentPassword) {
    res.status(400).json({ error: 'New password must be different from your current password.' });
    return;
  }

  db.prepare(`UPDATE ${table} SET password_hash = ? WHERE id = ?`).run(
    hashPassword(newPassword),
    user.id
  );

  bumpDataRevision();
  const updatedUser = loadUserFromSession(user.id, user.role);
  res.json({ success: true, user: updatedUser || { ...user, mustChangePassword: false } });
});

// ============================================================================
// PUBLIC ROUTES (Safe institutional info, zero student PII)
// ============================================================================

app.get('/api/public/home', (_req, res) => {
  const infoRow = db.prepare(`SELECT * FROM school_info WHERE id = 1`).get() as Record<
    string,
    unknown
  >;
  const announcements = db
    .prepare(
      `SELECT id, title, message, category, target_audience, class_id, is_pinned,
              published_by_name, published_by_role, created_at
       FROM notifications
       WHERE target_audience = 'All'
       ORDER BY is_pinned DESC, created_at DESC
       LIMIT 12`
    )
    .all();

  const classes = db
    .prepare(
      `SELECT id, name, section, academic_year, room_no FROM classes ORDER BY sort_order ASC, name ASC, section ASC`
    )
    .all();

  const gallery = db
    .prepare(
      `SELECT id, title, category, description, event_date, image_url, uploaded_by, created_at
       FROM gallery
       ORDER BY event_date DESC, id DESC
       LIMIT 6`
    )
    .all();

  const upcomingExams = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM examinations WHERE exam_date >= date('now')`)
      .get() as { c: number }
  ).c;

  const totalClasses = classes.length;
  const totalMaterials = (
    db.prepare(`SELECT COUNT(*) AS c FROM study_materials`).get() as { c: number }
  ).c;
  const totalGallery = (db.prepare(`SELECT COUNT(*) AS c FROM gallery`).get() as { c: number }).c;
  const starOfTheWeek = getLatestPublishedStars();

  res.json({
    schoolInfo: formatSchoolInfo(infoRow),
    announcements,
    classes,
    gallery,
    starOfTheWeek,
    stats: {
      totalClasses,
      upcomingExams,
      totalMaterials,
      totalGallery,
    },
  });
});

app.get('/api/about', (_req, res) => {
  const row = db.prepare(`SELECT * FROM school_info WHERE id = 1`).get() as Record<string, unknown>;
  res.json({ schoolInfo: formatSchoolInfo(row) });
});

app.put('/api/about', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  const schoolName = cleanString(b.school_name, 120) || 'SBR PUBLIC SCHOOL';
  const fullName =
    cleanString(b.full_name, 200) || 'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR';
  const motto =
    cleanString(b.motto, 200) || 'Quality Education, Strong Values, Bright Futures.';
  const location = cleanString(b.location, 160) || 'Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India';
  const establishedYear = cleanString(b.established_year, 20) || '1903';
  const affiliation = cleanString(b.affiliation, 200);
  const about = cleanString(b.about, 4000);
  const vision = cleanString(b.vision, 1500);
  const mission = cleanString(b.mission, 1500);
  const principalName = cleanString(b.principal_name, 120);
  const principalQualification = cleanString(b.principal_qualification, 160);
  const principalMessage = cleanString(b.principal_message, 2500);
  const facilities = Array.isArray(b.facilities)
    ? b.facilities.map((x: unknown) => cleanString(x, 200)).filter(Boolean).slice(0, 25)
    : [];
  const academicActivities = Array.isArray(b.academic_activities)
    ? b.academic_activities.map((x: unknown) => cleanString(x, 200)).filter(Boolean).slice(0, 25)
    : [];
  const achievements = Array.isArray(b.achievements)
    ? b.achievements.map((x: unknown) => cleanString(x, 240)).filter(Boolean).slice(0, 25)
    : [];
  const posterUrl = cleanString(b.poster_url, 260);
  const logoUrl = cleanString(b.logo_url, 260);
  const phone = cleanString(b.phone, 120);
  const whatsapp = cleanString(b.whatsapp, 120) || phone;
  const email = cleanString(b.email, 120);
  const website = cleanString(b.website, 240);
  const address = cleanString(b.address, 400);
  const officeHours = cleanString(b.office_hours, 200);
  const weeklyHoliday = cleanString(b.weekly_holiday, 60) || 'Monday';

  if (!isSafeRelativeAssetUrl(posterUrl) || !isSafeRelativeAssetUrl(logoUrl)) {
    res.status(400).json({ error: 'Poster and logo must be uploaded through the school image uploader.' });
    return;
  }
  if (!isValidEmailOptional(email)) {
    res.status(400).json({ error: 'Please enter a valid official school email address.' });
    return;
  }

  db.prepare(
    `UPDATE school_info SET
      school_name = ?, full_name = ?, motto = ?, location = ?, established_year = ?, affiliation = ?,
      about = ?, vision = ?, mission = ?, principal_name = ?, principal_qualification = ?,
      principal_message = ?, facilities_json = ?, academic_activities_json = ?, achievements_json = ?,
      poster_url = ?, logo_url = ?,
      phone = ?, whatsapp = ?, email = ?, website = ?, address = ?, office_hours = ?, weekly_holiday = ?,
      updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    schoolName,
    fullName,
    motto,
    location,
    establishedYear,
    affiliation,
    about,
    vision,
    mission,
    principalName,
    principalQualification,
    principalMessage,
    JSON.stringify(facilities),
    JSON.stringify(academicActivities),
    JSON.stringify(achievements),
    posterUrl,
    logoUrl,
    phone,
    whatsapp,
    email,
    website,
    address,
    officeHours,
    weeklyHoliday
  );

  logAdminAudit(
    req.user!.code,
    req.user!.name,
    'UPDATE_SCHOOL_INFO',
    'school_info',
    '1',
    `Updated school information (${schoolName})`
  );

  const updated = db.prepare(`SELECT * FROM school_info WHERE id = 1`).get() as Record<
    string,
    unknown
  >;
  res.json({ schoolInfo: formatSchoolInfo(updated) });
});

// ============================================================================
// DASHBOARD SUMMARY (ROLE-SCOPED)
// ============================================================================

app.get('/api/dashboard/summary', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  const todayStr = new Date().toISOString().slice(0, 10);

  if (user.role === 'admin') {
    const totalStudents = (db.prepare(`SELECT COUNT(*) AS c FROM students`).get() as { c: number })
      .c;
    const totalTeachers = (db.prepare(`SELECT COUNT(*) AS c FROM teachers`).get() as { c: number })
      .c;
    const totalClasses = (db.prepare(`SELECT COUNT(*) AS c FROM classes`).get() as { c: number }).c;
    const totalMaterials = (
      db.prepare(`SELECT COUNT(*) AS c FROM study_materials`).get() as { c: number }
    ).c;
    const totalGallery = (db.prepare(`SELECT COUNT(*) AS c FROM gallery`).get() as { c: number }).c;
    const upcomingExams = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM examinations WHERE exam_date >= ?`)
        .get(todayStr) as { c: number }
    ).c;

    const latestAttDateRow = db
      .prepare(`SELECT MAX(date) AS d FROM attendance`)
      .get() as { d: string | null };
    let todayAttendanceRate: number | null = null;
    if (latestAttDateRow?.d) {
      const attStats = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present
           FROM attendance WHERE date = ?`
        )
        .get(latestAttDateRow.d) as { total: number; present: number };
      if (attStats.total > 0) {
        todayAttendanceRate = Number(((attStats.present / attStats.total) * 100).toFixed(1));
      }
    }

    const totalNonTeachingStaff = (
      db.prepare(`SELECT COUNT(*) AS c FROM non_teaching_staff`).get() as { c: number }
    ).c;

    res.json({
      role: 'admin',
      summary: {
        totalStudents,
        totalTeachers,
        totalNonTeachingStaff,
        totalClasses,
        totalMaterials,
        totalGallery,
        upcomingExams,
        todayAttendanceRate,
      },
    });
    return;
  }

  if (user.role === 'teacher') {
    const classIds = user.assignedClassIds || [];
    let assignedStudents = 0;
    let activeHomework = 0;
    let materialsCount = 0;
    if (classIds.length > 0) {
      const placeholders = classIds.map(() => '?').join(',');
      assignedStudents = (
        db
          .prepare(`SELECT COUNT(*) AS c FROM students WHERE class_id IN (${placeholders})`)
          .get(...classIds) as { c: number }
      ).c;
      activeHomework = (
        db
          .prepare(`SELECT COUNT(*) AS c FROM homework WHERE class_id IN (${placeholders})`)
          .get(...classIds) as { c: number }
      ).c;
      materialsCount = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM study_materials WHERE class_id IN (${placeholders}) OR class_id IS NULL`
          )
          .get(...classIds) as { c: number }
      ).c;
    }
    res.json({
      role: 'teacher',
      summary: {
        assignedClassesCount: classIds.length,
        assignedStudents,
        activeHomework,
        materialsCount,
      },
    });
    return;
  }

  // Student dashboard summary (own data only)
  const attStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
       FROM attendance WHERE student_id = ?`
    )
    .get(user.id) as { total: number; present: number; absent: number; leave_days: number };

  const attendancePercentage =
    attStats.total > 0 ? Number(((attStats.present / attStats.total) * 100).toFixed(1)) : 100;

  const homeworkCount = (
    db.prepare(`SELECT COUNT(*) AS c FROM homework WHERE class_id = ?`).get(user.classId) as {
      c: number;
    }
  ).c;

  const upcomingExams = (
    db
      .prepare(`SELECT COUNT(*) AS c FROM examinations WHERE class_id = ? AND exam_date >= ?`)
      .get(user.classId, todayStr) as { c: number }
  ).c;

  const latestResult = db
    .prepare(
      `SELECT exam_name, percentage, grade, status FROM results WHERE student_id = ? ORDER BY updated_at DESC LIMIT 1`
    )
    .get(user.id) as
    | { exam_name: string; percentage: number; grade: string; status: string }
    | undefined;

  res.json({
    role: 'student',
    summary: {
      attendancePercentage,
      presentDays: attStats.present || 0,
      totalAttendanceDays: attStats.total || 0,
      homeworkCount,
      upcomingExams,
      latestResult: latestResult || null,
    },
  });
});

// ============================================================================
// CLASSES & SECTIONS
// ============================================================================

app.get('/api/classes', attachOptionalAuth, (req: AuthedRequest, res) => {
  const user = req.user;
  if (user?.role === 'teacher') {
    const ids = user.assignedClassIds || [];
    if (ids.length === 0) {
      res.json({ classes: [] });
      return;
    }
    const placeholders = ids.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.section, c.academic_year, c.class_teacher_id, c.room_no,
                t.full_name AS class_teacher_name,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
         FROM classes c
         LEFT JOIN teachers t ON t.id = c.class_teacher_id
          WHERE c.id IN (${placeholders})
          ORDER BY c.sort_order ASC, c.name ASC, c.section ASC`
      )
      .all(...ids);
    res.json({ classes: rows });
    return;
  }

  if (user?.role === 'student') {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.section, c.academic_year, c.class_teacher_id, c.room_no,
                t.full_name AS class_teacher_name
         FROM classes c
         LEFT JOIN teachers t ON t.id = c.class_teacher_id
         WHERE c.id = ?`
      )
      .all(user.classId);
    res.json({ classes: rows });
    return;
  }

  if (user?.role === 'admin') {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.section, c.academic_year, c.class_teacher_id, c.room_no,
                t.full_name AS class_teacher_name,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
         FROM classes c
         LEFT JOIN teachers t ON t.id = c.class_teacher_id
         ORDER BY c.sort_order ASC, c.name ASC, c.section ASC`
      )
      .all();
    res.json({ classes: rows });
    return;
  }

  // Public minimal list for timetable/exam selectors (no student counts)
  const rows = db
    .prepare(
      `SELECT id, name, section, academic_year, room_no FROM classes ORDER BY sort_order ASC, name ASC, section ASC`
    )
    .all();
  res.json({ classes: rows });
});

app.post('/api/classes', requireAuth(['admin']), (req, res) => {
  const name = cleanString(req.body?.name, 60);
  const section = cleanString(req.body?.section, 20).toUpperCase();
  const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
  const roomNo = cleanString(req.body?.room_no, 40);
  const classTeacherId = req.body?.class_teacher_id ? Number(req.body.class_teacher_id) : null;
  const sortOrder = computeClassSortOrder(name);

  if (!name || !section) {
    res.status(400).json({ error: 'Class name and section are required.' });
    return;
  }

  try {
    const result = db
      .prepare(
        `INSERT INTO classes (name, section, academic_year, class_teacher_id, room_no, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name, section, academicYear, classTeacherId, roomNo, sortOrder);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'This class and section already exists.' });
      return;
    }
    res.status(500).json({ error: 'Unable to create class.' });
  }
});

app.put('/api/classes/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const name = cleanString(req.body?.name, 60);
  const section = cleanString(req.body?.section, 20).toUpperCase();
  const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
  const roomNo = cleanString(req.body?.room_no, 40);
  const classTeacherId = req.body?.class_teacher_id ? Number(req.body.class_teacher_id) : null;
  const sortOrder = computeClassSortOrder(name);

  if (!id || !name || !section) {
    res.status(400).json({ error: 'Class name and section are required.' });
    return;
  }

  try {
    db.prepare(
      `UPDATE classes SET name = ?, section = ?, academic_year = ?, class_teacher_id = ?, room_no = ?, sort_order = ? WHERE id = ?`
    ).run(name, section, academicYear, classTeacherId, roomNo, sortOrder, id);
    res.json({ success: true });
  } catch {
    res.status(400).json({ error: 'Unable to update class (check for duplicate name/section).' });
  }
});

app.delete('/api/classes/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const studentCount = (
    db.prepare(`SELECT COUNT(*) AS c FROM students WHERE class_id = ?`).get(id) as { c: number }
  ).c;
  if (studentCount > 0) {
    res.status(400).json({
      error: `Cannot delete this class while ${studentCount} student(s) are enrolled. Reassign students first.`,
    });
    return;
  }
  db.prepare(`DELETE FROM classes WHERE id = ?`).run(id);
  res.json({ success: true });
});

// ============================================================================
// STUDENTS (STRICT PRIVACY & RBAC)
// ============================================================================

app.get('/api/students/me', requireAuth(['student']), (req: AuthedRequest, res) => {
  const row = db
    .prepare(
      `SELECT s.id, s.student_code, s.admission_number, s.full_name, s.father_name, s.mother_name,
              s.roll_number, s.class_id, c.name AS class_name, c.section,
              COALESCE(NULLIF(s.academic_year, ''), c.academic_year, '2026-2027') AS academic_year,
              s.dob, s.gender, s.religion, s.caste, s.guardian_name, s.guardian_phone,
              s.student_mobile, s.email, s.address, s.blood_group,
              s.previous_school, s.previous_class, s.admission_date, s.photo_url,
              s.additional_info, s.status, s.created_at
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(req.user!.id);
  if (!row) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }
  res.json({ student: row });
});

app.get('/api/students', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classIdParam = req.query.class_id ? Number(req.query.class_id) : null;
  const classNameParam = cleanString(req.query.class_name, 60);
  const sectionParam = cleanString(req.query.section, 20).toUpperCase();
  const statusParam = cleanString(req.query.status, 30);
  const search = cleanString(req.query.search, 80).toLowerCase();

  let sql = `
    SELECT s.id, s.student_code, s.admission_number, s.full_name,
           COALESCE(NULLIF(s.father_name, ''), s.guardian_name, '') AS father_name,
           s.mother_name, s.roll_number, s.class_id,
           c.name AS class_name, c.section,
           COALESCE(NULLIF(s.academic_year, ''), c.academic_year, '2026-2027') AS academic_year,
           s.dob, s.gender, s.religion, s.caste,
           s.guardian_name, s.guardian_phone, s.student_mobile, s.email,
           s.address, s.blood_group,
           s.previous_school, s.previous_class, s.admission_date, s.photo_url,
           s.additional_info, s.status, s.created_at
    FROM students s
    JOIN classes c ON c.id = s.class_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (user.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (allowed.length === 0) {
      res.json({ students: [] });
      return;
    }
    if (classIdParam && !allowed.includes(classIdParam)) {
      res.status(403).json({ error: 'You are not authorized to view students of this class.' });
      return;
    }
    const placeholders = allowed.map(() => '?').join(',');
    sql += ` AND s.class_id IN (${placeholders})`;
    params.push(...allowed);
  }

  if (classIdParam) {
    sql += ` AND s.class_id = ?`;
    params.push(classIdParam);
  }
  if (classNameParam && classNameParam !== 'All') {
    sql += ` AND c.name = ?`;
    params.push(classNameParam);
  }
  if (sectionParam && sectionParam !== 'ALL') {
    sql += ` AND UPPER(c.section) = ?`;
    params.push(sectionParam);
  }
  if (statusParam && statusParam !== 'All') {
    sql += ` AND s.status = ?`;
    params.push(statusParam);
  }

  if (search) {
    sql += ` AND (LOWER(s.full_name) LIKE ? OR LOWER(s.student_code) LIKE ? OR LOWER(s.admission_number) LIKE ? OR LOWER(s.father_name) LIKE ? OR LOWER(s.guardian_phone) LIKE ? OR LOWER(s.student_mobile) LIKE ? OR LOWER(s.email) LIKE ? OR CAST(s.roll_number AS TEXT) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like, like, like);
  }

  sql += ` ORDER BY c.sort_order ASC, c.name ASC, c.section ASC, s.roll_number ASC, s.full_name ASC`;

  const students = db.prepare(sql).all(...params);
  res.json({ students });
});

app.post('/api/students', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  const rawAdm = cleanString(b.admission_number, 32).toUpperCase();
  const rawCode = cleanString(b.student_code, 32).toUpperCase();
  const admissionNumber = rawAdm || rawCode;
  const studentCode = rawCode || rawAdm;
  const fullName = cleanString(b.full_name, 120);
  const fatherName = cleanString(b.father_name, 120) || cleanString(b.guardian_name, 120);
  const motherName = cleanString(b.mother_name, 120);
  const classId = Number(b.class_id);
  let rollNumber = Number(b.roll_number);
  if (!Number.isInteger(rollNumber) || rollNumber <= 0) {
    const maxRollRow = db
      .prepare(`SELECT COALESCE(MAX(roll_number), 0) AS m FROM students WHERE class_id = ?`)
      .get(classId) as { m: number };
    rollNumber = (maxRollRow?.m || 0) + 1;
  }
  const dob = cleanString(b.dob, 20);
  const gender = cleanString(b.gender, 20);
  const religion = cleanString(b.religion, 60);
  const caste = cleanString(b.caste, 60);
  const guardianName = cleanString(b.guardian_name, 120) || fatherName;
  const guardianPhone = cleanString(b.guardian_phone, 40);
  const studentMobile = cleanString(b.student_mobile, 40);
  const email = cleanString(b.email, 120).toLowerCase();
  const address = cleanString(b.address, 300);
  const bloodGroup = cleanString(b.blood_group, 10);
  const previousSchool = cleanString(b.previous_school, 160);
  const previousClass = cleanString(b.previous_class, 60);
  const admissionDate = cleanString(b.admission_date, 20) || new Date().toISOString().slice(0, 10);
  const academicYear = cleanString(b.academic_year, 20) || '2026-2027';
  const photoUrl = cleanString(b.photo_url, 200);
  const additionalInfo = cleanString(b.additional_info, 500);
  const status = cleanString(b.status, 30) || 'Active';
  const password = typeof b.password === 'string' && b.password.length > 0 ? b.password : 'student123';

  if (!studentCode || !fullName || !classId) {
    res.status(400).json({ error: 'Admission Number / Student ID, full name, and class are required.' });
    return;
  }
  if (!isValidEmailOptional(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidPhoneOptional(guardianPhone) || !isValidPhoneOptional(studentMobile)) {
    res.status(400).json({ error: 'Mobile numbers must contain 10 to 15 digits.' });
    return;
  }
  if (!isSafeRelativeAssetUrl(photoUrl)) {
    res.status(400).json({ error: 'Invalid student photograph path.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Student initial password must be at least 6 characters.' });
    return;
  }

  try {
    const result = db
      .prepare(
        `INSERT INTO students (
          student_code, admission_number, full_name, father_name, mother_name,
          roll_number, class_id, dob, gender, religion, caste,
          guardian_name, guardian_phone, student_mobile, email, address, blood_group,
          previous_school, previous_class, admission_date, academic_year, photo_url,
          additional_info, status, password_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        studentCode,
        admissionNumber,
        fullName,
        fatherName,
        motherName,
        rollNumber,
        classId,
        dob,
        gender,
        religion,
        caste,
        guardianName,
        guardianPhone,
        studentMobile,
        email,
        address,
        bloodGroup,
        previousSchool,
        previousClass,
        admissionDate,
        academicYear,
        photoUrl,
        additionalInfo,
        status,
        hashPassword(password)
      );
    const newId = Number(result.lastInsertRowid);
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'CREATE_STUDENT',
      'student',
      String(newId),
      `Added student ${fullName} (${studentCode})`
    );
    res.status(201).json({ id: newId, admission_number: admissionNumber });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: `Student ID / Admission Number "${studentCode}" already exists.` });
      return;
    }
    res.status(400).json({ error: 'Unable to create student record.' });
  }
});

app.put('/api/students/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const rawAdm = cleanString(b.admission_number, 32).toUpperCase();
  const rawCode = cleanString(b.student_code, 32).toUpperCase();
  const admissionNumber = rawAdm || rawCode;
  const studentCode = rawCode || rawAdm;
  const fullName = cleanString(b.full_name, 120);
  const fatherName = cleanString(b.father_name, 120) || cleanString(b.guardian_name, 120);
  const motherName = cleanString(b.mother_name, 120);
  const rollNumber = Number(b.roll_number) || 1;
  const classId = Number(b.class_id);
  const dob = cleanString(b.dob, 20);
  const gender = cleanString(b.gender, 20);
  const religion = cleanString(b.religion, 60);
  const caste = cleanString(b.caste, 60);
  const guardianName = cleanString(b.guardian_name, 120) || fatherName;
  const guardianPhone = cleanString(b.guardian_phone, 40);
  const studentMobile = cleanString(b.student_mobile, 40);
  const email = cleanString(b.email, 120).toLowerCase();
  const address = cleanString(b.address, 300);
  const bloodGroup = cleanString(b.blood_group, 10);
  const previousSchool = cleanString(b.previous_school, 160);
  const previousClass = cleanString(b.previous_class, 60);
  const admissionDate = cleanString(b.admission_date, 20);
  const academicYear = cleanString(b.academic_year, 20) || '2026-2027';
  const photoUrl = cleanString(b.photo_url, 200);
  const additionalInfo = cleanString(b.additional_info, 500);
  const status = cleanString(b.status, 30) || 'Active';
  const newPassword = typeof b.password === 'string' ? b.password : '';

  if (!id || !studentCode || !fullName || !classId) {
    res.status(400).json({ error: 'Valid Admission Number / Student ID, name, and class are required.' });
    return;
  }
  if (!isValidEmailOptional(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidPhoneOptional(guardianPhone) || !isValidPhoneOptional(studentMobile)) {
    res.status(400).json({ error: 'Mobile numbers must contain 10 to 15 digits.' });
    return;
  }
  if (!isSafeRelativeAssetUrl(photoUrl)) {
    res.status(400).json({ error: 'Invalid student photograph path.' });
    return;
  }

  try {
    if (newPassword.length > 0) {
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }
      db.prepare(
        `UPDATE students SET
          student_code = ?, admission_number = ?, full_name = ?, father_name = ?, mother_name = ?,
          roll_number = ?, class_id = ?, dob = ?, gender = ?, religion = ?, caste = ?,
          guardian_name = ?, guardian_phone = ?, student_mobile = ?, email = ?, address = ?, blood_group = ?,
          previous_school = ?, previous_class = ?, admission_date = ?, academic_year = ?, photo_url = ?,
          additional_info = ?, status = ?, password_hash = ?
         WHERE id = ?`
      ).run(
        studentCode,
        admissionNumber,
        fullName,
        fatherName,
        motherName,
        rollNumber,
        classId,
        dob,
        gender,
        religion,
        caste,
        guardianName,
        guardianPhone,
        studentMobile,
        email,
        address,
        bloodGroup,
        previousSchool,
        previousClass,
        admissionDate,
        academicYear,
        photoUrl,
        additionalInfo,
        status,
        hashPassword(newPassword),
        id
      );
      db.prepare(`DELETE FROM sessions WHERE user_id = ? AND role = 'student'`).run(id);
    } else {
      db.prepare(
        `UPDATE students SET
          student_code = ?, admission_number = ?, full_name = ?, father_name = ?, mother_name = ?,
          roll_number = ?, class_id = ?, dob = ?, gender = ?, religion = ?, caste = ?,
          guardian_name = ?, guardian_phone = ?, student_mobile = ?, email = ?, address = ?, blood_group = ?,
          previous_school = ?, previous_class = ?, admission_date = ?, academic_year = ?, photo_url = ?,
          additional_info = ?, status = ?
         WHERE id = ?`
      ).run(
        studentCode,
        admissionNumber,
        fullName,
        fatherName,
        motherName,
        rollNumber,
        classId,
        dob,
        gender,
        religion,
        caste,
        guardianName,
        guardianPhone,
        studentMobile,
        email,
        address,
        bloodGroup,
        previousSchool,
        previousClass,
        admissionDate,
        academicYear,
        photoUrl,
        additionalInfo,
        status,
        id
      );
    }
    if (status === 'Inactive') {
      db.prepare(`DELETE FROM sessions WHERE user_id = ? AND role = 'student'`).run(id);
    }
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'UPDATE_STUDENT',
      'student',
      String(id),
      `Updated student ${fullName} (${studentCode})`
    );
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: `Student ID "${studentCode}" is already assigned.` });
      return;
    }
    res.status(400).json({ error: 'Unable to update student record.' });
  }
});

app.delete('/api/students/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare(`SELECT student_code, full_name FROM students WHERE id = ?`)
    .get(id) as { student_code: string; full_name: string } | undefined;
  db.prepare(`DELETE FROM sessions WHERE user_id = ? AND role = 'student'`).run(id);
  db.prepare(`DELETE FROM students WHERE id = ?`).run(id);
  if (existing) {
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'DELETE_STUDENT',
      'student',
      String(id),
      `Deleted student ${existing.full_name} (${existing.student_code})`
    );
  }
  res.json({ success: true });
});

// ============================================================================
// TEACHERS
// ============================================================================

app.get('/api/teachers/me', requireAuth(['teacher']), (req: AuthedRequest, res) => {
  const row = db
    .prepare(
      `SELECT id, teacher_code, full_name, designation, department, subject_specialization, qualification,
              email, phone, address, date_of_joining, assigned_class_ids, photo_url, status, created_at
       FROM teachers WHERE id = ?`
    )
    .get(req.user!.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Teacher profile not found.' });
    return;
  }
  res.json({
    teacher: {
      ...row,
      assigned_class_ids: parseJsonArray<number>(String(row.assigned_class_ids || '[]')),
    },
  });
});

app.get('/api/teachers', requireAuth(['admin']), (req, res) => {
  const search = cleanString(req.query.search, 80).toLowerCase();
  const designation = cleanString(req.query.designation, 80);
  const department = cleanString(req.query.department, 60);
  let sql = `
    SELECT id, teacher_code, full_name, designation, department, subject_specialization, qualification,
           email, phone, address, date_of_joining, assigned_class_ids, photo_url, status, created_at
    FROM teachers
    WHERE 1=1
  `;
  const params: unknown[] = [];
  if (search) {
    sql += ` AND (LOWER(full_name) LIKE ? OR LOWER(teacher_code) LIKE ? OR LOWER(subject_specialization) LIKE ? OR LOWER(designation) LIKE ? OR LOWER(department) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }
  if (designation && designation !== 'All') {
    sql += ` AND designation = ?`;
    params.push(designation);
  }
  if (department && department !== 'All') {
    sql += ` AND department = ?`;
    params.push(department);
  }
  sql += ` ORDER BY department ASC, teacher_code ASC`;

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const teachers = rows.map((r) => ({
    ...r,
    designation: String(r.designation || 'Assistant Teacher'),
    department: String(r.department || ''),
    address: String(r.address || ''),
    date_of_joining: String(r.date_of_joining || ''),
    assigned_class_ids: parseJsonArray<number>(String(r.assigned_class_ids || '[]')),
  }));
  res.json({ teachers });
});

app.post('/api/teachers', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  const teacherCode = cleanString(b.teacher_code, 32).toUpperCase();
  const fullName = cleanString(b.full_name, 120);
  const designation = cleanString(b.designation, 80) || 'Assistant Teacher';
  const department = cleanString(b.department, 60);
  const subject = cleanString(b.subject_specialization, 100);
  const qualification = cleanString(b.qualification, 120);
  const email = cleanString(b.email, 120).toLowerCase();
  const phone = cleanString(b.phone, 40);
  const address = cleanString(b.address, 300);
  const dateOfJoining = cleanString(b.date_of_joining, 20);
  const photoUrl = cleanString(b.photo_url, 200);
  const status = cleanString(b.status, 30) || 'Active';
  const assignedClassIds = Array.isArray(b.assigned_class_ids)
    ? b.assigned_class_ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];

  if (!teacherCode || !fullName) {
    res.status(400).json({ error: 'Teacher ID and full name are required.' });
    return;
  }
  if (!isValidEmailOptional(email)) {
    res.status(400).json({ error: 'Please enter a valid teacher email address.' });
    return;
  }
  if (!isValidPhoneOptional(phone)) {
    res.status(400).json({ error: 'Teacher mobile number must contain 10 to 15 digits.' });
    return;
  }
  if (!isSafeRelativeAssetUrl(photoUrl)) {
    res.status(400).json({ error: 'Invalid teacher photograph path.' });
    return;
  }

  const permanentPassword = generateTeacherPermanentPassword(fullName, teacherCode);

  try {
    db.prepare(`INSERT OR IGNORE INTO designations (name, category) VALUES (?, 'Teaching')`).run(
      designation
    );
    const result = db
      .prepare(
        `INSERT INTO teachers (teacher_code, full_name, designation, department, subject_specialization, qualification, email, phone, address, date_of_joining, assigned_class_ids, photo_url, status, password_hash, must_change_password)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        teacherCode,
        fullName,
        designation,
        department,
        subject,
        qualification,
        email,
        phone,
        address,
        dateOfJoining,
        JSON.stringify(assignedClassIds),
        photoUrl,
        status,
        hashPassword(permanentPassword)
      );
    const newId = Number(result.lastInsertRowid);
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'CREATE_TEACHER',
      'teacher',
      String(newId),
      `Added teacher ${fullName} (${teacherCode}) with permanent school password format`
    );
    bumpDataRevision();
    res.status(201).json({
      id: newId,
      must_change_password: false,
      permanent_format_applied: true,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: `Teacher ID "${teacherCode}" already exists.` });
      return;
    }
    res.status(400).json({ error: 'Unable to create teacher account.' });
  }
});

app.put('/api/teachers/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const teacherCode = cleanString(b.teacher_code, 32).toUpperCase();
  const fullName = cleanString(b.full_name, 120);
  const designation = cleanString(b.designation, 80) || 'Assistant Teacher';
  const department = cleanString(b.department, 60);
  const subject = cleanString(b.subject_specialization, 100);
  const qualification = cleanString(b.qualification, 120);
  const email = cleanString(b.email, 120).toLowerCase();
  const phone = cleanString(b.phone, 40);
  const address = cleanString(b.address, 300);
  const dateOfJoining = cleanString(b.date_of_joining, 20);
  const photoUrl = cleanString(b.photo_url, 200);
  const status = cleanString(b.status, 30) || 'Active';
  const assignedClassIds = Array.isArray(b.assigned_class_ids)
    ? b.assigned_class_ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];

  if (!id || !teacherCode || !fullName) {
    res.status(400).json({ error: 'Teacher ID and full name are required.' });
    return;
  }
  if (!isValidEmailOptional(email)) {
    res.status(400).json({ error: 'Please enter a valid teacher email address.' });
    return;
  }
  if (!isValidPhoneOptional(phone)) {
    res.status(400).json({ error: 'Teacher mobile number must contain 10 to 15 digits.' });
    return;
  }
  if (!isSafeRelativeAssetUrl(photoUrl)) {
    res.status(400).json({ error: 'Invalid teacher photograph path.' });
    return;
  }

  try {
    db.prepare(`INSERT OR IGNORE INTO designations (name, category) VALUES (?, 'Teaching')`).run(
      designation
    );
    const existingTeacher = db
      .prepare(`SELECT full_name, teacher_code FROM teachers WHERE id = ?`)
      .get(id) as { full_name: string; teacher_code: string } | undefined;
    const prevPermanent = existingTeacher
      ? generateTeacherPermanentPassword(existingTeacher.full_name, existingTeacher.teacher_code)
      : '';
    const nextPermanent = generateTeacherPermanentPassword(fullName, teacherCode);
    const shouldUpdatePermanentHash = Boolean(b.reset_permanent_password) || prevPermanent !== nextPermanent;

    if (shouldUpdatePermanentHash) {
      db.prepare(
        `UPDATE teachers SET
          teacher_code = ?, full_name = ?, designation = ?, department = ?, subject_specialization = ?, qualification = ?,
          email = ?, phone = ?, address = ?, date_of_joining = ?, assigned_class_ids = ?, photo_url = ?, status = ?, password_hash = ?, must_change_password = 0
         WHERE id = ?`
      ).run(
        teacherCode,
        fullName,
        designation,
        department,
        subject,
        qualification,
        email,
        phone,
        address,
        dateOfJoining,
        JSON.stringify(assignedClassIds),
        photoUrl,
        status,
        hashPassword(nextPermanent),
        id
      );
    } else {
      db.prepare(
        `UPDATE teachers SET
          teacher_code = ?, full_name = ?, designation = ?, department = ?, subject_specialization = ?, qualification = ?,
          email = ?, phone = ?, address = ?, date_of_joining = ?, assigned_class_ids = ?, photo_url = ?, status = ?, must_change_password = 0
         WHERE id = ?`
      ).run(
        teacherCode,
        fullName,
        designation,
        department,
        subject,
        qualification,
        email,
        phone,
        address,
        dateOfJoining,
        JSON.stringify(assignedClassIds),
        photoUrl,
        status,
        id
      );
    }
    if (status === 'Inactive') {
      db.prepare(`DELETE FROM sessions WHERE user_id = ? AND role = 'teacher'`).run(id);
    }
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'UPDATE_TEACHER',
      'teacher',
      String(id),
      `Updated teacher ${fullName} (${teacherCode})`
    );
    res.json({ success: true });
  } catch {
    res.status(400).json({ error: 'Unable to update teacher account.' });
  }
});

app.delete('/api/teachers/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE classes SET class_teacher_id = NULL WHERE class_teacher_id = ?`).run(id);
  db.prepare(`DELETE FROM sessions WHERE user_id = ? AND role = 'teacher'`).run(id);
  db.prepare(`DELETE FROM teachers WHERE id = ?`).run(id);
  res.json({ success: true });
});

// ============================================================================
// ATTENDANCE (DAILY MARKING + DAILY & MONTHLY REPORTS)
// ============================================================================

app.get('/api/attendance/my', requireAuth(['student']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const month = cleanString(req.query.month, 7); // optional YYYY-MM

  let sql = `
    SELECT id, student_id, class_id, date, status, remarks, marked_by_role, updated_at
    FROM attendance
    WHERE student_id = ?
  `;
  const params: unknown[] = [user.id];
  if (/^\d{4}-\d{2}$/.test(month)) {
    sql += ` AND substr(date, 1, 7) = ?`;
    params.push(month);
  }
  sql += ` ORDER BY date DESC`;

  const records = db.prepare(sql).all(...params) as Array<{ status: string }>;
  const present = records.filter((r) => r.status === 'Present').length;
  const absent = records.filter((r) => r.status === 'Absent').length;
  const leave = records.filter((r) => r.status === 'Leave').length;
  const total = records.length;
  const percentage = total > 0 ? Number(((present / total) * 100).toFixed(1)) : 100;

  res.json({
    records,
    summary: { present, absent, leave, total, percentage },
  });
});

app.get('/api/attendance/daily', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.query.class_id);
  const date = cleanString(req.query.date, 10) || new Date().toISOString().slice(0, 10);

  if (!classId || !isIsoDate(date)) {
    res.status(400).json({ error: 'Valid class and date (YYYY-MM-DD) are required.' });
    return;
  }
  if (!teacherCanManageClass(user, classId)) {
    res.status(403).json({ error: 'You are not authorized to access attendance for this class.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT s.id AS student_id, s.student_code, s.full_name AS student_name, s.roll_number,
              a.id AS attendance_id, COALESCE(a.status, 'Present') AS status,
              COALESCE(a.remarks, '') AS remarks,
              CASE WHEN a.id IS NOT NULL THEN 1 ELSE 0 END AS is_marked
       FROM students s
       LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ?
       WHERE s.class_id = ?
       ORDER BY s.roll_number ASC`
    )
    .all(date, classId);

  res.json({ date, class_id: classId, rows });
});

app.post('/api/attendance/bulk', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.body?.class_id);
  const date = cleanString(req.body?.date, 10);
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

  if (!classId || !isIsoDate(date) || entries.length === 0) {
    res.status(400).json({ error: 'Valid class, date, and student attendance entries are required.' });
    return;
  }
  if (!teacherCanManageClass(user, classId)) {
    res.status(403).json({ error: 'You are not authorized to mark attendance for this class.' });
    return;
  }

  const classStudentIds = new Set(
    (
      db.prepare(`SELECT id FROM students WHERE class_id = ?`).all(classId) as Array<{ id: number }>
    ).map((r) => r.id)
  );

  const upsert = db.prepare(`
    INSERT INTO attendance (student_id, class_id, date, status, remarks, marked_by_id, marked_by_role, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(student_id, date) DO UPDATE SET
      status = excluded.status,
      remarks = excluded.remarks,
      marked_by_id = excluded.marked_by_id,
      marked_by_role = excluded.marked_by_role,
      updated_at = datetime('now')
  `);

  const saveTx = db.transaction(() => {
    for (const entry of entries) {
      const studentId = Number(entry?.student_id);
      const status = entry?.status;
      const remarks = cleanString(entry?.remarks, 150);
      if (!classStudentIds.has(studentId)) {
        throw new Error('One or more students do not belong to the selected class.');
      }
      if (!['Present', 'Absent', 'Leave'].includes(status)) {
        throw new Error('Attendance status must be Present, Absent, or Leave.');
      }
      upsert.run(studentId, classId, date, status, remarks, user.id, user.role);
    }
  });

  try {
    saveTx();
    res.json({ success: true, savedCount: entries.length });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to save attendance records.',
    });
  }
});

app.get('/api/attendance/report', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classId = Number(req.query.class_id);
  const month = cleanString(req.query.month, 7) || new Date().toISOString().slice(0, 7);

  if (!classId || !/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'Valid class and month (YYYY-MM) are required.' });
    return;
  }
  if (!teacherCanManageClass(user, classId)) {
    res.status(403).json({ error: 'You are not authorized to view reports for this class.' });
    return;
  }

  const studentSummaries = db
    .prepare(
      `SELECT s.id AS student_id, s.student_code, s.full_name, s.roll_number,
              SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
              SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
              SUM(CASE WHEN a.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days,
              COUNT(a.id) AS total_days
       FROM students s
       LEFT JOIN attendance a ON a.student_id = s.id AND substr(a.date, 1, 7) = ?
       WHERE s.class_id = ?
       GROUP BY s.id
       ORDER BY s.roll_number ASC`
    )
    .all(month, classId) as Array<{
    student_id: number;
    student_code: string;
    full_name: string;
    roll_number: number;
    present_days: number;
    absent_days: number;
    leave_days: number;
    total_days: number;
  }>;

  const students = studentSummaries.map((r) => ({
    ...r,
    present_days: r.present_days || 0,
    absent_days: r.absent_days || 0,
    leave_days: r.leave_days || 0,
    total_days: r.total_days || 0,
    percentage: r.total_days > 0 ? Number(((r.present_days / r.total_days) * 100).toFixed(1)) : 0,
  }));

  const dailySummary = db
    .prepare(
      `SELECT date,
              SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave,
              COUNT(*) AS total
       FROM attendance
       WHERE class_id = ? AND substr(date, 1, 7) = ?
       GROUP BY date
       ORDER BY date DESC`
    )
    .all(classId, month);

  res.json({ month, class_id: classId, students, dailySummary });
});

// ============================================================================
// HOMEWORK
// ============================================================================

app.get('/api/homework', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classIdParam = req.query.class_id ? Number(req.query.class_id) : null;
  const subjectParam = cleanString(req.query.subject, 80);
  const search = cleanString(req.query.search, 80).toLowerCase();

  let sql = `
    SELECT h.*, c.name || ' - ' || c.section AS class_name
    FROM homework h
    JOIN classes c ON c.id = h.class_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (user.role === 'student') {
    sql += ` AND h.class_id = ?`;
    params.push(user.classId);
  } else if (user.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (allowed.length === 0) {
      res.json({ homework: [] });
      return;
    }
    if (classIdParam && !allowed.includes(classIdParam)) {
      res.status(403).json({ error: 'You are not authorized to view homework for this class.' });
      return;
    }
    const placeholders = allowed.map(() => '?').join(',');
    sql += ` AND h.class_id IN (${placeholders})`;
    params.push(...allowed);
  }

  if (classIdParam && user.role !== 'student') {
    sql += ` AND h.class_id = ?`;
    params.push(classIdParam);
  }
  if (subjectParam) {
    sql += ` AND h.subject = ?`;
    params.push(subjectParam);
  }
  if (search) {
    sql += ` AND (LOWER(h.title) LIKE ? OR LOWER(h.description) LIKE ? OR LOWER(h.subject) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  sql += ` ORDER BY h.due_date DESC, h.id DESC`;

  const homework = db.prepare(sql).all(...params);
  res.json({ homework });
});

app.post(
  '/api/homework',
  requireAuth(['teacher', 'admin']),
  uploadMemory.single('attachment'),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    const classId = Number(req.body?.class_id);
    const subject = cleanString(req.body?.subject, 80);
    const title = cleanString(req.body?.title, 160);
    const description = cleanString(req.body?.description, 2000);
    const dueDate = cleanString(req.body?.due_date, 10);
    const assignedDate = new Date().toISOString().slice(0, 10);

    if (!classId || !subject || !title || !description || !isIsoDate(dueDate)) {
      res
        .status(400)
        .json({ error: 'Class, subject, title, description, and valid due date are required.' });
      return;
    }
    if (!teacherCanManageClass(user, classId)) {
      res.status(403).json({ error: 'You can only upload homework for your assigned classes.' });
      return;
    }

    let storedFilename: string | null = null;
    let originalName: string | null = null;

    if (req.file) {
      if (!isValidPdfBuffer(req.file.buffer)) {
        res.status(400).json({ error: 'Homework attachments must be valid PDF documents.' });
        return;
      }
      storedFilename = `hw_${crypto.randomUUID()}.pdf`;
      originalName = sanitizeFilenameDisplay(req.file.originalname || 'homework.pdf');
      const targetPath = resolveConfinedPath(UPLOAD_HOMEWORK_DIR, storedFilename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid attachment filename.' });
        return;
      }
      fs.writeFileSync(targetPath, req.file.buffer);
    }

    const result = db
      .prepare(
        `INSERT INTO homework (
          class_id, subject, title, description, assigned_date, due_date,
          attachment_filename, attachment_original_name, teacher_id, teacher_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        classId,
        subject,
        title,
        description,
        assignedDate,
        dueDate,
        storedFilename,
        originalName,
        user.role === 'teacher' ? user.id : null,
        user.name
      );

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  }
);

app.delete('/api/homework/:id', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM homework WHERE id = ?`).get(id) as
    | { id: number; class_id: number; attachment_filename: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Homework record not found.' });
    return;
  }
  if (!teacherCanManageClass(user, existing.class_id)) {
    res.status(403).json({ error: 'You are not authorized to delete this homework.' });
    return;
  }
  db.prepare(`DELETE FROM homework WHERE id = ?`).run(id);
  if (existing.attachment_filename) {
    const filePath = resolveConfinedPath(UPLOAD_HOMEWORK_DIR, existing.attachment_filename);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
  res.json({ success: true });
});

// ============================================================================
// NOTIFICATIONS
// ============================================================================

app.get('/api/notifications', attachOptionalAuth, (req: AuthedRequest, res) => {
  const user = req.user;
  const category = cleanString(req.query.category, 60);
  const search = cleanString(req.query.search, 80).toLowerCase();

  let sql = `
    SELECT n.*, CASE WHEN c.id IS NOT NULL THEN c.name || ' - ' || c.section ELSE NULL END AS class_name
    FROM notifications n
    LEFT JOIN classes c ON c.id = n.class_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (!user) {
    sql += ` AND n.target_audience = 'All'`;
  } else if (user.role === 'student') {
    sql += ` AND (n.target_audience IN ('All', 'Students') OR (n.target_audience = 'Class' AND n.class_id = ?))`;
    params.push(user.classId);
  } else if (user.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (allowed.length > 0) {
      const placeholders = allowed.map(() => '?').join(',');
      sql += ` AND (n.target_audience IN ('All', 'Teachers', 'Students') OR (n.target_audience = 'Class' AND n.class_id IN (${placeholders})))`;
      params.push(...allowed);
    } else {
      sql += ` AND n.target_audience IN ('All', 'Teachers')`;
    }
  }

  if (category && category !== 'All') {
    sql += ` AND n.category = ?`;
    params.push(category);
  }
  if (search) {
    sql += ` AND (LOWER(n.title) LIKE ? OR LOWER(n.message) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like);
  }

  sql += ` ORDER BY n.is_pinned DESC, n.created_at DESC`;
  const notifications = db.prepare(sql).all(...params);
  res.json({ notifications });
});

app.post('/api/notifications', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const title = cleanString(req.body?.title, 180);
  const message = cleanString(req.body?.message, 2500);
  const category = cleanString(req.body?.category, 60);
  const targetAudience = cleanString(req.body?.target_audience, 30) || 'All';
  const classId = req.body?.class_id ? Number(req.body.class_id) : null;
  const isPinned = user.role === 'admin' && req.body?.is_pinned ? 1 : 0;

  const allowedCategories = [
    'School Announcement',
    'Examination',
    'Holiday',
    'Meeting',
    'Admission',
    'Important Info',
  ];
  const allowedAudiences = ['All', 'Students', 'Teachers', 'Class'];

  if (!title || !message || !allowedCategories.includes(category) || !allowedAudiences.includes(targetAudience)) {
    res.status(400).json({ error: 'Valid title, message, category, and target audience are required.' });
    return;
  }

  if (targetAudience === 'Class') {
    if (!classId) {
      res.status(400).json({ error: 'Please select a class for class-specific announcements.' });
      return;
    }
    if (!teacherCanManageClass(user, classId)) {
      res.status(403).json({ error: 'You can only publish class notifications to your assigned classes.' });
      return;
    }
  }

  const result = db
    .prepare(
      `INSERT INTO notifications (title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title,
      message,
      category,
      targetAudience,
      targetAudience === 'Class' ? classId : null,
      isPinned,
      user.name,
      user.role
    );

  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.put('/api/notifications/:id', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(id) as
    | {
        id: number;
        title: string;
        message: string;
        category: string;
        target_audience: string;
        class_id: number | null;
        is_pinned: number;
        published_by_name: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  if (user.role !== 'admin' && existing.published_by_name !== user.name) {
    res.status(403).json({ error: 'Only administrators or the original author can edit this notice.' });
    return;
  }

  const title = cleanString(req.body?.title, 180) || existing.title;
  const message = cleanString(req.body?.message, 2500) || existing.message;
  const category = cleanString(req.body?.category, 60) || existing.category;
  const targetAudience = cleanString(req.body?.target_audience, 30) || existing.target_audience;
  const classId = req.body?.class_id ? Number(req.body.class_id) : null;
  const isPinned =
    user.role === 'admin'
      ? req.body?.is_pinned !== undefined
        ? req.body.is_pinned
          ? 1
          : 0
        : existing.is_pinned
      : existing.is_pinned;

  const allowedCategories = [
    'School Announcement',
    'Examination',
    'Holiday',
    'Meeting',
    'Admission',
    'Important Info',
  ];
  const allowedAudiences = ['All', 'Students', 'Teachers', 'Class'];

  if (!title || !message || !allowedCategories.includes(category) || !allowedAudiences.includes(targetAudience)) {
    res.status(400).json({ error: 'Valid title, message, category, and target audience are required.' });
    return;
  }

  if (targetAudience === 'Class') {
    if (!classId) {
      res.status(400).json({ error: 'Please select a class for class-specific announcements.' });
      return;
    }
    if (!teacherCanManageClass(user, classId)) {
      res.status(403).json({ error: 'You can only assign class notifications to your assigned classes.' });
      return;
    }
  }

  db.prepare(
    `UPDATE notifications
     SET title = ?, message = ?, category = ?, target_audience = ?, class_id = ?, is_pinned = ?
     WHERE id = ?`
  ).run(title, message, category, targetAudience, targetAudience === 'Class' ? classId : null, isPinned, id);

  res.json({ success: true, id });
});

app.delete('/api/notifications/:id', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const id = Number(req.params.id);
  const row = db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(id) as
    | { id: number; published_by_name: string; published_by_role: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  if (user.role !== 'admin' && row.published_by_name !== user.name) {
    res.status(403).json({ error: 'Only administrators or the original author can delete this notice.' });
    return;
  }
  db.prepare(`DELETE FROM notifications WHERE id = ?`).run(id);
  res.json({ success: true });
});

// ============================================================================
// TIMETABLE
// ============================================================================

app.get('/api/timetables', attachOptionalAuth, (req: AuthedRequest, res) => {
  const user = req.user;
  let classId = req.query.class_id ? Number(req.query.class_id) : null;

  if (user?.role === 'student') {
    classId = user.classId || null;
  } else if (user?.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (classId && !allowed.includes(classId)) {
      res.status(403).json({ error: 'You can only view timetables for your assigned classes.' });
      return;
    }
    if (!classId && allowed.length > 0) {
      classId = allowed[0];
    }
  } else if (!classId) {
    const firstClass = db.prepare(`SELECT id FROM classes ORDER BY name, section LIMIT 1`).get() as
      | { id: number }
      | undefined;
    classId = firstClass?.id || null;
  }

  if (!classId) {
    res.json({ slots: [] });
    return;
  }

  const slots = db
    .prepare(
      `SELECT t.*, c.name || ' - ' || c.section AS class_name
       FROM timetables t
       JOIN classes c ON c.id = t.class_id
       WHERE t.class_id = ?
       ORDER BY
         CASE t.day_of_week
           WHEN 'Monday' THEN 1
           WHEN 'Tuesday' THEN 2
           WHEN 'Wednesday' THEN 3
           WHEN 'Thursday' THEN 4
           WHEN 'Friday' THEN 5
           WHEN 'Saturday' THEN 6
         END,
         t.period_number ASC`
    )
    .all(classId);

  res.json({ class_id: classId, slots });
});

app.post('/api/timetables', requireAuth(['admin']), (req, res) => {
  const b = req.body || {};
  const classId = Number(b.class_id);
  const day = cleanString(b.day_of_week, 20);
  const periodNumber = Number(b.period_number);
  const startTime = cleanString(b.start_time, 15);
  const endTime = cleanString(b.end_time, 15);
  const subject = cleanString(b.subject, 100);
  const teacherName = cleanString(b.teacher_name, 120);
  const isBreak = b.is_break ? 1 : 0;

  const validDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  if (!classId || !validDays.includes(day) || !Number.isInteger(periodNumber) || periodNumber <= 0 || !startTime || !endTime || !subject) {
    res.status(400).json({ error: 'All timetable slot fields are required.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO timetables (class_id, day_of_week, period_number, start_time, end_time, subject, teacher_name, is_break)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(classId, day, periodNumber, startTime, endTime, subject, isBreak ? '' : teacherName, isBreak);

  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.delete('/api/timetables/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM timetables WHERE id = ?`).run(id);
  res.json({ success: true });
});

// ============================================================================
// EXAMINATIONS
// ============================================================================

app.get('/api/examinations', attachOptionalAuth, (req: AuthedRequest, res) => {
  const user = req.user;
  const classIdParam = req.query.class_id ? Number(req.query.class_id) : null;
  const examNameParam = cleanString(req.query.exam_name, 120);

  let sql = `
    SELECT e.*, c.name || ' - ' || c.section AS class_name
    FROM examinations e
    JOIN classes c ON c.id = e.class_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (user?.role === 'student') {
    sql += ` AND e.class_id = ?`;
    params.push(user.classId);
  } else if (user?.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (allowed.length === 0) {
      res.json({ examinations: [] });
      return;
    }
    if (classIdParam && !allowed.includes(classIdParam)) {
      res.status(403).json({ error: 'You are not authorized to view exams for this class.' });
      return;
    }
    const placeholders = allowed.map(() => '?').join(',');
    sql += ` AND e.class_id IN (${placeholders})`;
    params.push(...allowed);
  }

  if (classIdParam && user?.role !== 'student') {
    sql += ` AND e.class_id = ?`;
    params.push(classIdParam);
  }
  if (examNameParam) {
    sql += ` AND e.exam_name = ?`;
    params.push(examNameParam);
  }

  sql += ` ORDER BY e.exam_date ASC, e.start_time ASC`;
  const examinations = db.prepare(sql).all(...params);
  res.json({ examinations });
});

app.post('/api/examinations', requireAuth(['admin']), (req, res) => {
  const b = req.body || {};
  const examName = cleanString(b.exam_name, 120);
  const classId = Number(b.class_id);
  const subject = cleanString(b.subject, 100);
  const examDate = cleanString(b.exam_date, 10);
  const startTime = cleanString(b.start_time, 15);
  const endTime = cleanString(b.end_time, 15);
  const maxMarks = Number(b.max_marks) || 100;
  const roomNo = cleanString(b.room_no, 60);
  const instructions = cleanString(b.instructions, 1000);

  if (!examName || !classId || !subject || !isIsoDate(examDate) || !startTime || !endTime) {
    res.status(400).json({ error: 'Exam name, class, subject, valid date, and timings are required.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO examinations (exam_name, class_id, subject, exam_date, start_time, end_time, max_marks, room_no, instructions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(examName, classId, subject, examDate, startTime, endTime, maxMarks, roomNo, instructions);

  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.delete('/api/examinations/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM examinations WHERE id = ?`).run(id);
  res.json({ success: true });
});

// ============================================================================
// RESULTS (STRICT PRIVACY — STUDENTS ONLY SEE OWN RESULTS)
// ============================================================================

app.get('/api/results', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classIdParam = req.query.class_id ? Number(req.query.class_id) : null;
  const search = cleanString(req.query.search, 80).toLowerCase();

  let sql = `
    SELECT r.*, s.student_code, s.admission_number, s.full_name AS student_name,
           COALESCE(NULLIF(s.father_name, ''), s.guardian_name, '') AS father_name,
           s.dob, s.photo_url, s.roll_number,
           c.name AS class_name, c.section
    FROM results r
    JOIN students s ON s.id = r.student_id
    JOIN classes c ON c.id = r.class_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (user.role === 'student') {
    sql += ` AND r.student_id = ?`;
    params.push(user.id);
  } else if (user.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (allowed.length === 0) {
      res.json({ results: [] });
      return;
    }
    if (classIdParam && !allowed.includes(classIdParam)) {
      res.status(403).json({ error: 'You are not authorized to view results for this class.' });
      return;
    }
    const placeholders = allowed.map(() => '?').join(',');
    sql += ` AND r.class_id IN (${placeholders})`;
    params.push(...allowed);
  }

  if (classIdParam && user.role !== 'student') {
    sql += ` AND r.class_id = ?`;
    params.push(classIdParam);
  }
  if (search && user.role !== 'student') {
    sql += ` AND (LOWER(s.full_name) LIKE ? OR LOWER(s.student_code) LIKE ? OR LOWER(r.exam_name) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  sql += ` ORDER BY r.updated_at DESC, s.roll_number ASC`;

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const results = rows.map((r) => ({
    ...r,
    subjects: parseJsonArray(String(r.subjects_json || '[]')),
  }));
  res.json({ results });
});

app.post('/api/results', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const studentId = Number(req.body?.student_id);
  const examName = cleanString(req.body?.exam_name, 120);
  const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
  const remarks = cleanString(req.body?.remarks, 400);
  const rawSubjects = Array.isArray(req.body?.subjects) ? req.body.subjects : [];

  if (!studentId || !examName || rawSubjects.length === 0) {
    res.status(400).json({ error: 'Student, examination name, and subject marks are required.' });
    return;
  }

  const student = db.prepare(`SELECT id, class_id FROM students WHERE id = ?`).get(studentId) as
    | { id: number; class_id: number }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Selected student was not found.' });
    return;
  }
  if (!teacherCanManageClass(user, student.class_id)) {
    res.status(403).json({ error: 'You can only publish results for students in your assigned classes.' });
    return;
  }

  const subjects: Array<{ subject: string; maxMarks: number; obtainedMarks: number }> = [];
  for (const s of rawSubjects) {
    const subject = cleanString(s?.subject, 80);
    const maxMarks = Number(s?.maxMarks);
    const obtainedMarks = Number(s?.obtainedMarks);
    if (!subject || !Number.isFinite(maxMarks) || maxMarks <= 0 || !Number.isFinite(obtainedMarks) || obtainedMarks < 0 || obtainedMarks > maxMarks) {
      res.status(400).json({
        error: `Invalid marks for subject "${subject || 'Unnamed'}". Obtained marks must be between 0 and maximum marks.`,
      });
      return;
    }
    subjects.push({ subject, maxMarks, obtainedMarks });
  }

  const computed = computeResultGrade(subjects);

  db.prepare(
    `INSERT INTO results (
      student_id, class_id, exam_name, academic_year, subjects_json,
      total_max, total_obtained, percentage, grade, status, remarks, published_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(student_id, exam_name, academic_year) DO UPDATE SET
      subjects_json = excluded.subjects_json,
      total_max = excluded.total_max,
      total_obtained = excluded.total_obtained,
      percentage = excluded.percentage,
      grade = excluded.grade,
      status = excluded.status,
      remarks = excluded.remarks,
      published_by = excluded.published_by,
      updated_at = datetime('now')`
  ).run(
    student.id,
    student.class_id,
    examName,
    academicYear,
    JSON.stringify(subjects),
    computed.total_max,
    computed.total_obtained,
    computed.percentage,
    computed.grade,
    computed.status,
    remarks,
    user.name
  );

  res.status(201).json({ success: true, computed });
});

app.delete('/api/results/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM results WHERE id = ?`).run(id);
  res.json({ success: true });
});

// ============================================================================
// STUDY MATERIALS
// ============================================================================

app.get('/api/study-materials', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  const classIdParam = req.query.class_id ? Number(req.query.class_id) : null;
  const subjectParam = cleanString(req.query.subject, 80);
  const search = cleanString(req.query.search, 80).toLowerCase();

  let sql = `
    SELECT m.*, CASE WHEN c.id IS NOT NULL THEN c.name || ' - ' || c.section ELSE 'All Classes' END AS class_name
    FROM study_materials m
    LEFT JOIN classes c ON c.id = m.class_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (user.role === 'student') {
    sql += ` AND (m.class_id = ? OR m.class_id IS NULL)`;
    params.push(user.classId);
  } else if (user.role === 'teacher') {
    const allowed = user.assignedClassIds || [];
    if (allowed.length > 0) {
      const placeholders = allowed.map(() => '?').join(',');
      sql += ` AND (m.class_id IN (${placeholders}) OR m.class_id IS NULL)`;
      params.push(...allowed);
    } else {
      sql += ` AND m.class_id IS NULL`;
    }
  }

  if (classIdParam && user.role !== 'student') {
    sql += ` AND (m.class_id = ? OR m.class_id IS NULL)`;
    params.push(classIdParam);
  }
  if (subjectParam && subjectParam !== 'All') {
    sql += ` AND m.subject = ?`;
    params.push(subjectParam);
  }
  if (search) {
    sql += ` AND (LOWER(m.title) LIKE ? OR LOWER(m.description) LIKE ? OR LOWER(m.subject) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  sql += ` ORDER BY m.created_at DESC, m.id DESC`;
  const materials = db.prepare(sql).all(...params);
  res.json({ materials });
});

app.post(
  '/api/study-materials',
  requireAuth(['teacher', 'admin']),
  uploadMemory.single('file'),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    const classId = req.body?.class_id ? Number(req.body.class_id) : null;
    const subject = cleanString(req.body?.subject, 80);
    const title = cleanString(req.body?.title, 180);
    const description = cleanString(req.body?.description, 1500);

    if (!subject || !title || !description) {
      res.status(400).json({ error: 'Subject, title, and description are required.' });
      return;
    }
    if (classId && !teacherCanManageClass(user, classId)) {
      res.status(403).json({ error: 'You can only upload study materials for your assigned classes.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Please attach a PDF study material document.' });
      return;
    }
    if (!isValidPdfBuffer(req.file.buffer)) {
      res.status(400).json({ error: 'Uploaded file must be a valid PDF document.' });
      return;
    }

    const storedFilename = `mat_${crypto.randomUUID()}.pdf`;
    const originalName = sanitizeFilenameDisplay(req.file.originalname || `${title}.pdf`);
    const targetPath = resolveConfinedPath(UPLOAD_MATERIALS_DIR, storedFilename);
    if (!targetPath) {
      res.status(400).json({ error: 'Invalid file destination.' });
      return;
    }
    fs.writeFileSync(targetPath, req.file.buffer);

    const result = db
      .prepare(
        `INSERT INTO study_materials (class_id, subject, title, description, file_filename, file_original_name, file_size, uploaded_by_name, uploaded_by_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        classId,
        subject,
        title,
        description,
        storedFilename,
        originalName,
        req.file.buffer.length,
        user.name,
        user.role
      );

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  }
);

app.delete('/api/study-materials/:id', requireAuth(['teacher', 'admin']), (req: AuthedRequest, res) => {
  const user = req.user!;
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM study_materials WHERE id = ?`).get(id) as
    | { id: number; class_id: number | null; file_filename: string; uploaded_by_name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }
  if (user.role !== 'admin' && existing.uploaded_by_name !== user.name) {
    res.status(403).json({ error: 'Only administrators or the uploading teacher can remove this file.' });
    return;
  }
  db.prepare(`DELETE FROM study_materials WHERE id = ?`).run(id);
  const filePath = resolveConfinedPath(UPLOAD_MATERIALS_DIR, existing.file_filename);
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  res.json({ success: true });
});

// ============================================================================
// GALLERY
// ============================================================================

app.get('/api/gallery', (req, res) => {
  const category = cleanString(req.query.category, 60);
  let sql = `SELECT * FROM gallery WHERE 1=1`;
  const params: unknown[] = [];
  if (category && category !== 'All') {
    sql += ` AND category = ?`;
    params.push(category);
  }
  sql += ` ORDER BY event_date DESC, id DESC`;
  const items = db.prepare(sql).all(...params);
  res.json({ items });
});

app.post(
  '/api/gallery',
  requireAuth(['admin']),
  uploadMemory.single('photo'),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    const title = cleanString(req.body?.title, 160);
    const category = cleanString(req.body?.category, 60);
    const description = cleanString(req.body?.description, 800);
    const eventDate = cleanString(req.body?.event_date, 10) || new Date().toISOString().slice(0, 10);

    const validCategories = [
      'School Functions',
      'Annual Day',
      'Independence Day',
      'Republic Day',
      'Sports Activities',
      'Cultural Programmes',
      'Classroom Activities',
      'Educational Trips',
    ];

    if (!title || !validCategories.includes(category) || !isIsoDate(eventDate)) {
      res.status(400).json({ error: 'Title, valid category, and event date are required.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Please select a photograph (JPEG, PNG, or WebP) to upload.' });
      return;
    }
    if (req.file.buffer.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Photograph must be smaller than 8 MB.' });
      return;
    }

    const detected = detectImageMime(req.file.buffer);
    if (!detected) {
      res.status(400).json({ error: 'Only valid JPEG, PNG, or WebP images are accepted.' });
      return;
    }

    const filename = `gal_${crypto.randomUUID()}${detected.ext}`;
    const targetPath = resolveConfinedPath(UPLOAD_GALLERY_DIR, filename);
    if (!targetPath) {
      res.status(400).json({ error: 'Invalid image path.' });
      return;
    }
    fs.writeFileSync(targetPath, req.file.buffer);

    const imageUrl = `/api/files/gallery/${filename}`;
    const result = db
      .prepare(
        `INSERT INTO gallery (title, category, description, event_date, image_url, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(title, category, description, eventDate, imageUrl, user.name);

    res.status(201).json({ id: Number(result.lastInsertRowid), image_url: imageUrl });
  }
);

app.delete('/api/gallery/:id', requireAuth(['admin']), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare(`SELECT image_url FROM gallery WHERE id = ?`).get(id) as
    | { image_url: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Gallery photo not found.' });
    return;
  }
  db.prepare(`DELETE FROM gallery WHERE id = ?`).run(id);
  if (existing.image_url.startsWith('/api/files/gallery/')) {
    const filename = existing.image_url.replace('/api/files/gallery/', '');
    const targetPath = resolveConfinedPath(UPLOAD_GALLERY_DIR, filename);
    if (targetPath && fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  }
  res.json({ success: true });
});

// ============================================================================
// SAFE FILE DOWNLOAD & IMAGE SERVING
// ============================================================================

app.get('/api/files/homework/:filename', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  const filename = req.params.filename;
  const hw = db
    .prepare(`SELECT class_id, attachment_original_name FROM homework WHERE attachment_filename = ?`)
    .get(filename) as { class_id: number; attachment_original_name: string | null } | undefined;

  if (!hw) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  if (user.role === 'student' && hw.class_id !== user.classId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  if (user.role === 'teacher' && !teacherCanManageClass(user, hw.class_id)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const targetPath = resolveConfinedPath(UPLOAD_HOMEWORK_DIR, filename);
  if (!targetPath || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'File not found on server.' });
    return;
  }
  const downloadName = sanitizeFilenameDisplay(hw.attachment_original_name || filename);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.sendFile(targetPath);
});

app.get('/api/files/materials/:filename', requireAuth(), (req: AuthedRequest, res) => {
  const user = req.user!;
  const filename = req.params.filename;
  const mat = db
    .prepare(`SELECT class_id, file_original_name FROM study_materials WHERE file_filename = ?`)
    .get(filename) as { class_id: number | null; file_original_name: string } | undefined;

  if (!mat) {
    res.status(404).json({ error: 'Study material not found.' });
    return;
  }
  if (user.role === 'student' && mat.class_id !== null && mat.class_id !== user.classId) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const targetPath = resolveConfinedPath(UPLOAD_MATERIALS_DIR, filename);
  if (!targetPath || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'File not found on server.' });
    return;
  }
  const downloadName = sanitizeFilenameDisplay(mat.file_original_name || filename);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.sendFile(targetPath);
});

app.get('/api/files/gallery/:filename', (req, res) => {
  const filename = req.params.filename;
  const targetPath = resolveConfinedPath(UPLOAD_GALLERY_DIR, filename);
  if (!targetPath || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  res.sendFile(targetPath);
});

app.get('/api/download/android-project.zip', (_req, res) => {
  const exportsDir = path.resolve(process.cwd(), 'exports');
  const zipPath = resolveConfinedPath(exportsDir, 'SBR_Public_School_Android_Project.zip');
  if (!zipPath || !fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Android project archive not found.' });
    return;
  }
  try {
    const zipBuffer = fs.readFileSync(zipPath);
    if (
      zipBuffer.length < 22 ||
      zipBuffer[0] !== 0x50 ||
      zipBuffer[1] !== 0x4b ||
      zipBuffer[2] !== 0x03 ||
      zipBuffer[3] !== 0x04
    ) {
      res.status(500).json({ error: 'Android project archive failed integrity check.' });
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="SBR_Public_School_Android_Project.zip"'
    );
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(zipBuffer);
  } catch (err) {
    console.error('Failed to read Android project zip:', err);
    res.status(500).json({ error: 'Unable to read Android project archive.' });
  }
});

// Mount extended school management & PDF reporting routes
// Mount Star of the Week nomination, approval, archive & PDF report routes
// (must precede extendedRoutes' wildcard /api/reports/pdf/:reportType)
registerStarOfWeekRoutes(app, {
  requireAuth,
  teacherCanManageClass,
  uploadMemory,
});

// Mount extended modules (Teaching/Non-Teaching Staff, Admission, Print/PDF Reports)
registerExtendedRoutes(app, {
  requireAuth,
  attachOptionalAuth,
  teacherCanManageClass,
  uploadMemory,
});

// Mount Staff Leave Management routes & PDF exports
registerLeaveRoutes(app, {
  requireAuth,
  uploadMemory,
});

// Mount Hall Ticket Generation routes & PDF exports
registerHallTicketRoutes(app, {
  requireAuth,
  teacherCanManageClass,
});

// Mount Transactional Fee Collection, Official Fee Receipt PDF & Permanent Cloud Sync routes first
// (must precede legacy /api/fees/:id routes so /api/fees/account is never shadowed)
registerFeeAndSyncRoutes(app, requireAuth);

// Mount School Transport Management routes (Buses, Routes, Students, Fees, Fuel, Maintenance & Reports)
registerTransportRoutes(app, requireAuth);

// Mount Digital Signature Management routes (Teachers, Principal/Headmaster & Administrator)
registerSignatureRoutes(app, requireAuth);

// Mount Forgot Password, Accounts/Audit, WhatsApp Communication & Legacy Fee routes
registerAdminEnhancementsRoutes(app, requireAuth);

// Express JSON error handler (including multer file size errors)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Upload error: ${err.message}` });
    return;
  }
  console.error('Server error:', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

async function startServer() {
  const httpServer = http.createServer(app);
  // Tune HTTP keep-alive timeouts for Google Cloud Run / GFE load balancer stability
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;

  const webManifestPayload = {
    id: '/',
    name: 'SBR Public School — Shorapur',
    short_name: 'SBR School',
    description:
      'Official School Management App for Sharnbasva Residential Public School, Shorapur, Karnataka, India.',
    theme_color: '#1e3a8a',
    background_color: '#ffffff',
    display: 'standalone',
    orientation: 'portrait-primary',
    start_url: '/',
    scope: '/',
    icons: [
      {
        src: '/pwa-192x192.png?v=20261210',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png?v=20261210',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png?v=20261210',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };

  // Guarantee unknown /api/* paths always return 404 JSON (never SPA index.html)
  app.all('/api/*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.json(webManifestPayload);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(`
export class ErrorOverlay extends HTMLElement {}
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) { return url; }
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            if (filePath.endsWith('sw.js')) {
              res.setHeader('Service-Worker-Allowed', '/');
            }
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) &&
            /\.[a-f0-9]{8,}\.(js|css)$/i.test(filePath)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      // NEVER serve index.html for missing JS/CSS/image/API assets — prevents MIME-type script crash & reload loops!
      const p = req.path.toLowerCase();
      if (
        p.startsWith('/api/') ||
        p.startsWith('/assets/') ||
        p.startsWith('/uploads/') ||
        /\.(js|mjs|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff|woff2|ttf|json|pdf|zip)$/.test(p)
      ) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).send('Asset not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let isShuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Received ${signal}. Closing server and checkpointing SQLite database...`);
    const forceExitTimer = setTimeout(() => {
      checkpointAndCloseDatabase();
      process.exit(0);
    }, 8000);
    forceExitTimer.unref();

    httpServer.close(() => {
      checkpointAndCloseDatabase();
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SBR Public School Management Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
