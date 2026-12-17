import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, NextFunction, Request, Response } from 'express';
import type multer from 'multer';
import { bumpDataRevision, db, logAdminAudit, UPLOAD_PHOTOS_DIR } from './database.ts';
import { cleanString, detectImageMime, isIsoDate } from './security.ts';
import { generateTablePdf } from './reportPdfGenerator.ts';
import {
  generateStarOfWeekPosterPdf,
  type StarCertificateStudent,
} from './starOfWeekPdfGenerator.ts';
import { resolveSignatureBufferBySlot } from './signatureHelpers.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
}

type RequireAuthMiddleware = (
  allowedRoles?: UserRole[]
) => (req: AuthedRequest, res: Response, next: NextFunction) => void;

const ALLOWED_STATUSES = ['Pending', 'Approved', 'Rejected', 'Published'] as const;
const ALLOWED_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const ALLOWED_WEEKS_OF_MONTH = [
  'First Week',
  'Second Week',
  'Third Week',
  'Fourth Week',
] as const;

function isValidMonth(val: string): boolean {
  return (ALLOWED_MONTHS as readonly string[]).includes(val);
}

function isValidWeekOfMonth(val: string): boolean {
  return (ALLOWED_WEEKS_OF_MONTH as readonly string[]).includes(val);
}

function formatStarPeriod(selectedMonth?: string, weekOfMonth?: string, fallbackLabel?: string): string {
  const m = (selectedMonth || '').trim();
  const w = (weekOfMonth || '').trim();
  if (m && w) return `${m} – ${w}`;
  if (m) return m;
  if (w) return w;
  return (fallbackLabel || '').trim();
}

function formatMonthOnly(isoDate: string): string {
  try {
    const d = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      month: 'long',
      timeZone: 'UTC',
    });
  } catch {
    return '';
  }
}

function formatMonthYearLabel(isoDate: string): string {
  try {
    const d = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return '';
  }
}

/**
 * Checks whether a class name belongs to Classes 1 through 10 (1st Standard to 10th Standard).
 */
export function isEligibleStarClass(className: string): boolean {
  const normalized = (className || '').trim().toLowerCase();
  if (!normalized) return false;
  if (
    normalized.includes('montessori') ||
    normalized.includes('nursery') ||
    normalized.includes('lkg') ||
    normalized.includes('ukg') ||
    normalized.includes('pre-kg') ||
    normalized.includes('kindergarten')
  ) {
    return false;
  }
  const match = normalized.match(/\b(10|[1-9])(st|nd|rd|th)?\b/);
  if (!match) return false;
  const num = Number(match[1]);
  return num >= 1 && num <= 10;
}

function formatTime12Hour(hhmm: string): string {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm || '');
  if (!m) return '3:15 PM';
  let h = Number(m[1]);
  const min = m[2];
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${min} ${ampm}`;
}

function getCurrentIstHhMm(): string {
  const now = new Date();
  // Format in Asia/Kolkata (IST, UTC+05:30)
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = parts.find((p) => p.type === 'hour')?.value || '09';
    const m = parts.find((p) => p.type === 'minute')?.value || '00';
    return `${h}:${m}`;
  } catch {
    const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
    const d = new Date(istMs);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  }
}

function formatWeekLabel(weekStart: string, weekEnd: string): string {
  try {
    const start = new Date(`${weekStart}T00:00:00Z`);
    const end = new Date(`${weekEnd}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return `${weekStart} to ${weekEnd}`;
    }
    const fmt = (d: Date) =>
      d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    return `${fmt(start)} – ${fmt(end)}`;
  } catch {
    return `${weekStart} to ${weekEnd}`;
  }
}

function getDefaultCurrentWeekRange(): { weekStart: string; weekEnd: string } {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon, ...
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(now);
  mon.setDate(now.getDate() + diffToMon);
  const sat = new Date(mon);
  sat.setDate(mon.getDate() + 5);
  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { weekStart: toIso(mon), weekEnd: toIso(sat) };
}

function getStarSettings() {
  db.prepare(
    `INSERT OR IGNORE INTO star_of_the_week_settings (id, submission_deadline, is_submission_open, enforce_deadline)
     VALUES (1, '15:15', 1, 1)`
  ).run();

  const row = db
    .prepare(`SELECT * FROM star_of_the_week_settings WHERE id = 1`)
    .get() as {
    submission_deadline: string;
    is_submission_open: number;
    enforce_deadline: number;
    updated_by: string;
    updated_at: string;
  };

  const deadline = /^([01]\d|2[0-3]):([0-5]\d)$/.test(row?.submission_deadline || '')
    ? row.submission_deadline
    : '15:15';
  const currentIst = getCurrentIstHhMm();
  const isPastDeadlineNow = Boolean(row?.enforce_deadline) && currentIst > deadline;

  return {
    submission_deadline: deadline,
    submission_deadline_display: formatTime12Hour(deadline),
    is_submission_open: Boolean(row?.is_submission_open ?? 1),
    enforce_deadline: Boolean(row?.enforce_deadline ?? 1),
    is_past_deadline_now: isPastDeadlineNow,
    current_ist_time: formatTime12Hour(currentIst),
    updated_by: row?.updated_by || '',
    updated_at: row?.updated_at || '',
  };
}

function saveUploadedStarPhoto(file: Express.Multer.File): {
  url?: string;
  dataUrl?: string;
  error?: string;
} {
  if (file.size > 4 * 1024 * 1024) {
    return { error: 'Student photograph must be 4 MB or smaller.' };
  }
  const detected = detectImageMime(file.buffer);
  if (!detected) {
    return { error: 'Only valid JPG, PNG, or WebP images are allowed for Star of the Week photos.' };
  }
  // Strip any leading dot from detected.ext (e.g. '.jpg' -> 'jpg') so filename never contains '..'
  const cleanExt = detected.ext.replace(/^\.+/, '') || 'jpg';
  const filename = `sotw_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${cleanExt}`;
  const fullPath = path.join(UPLOAD_PHOTOS_DIR, filename);
  fs.writeFileSync(fullPath, file.buffer);

  // Store durable data URI copy (up to 450 KB raw) in SQLite/Firestore so photos survive Cloud Run restarts
  const dataUrl =
    file.buffer.length <= 450 * 1024
      ? `data:${detected.mime};base64,${file.buffer.toString('base64')}`
      : '';

  return { url: `/api/files/photos/${filename}`, dataUrl };
}

function normalizeStandardKey(className: string): string {
  const m = (className || '').toLowerCase().match(/\b(10|[1-9])(st|nd|rd|th)?\b/);
  return m ? `std-${m[1]}` : (className || '').trim().toLowerCase();
}

const STAR_SELECT_SQL = `
  SELECT
    sw.id,
    sw.student_id,
    s.student_code,
    COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
    s.full_name AS student_name,
    s.roll_number,
    sw.class_id,
    c.name AS class_name,
    c.section,
    sw.week_start,
    sw.week_end,
    sw.week_label,
    COALESCE(sw.selected_month, '') AS selected_month,
    COALESCE(sw.week_of_month, '') AS week_of_month,
    COALESCE(NULLIF(sw.academic_year, ''), c.academic_year, '2026-2027') AS academic_year,
    sw.criteria_classwork,
    sw.criteria_test_scores,
    sw.criteria_improvement,
    sw.criteria_participation,
    sw.achievements,
    sw.appreciation_message,
    COALESCE(NULLIF(sw.photo_url, ''), s.photo_url, '') AS photo_url,
    sw.photo_data_url,
    sw.status,
    sw.nominated_by_role,
    sw.nominated_by_id,
    sw.nominated_by_name,
    sw.approved_by_name,
    sw.published_at,
    sw.notification_sent,
    sw.created_at,
    sw.updated_at
  FROM star_of_the_week sw
  JOIN students s ON s.id = sw.student_id
  JOIN classes c ON c.id = sw.class_id
`;

export function getLatestPublishedStars() {
  const latestWeekRow = db
    .prepare(
      `SELECT week_start, week_end, week_label,
              COALESCE(selected_month, '') AS selected_month,
              COALESCE(week_of_month, '') AS week_of_month
       FROM star_of_the_week
       WHERE status = 'Published'
       ORDER BY week_start DESC, published_at DESC, id DESC
       LIMIT 1`
    )
    .get() as
    | {
        week_start: string;
        week_end: string;
        week_label: string;
        selected_month: string;
        week_of_month: string;
      }
    | undefined;

  if (!latestWeekRow) {
    return { latestWeek: null, winners: [], pastWeeks: [] };
  }

  const winners = db
    .prepare(
      `${STAR_SELECT_SQL}
       WHERE sw.status = 'Published' AND sw.week_start = ?
       ORDER BY c.sort_order ASC, c.name ASC, c.section ASC, sw.id ASC`
    )
    .all(latestWeekRow.week_start);

  const pastWeeks = db
    .prepare(
      `SELECT week_start, week_end, MAX(week_label) AS week_label,
              MAX(COALESCE(selected_month, '')) AS selected_month,
              MAX(COALESCE(week_of_month, '')) AS week_of_month,
              COUNT(*) AS winner_count
       FROM star_of_the_week
       WHERE status = 'Published'
       GROUP BY week_start, week_end
       ORDER BY week_start DESC
       LIMIT 52`
    )
    .all();

  return {
    latestWeek: latestWeekRow,
    winners,
    pastWeeks,
  };
}

export function registerStarOfWeekRoutes(
  app: Express,
  deps: {
    requireAuth: RequireAuthMiddleware;
    teacherCanManageClass: (user: AuthUser, classId: number) => boolean;
    uploadMemory: multer.Multer;
  }
): void {
  const { requireAuth, teacherCanManageClass, uploadMemory } = deps;

  // --------------------------------------------------------------------------
  // 1. PUBLIC HOME PAGE & ARCHIVE DISPLAY (No login required)
  // --------------------------------------------------------------------------
  app.get('/api/public/star-of-the-week', (req: Request, res: Response) => {
    const requestedWeek = cleanString(req.query.week_start, 20);
    const classId = Number(req.query.class_id) || 0;
    const search = cleanString(req.query.search, 80).toLowerCase();

    const { latestWeek, pastWeeks } = getLatestPublishedStars();

    const conditions: string[] = [`sw.status = 'Published'`];
    const params: unknown[] = [];

    if (requestedWeek && isIsoDate(requestedWeek)) {
      conditions.push(`sw.week_start = ?`);
      params.push(requestedWeek);
    } else if (!search && !classId && latestWeek) {
      conditions.push(`sw.week_start = ?`);
      params.push(latestWeek.week_start);
    }

    if (classId > 0) {
      conditions.push(`sw.class_id = ?`);
      params.push(classId);
    }

    if (search) {
      conditions.push(
        `(LOWER(s.full_name) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(sw.week_label) LIKE ? OR LOWER(COALESCE(sw.selected_month, '')) LIKE ? OR LOWER(COALESCE(sw.week_of_month, '')) LIKE ? OR LOWER(sw.achievements) LIKE ?)`
      );
      const q = `%${search}%`;
      params.push(q, q, q, q, q, q);
    }

    const winners = db
      .prepare(
        `${STAR_SELECT_SQL}
         WHERE ${conditions.join(' AND ')}
         ORDER BY sw.week_start DESC, c.sort_order ASC, c.name ASC, sw.id ASC
         LIMIT 120`
      )
      .all(...params);

    res.json({
      latestWeek,
      selectedWeek: requestedWeek || latestWeek?.week_start || null,
      winners,
      pastWeeks,
    });
  });

  // --------------------------------------------------------------------------
  // 2. SETTINGS (Configurable Submission Deadline — default 3:15 PM)
  // --------------------------------------------------------------------------
  app.get(
    '/api/star-of-the-week/settings',
    requireAuth(['admin', 'teacher', 'student']),
    (_req: AuthedRequest, res: Response) => {
      res.json({ settings: getStarSettings() });
    }
  );

  app.put(
    '/api/star-of-the-week/settings',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const deadline = cleanString(req.body?.submission_deadline, 10) || '15:15';
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(deadline)) {
        res.status(400).json({ error: 'Submission deadline must be a valid time in HH:MM format (e.g., 15:15).' });
        return;
      }
      const isOpen = req.body?.is_submission_open === false || req.body?.is_submission_open === 0 ? 0 : 1;
      const enforceDeadline =
        req.body?.enforce_deadline === false || req.body?.enforce_deadline === 0 ? 0 : 1;

      db.prepare(
        `INSERT INTO star_of_the_week_settings (id, submission_deadline, is_submission_open, enforce_deadline, updated_by, updated_at)
         VALUES (1, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           submission_deadline = excluded.submission_deadline,
           is_submission_open = excluded.is_submission_open,
           enforce_deadline = excluded.enforce_deadline,
           updated_by = excluded.updated_by,
           updated_at = datetime('now')`
      ).run(deadline, isOpen, enforceDeadline, req.user!.name);

      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_SETTINGS',
        'star_of_the_week_settings',
        '1',
        `Updated Star of the Week deadline to ${formatTime12Hour(deadline)} (Submissions ${isOpen ? 'Open' : 'Closed'})`
      );

      res.json({ settings: getStarSettings() });
    }
  );

  // --------------------------------------------------------------------------
  // 3. ELIGIBLE CLASSES (Classes 1 to 10)
  // --------------------------------------------------------------------------
  app.get(
    '/api/star-of-the-week/eligible-classes',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res: Response) => {
      const allClasses = db
        .prepare(
          `SELECT id, name, section, academic_year, class_teacher_id, room_no
           FROM classes
           ORDER BY sort_order ASC, name ASC, section ASC`
        )
        .all() as Array<{
        id: number;
        name: string;
        section: string;
        academic_year: string;
        class_teacher_id: number | null;
        room_no: string;
      }>;

      const eligible = allClasses.filter((c) => isEligibleStarClass(c.name));
      const user = req.user!;
      const classesForUser =
        user.role === 'admin'
          ? eligible
          : eligible.filter((c) => teacherCanManageClass(user, c.id)).length > 0
          ? eligible.filter((c) => teacherCanManageClass(user, c.id))
          : eligible;

      res.json({
        classes: classesForUser,
        allEligibleClasses: eligible,
        defaultWeek: getDefaultCurrentWeekRange(),
      });
    }
  );

  // --------------------------------------------------------------------------
  // 4. LIST NOMINATIONS & PUBLISHED WINNERS (Searchable by student, class, week)
  // --------------------------------------------------------------------------
  app.get(
    '/api/star-of-the-week',
    requireAuth(['admin', 'teacher', 'student']),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const weekStart = cleanString(req.query.week_start, 20);
      const classId = Number(req.query.class_id) || 0;
      const status = cleanString(req.query.status, 24);
      const search = cleanString(req.query.search, 100).toLowerCase();

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (user.role === 'student') {
        conditions.push(`sw.status = 'Published'`);
      }

      if (weekStart && isIsoDate(weekStart)) {
        conditions.push(`sw.week_start = ?`);
        params.push(weekStart);
      }
      if (classId > 0) {
        conditions.push(`sw.class_id = ?`);
        params.push(classId);
      }
      if (status && (ALLOWED_STATUSES as readonly string[]).includes(status)) {
        conditions.push(`sw.status = ?`);
        params.push(status);
      }
      const selectedMonthFilter = cleanString(req.query.selected_month, 24);
      const weekOfMonthFilter = cleanString(req.query.week_of_month, 30);
      if (selectedMonthFilter && isValidMonth(selectedMonthFilter)) {
        conditions.push(`sw.selected_month = ?`);
        params.push(selectedMonthFilter);
      }
      if (weekOfMonthFilter && isValidWeekOfMonth(weekOfMonthFilter)) {
        conditions.push(`sw.week_of_month = ?`);
        params.push(weekOfMonthFilter);
      }
      if (search) {
        conditions.push(
          `(LOWER(s.full_name) LIKE ? OR LOWER(s.student_code) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(sw.week_label) LIKE ? OR LOWER(COALESCE(sw.selected_month, '')) LIKE ? OR LOWER(COALESCE(sw.week_of_month, '')) LIKE ? OR LOWER(sw.achievements) LIKE ? OR LOWER(sw.appreciation_message) LIKE ?)`
        );
        const q = `%${search}%`;
        params.push(q, q, q, q, q, q, q, q);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const records = db
        .prepare(
          `${STAR_SELECT_SQL}
           ${whereClause}
           ORDER BY sw.week_start DESC, c.sort_order ASC, sw.created_at DESC, sw.id DESC`
        )
        .all(...params);

      const weeks = db
        .prepare(
          `SELECT week_start, week_end, MAX(week_label) AS week_label,
                  MAX(COALESCE(selected_month, '')) AS selected_month,
                  MAX(COALESCE(week_of_month, '')) AS week_of_month,
                  COUNT(*) AS total_count,
                  SUM(CASE WHEN status = 'Published' THEN 1 ELSE 0 END) AS published_count
           FROM star_of_the_week
           GROUP BY week_start, week_end
           ORDER BY week_start DESC`
        )
        .all();

      res.json({
        records,
        weeks,
        settings: getStarSettings(),
      });
    }
  );

  // --------------------------------------------------------------------------
  // 5. CREATE NOMINATION (Teacher) OR DIRECT SELECTION (Admin)
  // --------------------------------------------------------------------------
  app.post(
    '/api/star-of-the-week',
    requireAuth(['admin', 'teacher']),
    uploadMemory.single('photo'),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const settings = getStarSettings();

      // Enforce configurable submission deadline for Teachers (default 3:15 PM IST)
      if (user.role === 'teacher') {
        if (!settings.is_submission_open) {
          res.status(403).json({
            error:
              'Star of the Week submissions are currently closed by the Administrator. Please contact the school office.',
          });
          return;
        }
        if (settings.enforce_deadline && settings.is_past_deadline_now) {
          res.status(403).json({
            error: `The submission deadline (${settings.submission_deadline_display} IST) has passed for today (current time: ${settings.current_ist_time} IST). Please ask the Administrator to extend the deadline if needed.`,
          });
          return;
        }
      }

      const studentId = Number(req.body?.student_id);
      const classId = Number(req.body?.class_id);
      const defaults = getDefaultCurrentWeekRange();
      const weekStart = cleanString(req.body?.week_start, 20) || defaults.weekStart;
      const weekEnd = cleanString(req.body?.week_end, 20) || defaults.weekEnd;
      const selectedMonth = cleanString(req.body?.selected_month, 24);
      const weekOfMonth = cleanString(req.body?.week_of_month, 30);
      const criteriaClasswork = cleanString(req.body?.criteria_classwork, 300);
      const criteriaTestScores = cleanString(req.body?.criteria_test_scores, 300);
      const criteriaImprovement = cleanString(req.body?.criteria_improvement, 300);
      const criteriaParticipation = cleanString(req.body?.criteria_participation, 300);
      const achievements = cleanString(req.body?.achievements, 800);
      const appreciationMessage = cleanString(req.body?.appreciation_message, 800);
      // Publish directly without Administrator approval for both teachers and administrators
      const sendNotification =
        req.body?.send_notification === true || req.body?.send_notification === 'true';

      if (!Number.isInteger(studentId) || studentId <= 0) {
        res.status(400).json({ error: 'Please select a valid student.' });
        return;
      }
      if (!selectedMonth || !isValidMonth(selectedMonth)) {
        res.status(400).json({
          error: 'Please select the Month (January through December).',
        });
        return;
      }
      if (!weekOfMonth || !isValidWeekOfMonth(weekOfMonth)) {
        res.status(400).json({
          error: 'Please select the Week (First Week, Second Week, Third Week, or Fourth Week).',
        });
        return;
      }
      if (!isIsoDate(weekStart) || !isIsoDate(weekEnd) || weekEnd < weekStart) {
        res.status(400).json({ error: 'Please select a valid week start and week end date.' });
        return;
      }
      if (!achievements && !appreciationMessage) {
        res.status(400).json({
          error: 'Please enter the student achievements or a short appreciation message.',
        });
        return;
      }

      const student = db
        .prepare(
          `SELECT s.id, s.full_name, s.class_id, s.photo_url, c.name AS class_name, c.section,
                  COALESCE(NULLIF(c.academic_year, ''), '2026-2027') AS academic_year
           FROM students s
           JOIN classes c ON c.id = s.class_id
           WHERE s.id = ?`
        )
        .get(studentId) as
        | {
            id: number;
            full_name: string;
            class_id: number;
            photo_url: string;
            class_name: string;
            section: string;
            academic_year: string;
          }
        | undefined;

      if (!student) {
        res.status(404).json({ error: 'Selected student record was not found.' });
        return;
      }

      const resolvedClassId = classId > 0 ? classId : student.class_id;
      if (resolvedClassId !== student.class_id) {
        res.status(400).json({ error: 'Selected student does not belong to the chosen class.' });
        return;
      }

      if (!isEligibleStarClass(student.class_name)) {
        res.status(400).json({
          error: `Star of the Week is available for Classes 1 to 10 only (selected student is in ${student.class_name}).`,
        });
        return;
      }

      let photoUrl = student.photo_url || '';
      let photoDataUrl = '';
      if (req.file) {
        const saved = saveUploadedStarPhoto(req.file);
        if (saved.error) {
          res.status(400).json({ error: saved.error });
          return;
        }
        photoUrl = saved.url || photoUrl;
        photoDataUrl = saved.dataUrl || '';

        // If the student profile did not yet have a saved photo, link this verified photo to the student ID
        if (!student.photo_url && photoUrl) {
          db.prepare(`UPDATE students SET photo_url = ? WHERE id = ?`).run(photoUrl, student.id);
        }
      }

      const weekLabel = cleanString(req.body?.week_label, 80) || formatWeekLabel(weekStart, weekEnd);
      const academicYear = cleanString(req.body?.academic_year, 24) || student.academic_year || '2026-2027';
      const status = 'Published';
      const approvedBy = user.name;
      const publishedAt = new Date().toISOString();

      const result = db
        .prepare(
          `INSERT INTO star_of_the_week (
            student_id, class_id, week_start, week_end, week_label, selected_month, week_of_month, academic_year,
            criteria_classwork, criteria_test_scores, criteria_improvement, criteria_participation,
            achievements, appreciation_message, photo_url, photo_data_url, status,
            nominated_by_role, nominated_by_id, nominated_by_name,
            approved_by_name, published_at, notification_sent
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          student.id,
          student.class_id,
          weekStart,
          weekEnd,
          weekLabel,
          selectedMonth,
          weekOfMonth,
          academicYear,
          criteriaClasswork,
          criteriaTestScores,
          criteriaImprovement,
          criteriaParticipation,
          achievements,
          appreciationMessage,
          photoUrl,
          photoDataUrl,
          status,
          user.role,
          user.id,
          user.name,
          approvedBy,
          publishedAt,
          0
        );

      const newId = Number(result.lastInsertRowid);
      const periodText = formatStarPeriod(selectedMonth, weekOfMonth, weekLabel);

      // Optional school announcement notification ONLY if explicitly opted in by the submitting user
      if (sendNotification) {
        const noticeTitle = `Star of the Week: ${student.full_name} (${student.class_name} - ${student.section})`;
        const noticeMessage = `Congratulations to ${student.full_name} of ${student.class_name} - Section ${student.section} for being selected as Star of the Week (${periodText})! ${appreciationMessage || achievements}`;
        db.prepare(
          `INSERT INTO notifications (title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role)
           VALUES (?, ?, 'School Announcement', 'All', NULL, 0, ?, ?)`
        ).run(noticeTitle, noticeMessage, user.name, user.role);
        db.prepare(`UPDATE star_of_the_week SET notification_sent = 1 WHERE id = ?`).run(newId);
      }

      if (user.role === 'admin') {
        logAdminAudit(
          user.code,
          user.name,
          'PUBLISH_STAR_OF_WEEK',
          'star_of_the_week',
          String(newId),
          `Published Star of the Week for ${student.full_name} (${student.class_name}) – ${periodText}`
        );
      }

      bumpDataRevision();
      const created = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(newId);
      res.status(201).json({ record: created });
    }
  );

  // --------------------------------------------------------------------------
  // 6. UPDATE NOMINATION / PUBLISHED ENTRY (Admin, or Teacher on own Pending)
  // --------------------------------------------------------------------------
  app.put(
    '/api/star-of-the-week/:id',
    requireAuth(['admin', 'teacher']),
    uploadMemory.single('photo'),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid Star of the Week record ID.' });
        return;
      }

      const existing = db.prepare(`SELECT * FROM star_of_the_week WHERE id = ?`).get(id) as
        | {
            id: number;
            student_id: number;
            class_id: number;
            week_start: string;
            week_end: string;
            week_label: string;
            selected_month?: string;
            week_of_month?: string;
            academic_year?: string;
            criteria_classwork: string;
            criteria_test_scores: string;
            criteria_improvement: string;
            criteria_participation: string;
            achievements: string;
            appreciation_message: string;
            photo_url: string;
            status: string;
            nominated_by_role: string;
            nominated_by_id: number;
            approved_by_name: string;
            published_at: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Star of the Week record not found.' });
        return;
      }

      const user = req.user!;

      const weekStart = cleanString(req.body?.week_start, 20) || existing.week_start;
      const weekEnd = cleanString(req.body?.week_end, 20) || existing.week_end;
      if (!isIsoDate(weekStart) || !isIsoDate(weekEnd) || weekEnd < weekStart) {
        res.status(400).json({ error: 'Invalid week start or end date.' });
        return;
      }

      let selectedMonth = existing.selected_month || '';
      if (req.body?.selected_month !== undefined) {
        const candidateMonth = cleanString(req.body.selected_month, 24);
        if (!candidateMonth || !isValidMonth(candidateMonth)) {
          res.status(400).json({
            error: 'Please select a valid Month (January through December).',
          });
          return;
        }
        selectedMonth = candidateMonth;
      }

      let weekOfMonth = existing.week_of_month || '';
      if (req.body?.week_of_month !== undefined) {
        const candidateWeek = cleanString(req.body.week_of_month, 30);
        if (!candidateWeek || !isValidWeekOfMonth(candidateWeek)) {
          res.status(400).json({
            error: 'Please select a valid Week (First Week, Second Week, Third Week, or Fourth Week).',
          });
          return;
        }
        weekOfMonth = candidateWeek;
      }

      const academicYear =
        req.body?.academic_year !== undefined
          ? cleanString(req.body.academic_year, 24) || existing.academic_year || '2026-2027'
          : existing.academic_year || '2026-2027';

      const weekLabel =
        cleanString(req.body?.week_label, 80) ||
        (weekStart !== existing.week_start || weekEnd !== existing.week_end
          ? formatWeekLabel(weekStart, weekEnd)
          : existing.week_label);

      const criteriaClasswork =
        req.body?.criteria_classwork !== undefined
          ? cleanString(req.body.criteria_classwork, 300)
          : existing.criteria_classwork;
      const criteriaTestScores =
        req.body?.criteria_test_scores !== undefined
          ? cleanString(req.body.criteria_test_scores, 300)
          : existing.criteria_test_scores;
      const criteriaImprovement =
        req.body?.criteria_improvement !== undefined
          ? cleanString(req.body.criteria_improvement, 300)
          : existing.criteria_improvement;
      const criteriaParticipation =
        req.body?.criteria_participation !== undefined
          ? cleanString(req.body.criteria_participation, 300)
          : existing.criteria_participation;
      const achievements =
        req.body?.achievements !== undefined
          ? cleanString(req.body.achievements, 800)
          : existing.achievements;
      const appreciationMessage =
        req.body?.appreciation_message !== undefined
          ? cleanString(req.body.appreciation_message, 800)
          : existing.appreciation_message;

      let status = existing.status === 'Pending' ? 'Published' : existing.status;
      let approvedBy = existing.approved_by_name || user.name;
      let publishedAt = existing.published_at || new Date().toISOString();

      if (typeof req.body?.status === 'string') {
        const requestedStatus = cleanString(req.body.status, 24);
        if (requestedStatus === 'Published') {
          status = 'Published';
          approvedBy = approvedBy || user.name;
          if (!publishedAt) {
            publishedAt = new Date().toISOString();
          }
        }
      }

      let photoUrl = existing.photo_url;
      let photoDataUrl = (existing as { photo_data_url?: string }).photo_data_url || '';
      if (req.file) {
        const saved = saveUploadedStarPhoto(req.file);
        if (saved.error) {
          res.status(400).json({ error: saved.error });
          return;
        }
        photoUrl = saved.url || photoUrl;
        photoDataUrl = saved.dataUrl || '';
        db.prepare(`UPDATE students SET photo_url = ? WHERE id = ? AND (photo_url IS NULL OR photo_url = '')`).run(
          photoUrl,
          existing.student_id
        );
      }

      db.prepare(
        `UPDATE star_of_the_week SET
          week_start = ?, week_end = ?, week_label = ?, selected_month = ?, week_of_month = ?, academic_year = ?,
          criteria_classwork = ?, criteria_test_scores = ?,
          criteria_improvement = ?, criteria_participation = ?,
          achievements = ?, appreciation_message = ?,
          photo_url = ?, photo_data_url = ?, status = ?, approved_by_name = ?, published_at = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        weekStart,
        weekEnd,
        weekLabel,
        selectedMonth,
        weekOfMonth,
        academicYear,
        criteriaClasswork,
        criteriaTestScores,
        criteriaImprovement,
        criteriaParticipation,
        achievements,
        appreciationMessage,
        photoUrl,
        photoDataUrl,
        status,
        approvedBy,
        publishedAt,
        id
      );

      if (user.role === 'admin') {
        const periodText = formatStarPeriod(selectedMonth, weekOfMonth, weekLabel);
        logAdminAudit(
          user.code,
          user.name,
          'UPDATE_STAR_OF_WEEK',
          'star_of_the_week',
          String(id),
          `Updated Star of the Week #${id} (Period: ${periodText}, Status: ${status})`
        );
      }

      bumpDataRevision();
      const updated = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(id);
      res.json({ record: updated });
    }
  );

  // --------------------------------------------------------------------------
  // 7. DIRECT PUBLISH (FOR ANY LEGACY UNPUBLISHED ENTRY) & MANUAL NOTIFICATION
  // --------------------------------------------------------------------------
  app.post(
    '/api/star-of-the-week/:id/publish',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }

      const existing = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(id) as
        | {
            id: number;
            student_name: string;
            class_name: string;
            section: string;
            week_label: string;
            achievements: string;
            appreciation_message: string;
            notification_sent: number;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Star of the Week entry not found.' });
        return;
      }

      const appreciationMessage =
        typeof req.body?.appreciation_message === 'string' && req.body.appreciation_message.trim()
          ? cleanString(req.body.appreciation_message, 800)
          : existing.appreciation_message;

      // Manual school announcement ONLY when explicitly opted in
      const sendNotification = req.body?.send_notification === true;

      db.prepare(
        `UPDATE star_of_the_week SET
          status = 'Published',
          appreciation_message = ?,
          approved_by_name = ?,
          published_at = CASE WHEN published_at = '' THEN datetime('now') ELSE published_at END,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(appreciationMessage, req.user!.name, id);

      if (sendNotification) {
        const noticeTitle = `Star of the Week: ${existing.student_name} (${existing.class_name} - ${existing.section})`;
        const noticeMessage = `Congratulations to ${existing.student_name} of ${existing.class_name} - Section ${existing.section} for being honoured as Star of the Week (${existing.week_label})! ${appreciationMessage || existing.achievements}`;
        db.prepare(
          `INSERT INTO notifications (title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role)
           VALUES (?, ?, 'School Announcement', 'All', NULL, 0, ?, ?)`
        ).run(noticeTitle, noticeMessage, req.user!.name, req.user!.role);
        db.prepare(`UPDATE star_of_the_week SET notification_sent = 1 WHERE id = ?`).run(id);
      }

      if (req.user!.role === 'admin') {
        logAdminAudit(
          req.user!.code,
          req.user!.name,
          'PUBLISH_STAR_OF_WEEK',
          'star_of_the_week',
          String(id),
          `Published Star of the Week for ${existing.student_name} (${existing.class_name} - ${existing.section})${sendNotification ? ' with notification' : ''}`
        );
      }

      bumpDataRevision();
      const updated = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(id);
      res.json({ record: updated });
    }
  );

  app.post(
    '/api/star-of-the-week/:id/notify',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }

      const existing = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(id) as
        | {
            id: number;
            student_name: string;
            class_id: number;
            class_name: string;
            section: string;
            week_label: string;
            achievements: string;
            appreciation_message: string;
            status: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Star of the Week record not found.' });
        return;
      }
      if (existing.status !== 'Published') {
        res.status(400).json({ error: 'Please publish the Star of the Week entry before sending a notification.' });
        return;
      }

      const audience =
        req.body?.target_audience === 'Class' ||
        req.body?.target_audience === 'Students' ||
        req.body?.target_audience === 'Teachers'
          ? req.body.target_audience
          : 'All';

      const noticeTitle = `Star of the Week: ${existing.student_name} (${existing.class_name} - ${existing.section})`;
      const noticeMessage = `Congratulations to ${existing.student_name} of ${existing.class_name} - Section ${existing.section} for being selected as Star of the Week (${existing.week_label})! ${existing.appreciation_message || existing.achievements}`;

      const insertRes = db
        .prepare(
          `INSERT INTO notifications (title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role)
           VALUES (?, ?, 'School Announcement', ?, ?, 0, ?, ?)`
        )
        .run(
          noticeTitle,
          noticeMessage,
          audience,
          audience === 'Class' ? existing.class_id : null,
          req.user!.name,
          req.user!.role
        );

      db.prepare(`UPDATE star_of_the_week SET notification_sent = 1, updated_at = datetime('now') WHERE id = ?`).run(
        id
      );

      if (req.user!.role === 'admin') {
        logAdminAudit(
          req.user!.code,
          req.user!.name,
          'NOTIFY_STAR_OF_WEEK',
          'star_of_the_week',
          String(id),
          `Manually sent Star of the Week notification for ${existing.student_name} (Audience: ${audience})`
        );
      }

      const updated = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(id);
      res.json({ record: updated, notificationId: Number(insertRes.lastInsertRowid) });
    }
  );

  // --------------------------------------------------------------------------
  // 8. DELETE ENTRY (Authorised Teachers & Administrators)
  // --------------------------------------------------------------------------
  app.delete(
    '/api/star-of-the-week/:id',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }
      const existing = db.prepare(`${STAR_SELECT_SQL} WHERE sw.id = ?`).get(id) as
        | { id: number; student_name: string; class_name: string; week_label: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Star of the Week entry not found.' });
        return;
      }

      db.prepare(`DELETE FROM star_of_the_week WHERE id = ?`).run(id);

      if (req.user!.role === 'admin') {
        logAdminAudit(
          req.user!.code,
          req.user!.name,
          'DELETE_STAR_OF_WEEK',
          'star_of_the_week',
          String(id),
          `Removed Star of the Week entry for ${existing.student_name} (${existing.class_name}) – ${existing.week_label}`
        );
      }

      bumpDataRevision();
      res.json({ success: true });
    }
  );

  // --------------------------------------------------------------------------
  // 9. INDIVIDUAL OR COMBINED (2–3 STUDENTS SAME STANDARD) CERTIFICATE/POSTER PDF
  // --------------------------------------------------------------------------
  app.get(
    '/api/reports/pdf/star-of-the-week/certificate',
    requireAuth(['admin', 'teacher']),
    async (req: AuthedRequest, res: Response) => {
      try {
        const rawIds = cleanString(req.query.ids, 120);
        const mode = cleanString(req.query.mode, 20) || 'auto';
        const parsedIds = Array.from(
          new Set(
            rawIds
              .split(',')
              .map((part) => Number(part.trim()))
              .filter((n) => Number.isInteger(n) && n > 0)
          )
        );

        if (parsedIds.length === 0) {
          res.status(400).json({ error: 'Please select at least 1 Star of the Week student record.' });
          return;
        }
        if (mode === 'combined' && (parsedIds.length < 2 || parsedIds.length > 3)) {
          res.status(400).json({
            error: 'Combined Star of the Week PDF requires selecting 2 or 3 students from the same standard.',
          });
          return;
        }
        if (parsedIds.length > 3) {
          res.status(400).json({
            error: 'You can include up to 3 students on a single Combined Star of the Week PDF.',
          });
          return;
        }

        const placeholders = parsedIds.map(() => '?').join(', ');
        const rows = db
          .prepare(`${STAR_SELECT_SQL} WHERE sw.id IN (${placeholders})`)
          .all(...parsedIds) as StarCertificateStudent[];

        if (rows.length !== parsedIds.length) {
          res.status(404).json({ error: 'One or more selected Star of the Week records were not found.' });
          return;
        }

        // Preserve the exact selection order chosen by the Administrator
        const rowById = new Map<number, StarCertificateStudent>(rows.map((r) => [r.id, r]));
        const ordered = parsedIds
          .map((id) => rowById.get(id))
          .filter((r): r is StarCertificateStudent => Boolean(r));

        // Ensure combined selection belongs strictly to the SAME standard/class
        if (ordered.length > 1) {
          const firstStdKey = normalizeStandardKey(ordered[0].class_name);
          const allSameStd = ordered.every((r) => normalizeStandardKey(r.class_name) === firstStdKey);
          if (!allSameStd) {
            res.status(400).json({
              error: 'All selected students for a Combined Star of the Week PDF must belong to the same standard/class.',
            });
            return;
          }
        }

        const uniqueSections = Array.from(new Set(ordered.map((r) => r.section).filter(Boolean)));
        const classLabel =
          uniqueSections.length === 1
            ? `${ordered[0].class_name} – Section ${uniqueSections[0]}`
            : `${ordered[0].class_name} (${uniqueSections.map((s) => `Sec ${s}`).join(' & ')})`;

        const uniqueWeeks = Array.from(new Set(ordered.map((r) => r.week_label).filter(Boolean)));
        const weekLabel = uniqueWeeks.length === 1 ? uniqueWeeks[0] : uniqueWeeks.join(' / ');

        const uniqueMonths = Array.from(
          new Set(ordered.map((r) => (r.selected_month || '').trim()).filter(Boolean))
        );
        const selectedMonth =
          uniqueMonths.length === 1
            ? uniqueMonths[0]
            : uniqueMonths.length > 1
            ? uniqueMonths.join(' / ')
            : formatMonthOnly(ordered[0].week_start);

        const uniqueWeeksOfMonth = Array.from(
          new Set(ordered.map((r) => (r.week_of_month || '').trim()).filter(Boolean))
        );
        const weekOfMonth =
          uniqueWeeksOfMonth.length === 1
            ? uniqueWeeksOfMonth[0]
            : uniqueWeeksOfMonth.join(' / ');

        const monthLabel = selectedMonth || formatMonthYearLabel(ordered[0].week_start);
        const academicYear = ordered[0].academic_year || '2026-2027';

        const nominatorTeacherId =
          ordered[0].nominated_by_role === 'teacher' && ordered[0].nominated_by_id
            ? Number(ordered[0].nominated_by_id)
            : null;

        // Strictly ONLY Class Teacher, Coordinator, and Headmaster signatures (NEVER Administrator)
        const classTeacherSig =
          resolveSignatureBufferBySlot('teacher', {
            teacherId: nominatorTeacherId,
            classId: ordered[0].class_id,
          }) ||
          resolveSignatureBufferBySlot('teacher', {
            classId: ordered[0].class_id,
          });
        const coordinatorSig = resolveSignatureBufferBySlot('coordinator');
        const headmasterSig = resolveSignatureBufferBySlot('headmaster');

        const pdfBuffer = await generateStarOfWeekPosterPdf({
          students: ordered,
          classLabel,
          weekLabel,
          selectedMonth,
          weekOfMonth,
          monthLabel,
          academicYear,
          generatedBy: req.user?.name,
          signatures: {
            classTeacher: classTeacherSig,
            coordinator: coordinatorSig,
            headmaster: headmasterSig,
          },
        });

        const safeClass = ordered[0].class_name.replace(/[^a-zA-Z0-9]+/g, '_');
        const filename =
          ordered.length === 1
            ? `SBR_Star_Of_The_Week_${ordered[0].student_name.replace(/[^a-zA-Z0-9]+/g, '_')}_${safeClass}.pdf`
            : `SBR_Combined_Star_Of_The_Week_${safeClass}_${ordered.length}_Students.pdf`;

        const inlinePreview = req.query.inline === '1' || req.query.inline === 'true';
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `${inlinePreview ? 'inline' : 'attachment'}; filename="${filename}"`
        );
        res.setHeader('Content-Length', String(pdfBuffer.length));
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.end(pdfBuffer);
      } catch (err) {
        console.error('Star of the Week Certificate/Poster PDF error:', err);
        res.status(500).json({ error: 'Failed to generate Star of the Week Certificate PDF.' });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 10. BORDERED A4 TABULAR HONOUR ROLL PDF REPORT FOR STAR OF THE WEEK
  // --------------------------------------------------------------------------
  app.get(
    '/api/reports/pdf/star-of-the-week',
    requireAuth(['admin', 'teacher']),
    async (req: AuthedRequest, res: Response) => {
      try {
        const weekStart = cleanString(req.query.week_start, 20);
        const classId = Number(req.query.class_id) || 0;
        const conditions: string[] = [`sw.status = 'Published'`];
        const params: unknown[] = [];

        if (weekStart && isIsoDate(weekStart)) {
          conditions.push(`sw.week_start = ?`);
          params.push(weekStart);
        }
        if (classId > 0) {
          conditions.push(`sw.class_id = ?`);
          params.push(classId);
        }

        const rows = db
          .prepare(
            `${STAR_SELECT_SQL}
             WHERE ${conditions.join(' AND ')}
             ORDER BY sw.week_start DESC, c.sort_order ASC, sw.id ASC`
          )
          .all(...params) as Array<{
          week_label: string;
          selected_month?: string;
          week_of_month?: string;
          student_name: string;
          student_code: string;
          class_name: string;
          section: string;
          achievements: string;
          appreciation_message: string;
          nominated_by_name: string;
        }>;

        const pdfBuffer = await generateTablePdf({
          title: 'Star of the Week – Honour Roll',
          subtitle: weekStart
            ? `Published Honours for Week Starting ${weekStart}`
            : 'Published Weekly Student Honours (Classes 1 to 10)',
          generatedBy: req.user?.name,
          landscape: true,
          summaryLine: `Total Published Honours: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Month & Week', key: 'week', width: 125 },
            { header: 'Student Name', key: 'student', width: 125 },
            { header: 'Class', key: 'cls', width: 85 },
            { header: 'Key Achievements', key: 'ach', width: 170 },
            { header: 'Appreciation Message', key: 'msg', width: 185 },
            { header: 'Nominated By', key: 'by', width: 95 },
          ],
          rows: rows.map((r, i) => ({
            sr: String(i + 1),
            week: formatStarPeriod(r.selected_month, r.week_of_month, r.week_label),
            student: `${r.student_name} (${r.student_code})`,
            cls: `${r.class_name} - ${r.section}`,
            ach: r.achievements || '—',
            msg: r.appreciation_message || '—',
            by: r.nominated_by_name || 'School Office',
          })),
          emptyMessage: 'No published Star of the Week records match the selected filter.',
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="SBR_Star_Of_The_Week_${weekStart || 'All'}.pdf"`
        );
        res.setHeader('Content-Length', String(pdfBuffer.length));
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.end(pdfBuffer);
      } catch (err) {
        console.error('Star of the Week PDF error:', err);
        res.status(500).json({ error: 'Failed to generate Star of the Week PDF report.' });
      }
    }
  );
}
