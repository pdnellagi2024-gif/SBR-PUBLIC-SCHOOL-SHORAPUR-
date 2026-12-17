import type { Express, NextFunction, Request, Response } from 'express';
import { db } from './database.ts';
import { cleanString, isIsoDate, sanitizeFilenameDisplay } from './security.ts';
import {
  generateHallTicketsPdf,
  type HallTicketPdfItem,
  type HallTicketTimetableEntry,
} from './hallTicketPdfGenerator.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

interface HallTicketRouteHelpers {
  requireAuth: (roles?: UserRole[]) => (req: AuthedRequest, res: Response, next: NextFunction) => void;
  teacherCanManageClass: (user: AuthUser, classId: number) => boolean;
}

const VALID_EXAM_TYPES = [
  'Unit Test',
  'First Terminal Examination',
  'Second Terminal Examination',
  'Mid-Term Examination',
  'Annual Examination',
  'Preparatory Examination',
  'Final Examination',
  'Other',
];

function canManageHallTickets(user: AuthUser): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'teacher') {
    const desig = (user.designation || '').toLowerCase();
    return (
      desig.includes('principal') ||
      desig.includes('headmaster') ||
      desig.includes('examination')
    );
  }
  return false;
}

function computeDayOfWeek(isoDate: string): string {
  if (!isIsoDate(isoDate)) return '';
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[dt.getUTCDay()] || '';
}

function getOfficialSchoolMeta(): {
  schoolName: string;
  schoolAddress: string;
  schoolPhone: string;
  schoolMotto: string;
} {
  const row = db
    .prepare(`SELECT full_name, address, phone, motto FROM school_info WHERE id = 1`)
    .get() as
    | { full_name?: string; address?: string; phone?: string; motto?: string }
    | undefined;
  return {
    schoolName: row?.full_name || 'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR',
    schoolAddress:
      row?.address ||
      'Sharnbasva Residential Public School, Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India',
    schoolPhone: row?.phone || '7795315210',
    schoolMotto: row?.motto || 'Quality Education, Strong Values, Bright Futures.',
  };
}

function generateHallTicketNumber(examId: number, studentId: number, academicYear: string): string {
  const yr = (academicYear || '2026').replace(/[^0-9]/g, '').slice(0, 4) || '2026';
  return `SBR-HT-${yr}-E${String(examId).padStart(2, '0')}-S${String(studentId).padStart(4, '0')}`;
}

interface RawHallTicketFullRow {
  id: number;
  ht_exam_id: number;
  student_id: number;
  hall_ticket_number: string;
  roll_number_snapshot: number;
  timetable_version_snapshot: number;
  status: 'Generated' | 'Revoked';
  issue_date: string;
  generated_by: string;
  generated_at: string;
  updated_at: string;
  exam_name: string;
  academic_year: string;
  exam_type: string;
  class_id: number;
  start_date: string;
  end_date: string;
  exam_issue_date: string;
  exam_center: string;
  instructions: string;
  timetable_version: number;
  student_name: string;
  admission_number: string;
  student_code: string;
  father_name: string;
  mother_name: string;
  current_roll_number: number;
  photo_url: string;
  student_status: string;
  class_name: string;
  section: string;
}

function fetchFullHallTicketsByIds(ids: number[]): Array<
  RawHallTicketFullRow & {
    timetable: HallTicketTimetableEntry[];
    needs_regeneration: boolean;
  }
> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT ht.id, ht.ht_exam_id, ht.student_id, ht.hall_ticket_number,
              ht.roll_number_snapshot, ht.timetable_version_snapshot, ht.status,
              ht.issue_date, ht.generated_by, ht.generated_at, ht.updated_at,
              e.exam_name, e.academic_year, e.exam_type, e.class_id,
              e.start_date, e.end_date, e.issue_date AS exam_issue_date,
              e.exam_center, e.instructions, e.timetable_version,
              s.full_name AS student_name, s.admission_number, s.student_code,
              s.father_name, s.mother_name, s.roll_number AS current_roll_number,
              s.photo_url, s.status AS student_status,
              c.name AS class_name, c.section
       FROM hall_tickets ht
       JOIN hall_ticket_exams e ON e.id = ht.ht_exam_id
       JOIN students s ON s.id = ht.student_id
       JOIN classes c ON c.id = e.class_id
       WHERE ht.id IN (${placeholders})
       ORDER BY c.sort_order ASC, c.name ASC, c.section ASC, s.roll_number ASC, s.full_name ASC`
    )
    .all(...ids) as RawHallTicketFullRow[];

  const ttStmt = db.prepare(
    `SELECT subject_name, subject_code, exam_date, exam_day, start_time, end_time, max_marks
     FROM hall_ticket_timetable
     WHERE ht_exam_id = ?
     ORDER BY exam_date ASC, start_time ASC, sort_order ASC, id ASC`
  );

  const ttCache = new Map<number, HallTicketTimetableEntry[]>();
  return rows.map((row) => {
    let tt = ttCache.get(row.ht_exam_id);
    if (!tt) {
      tt = ttStmt.all(row.ht_exam_id) as HallTicketTimetableEntry[];
      ttCache.set(row.ht_exam_id, tt);
    }
    return {
      ...row,
      timetable: tt,
      needs_regeneration:
        row.timetable_version_snapshot < row.timetable_version ||
        row.roll_number_snapshot !== row.current_roll_number,
    };
  });
}

function toPdfItem(
  row: RawHallTicketFullRow & { timetable: HallTicketTimetableEntry[] },
  schoolMeta: ReturnType<typeof getOfficialSchoolMeta>
): HallTicketPdfItem {
  const effectiveRoll = row.current_roll_number || row.roll_number_snapshot;
  return {
    hallTicketNumber: row.hall_ticket_number,
    examName: row.exam_name,
    examType: row.exam_type,
    academicYear: row.academic_year,
    startDate: row.start_date,
    endDate: row.end_date,
    issueDate: row.issue_date || row.exam_issue_date || new Date().toISOString().slice(0, 10),
    examCenter: row.exam_center,
    instructions: row.instructions,
    studentName: row.student_name,
    admissionNumber: row.admission_number || row.student_code,
    rollNumber: effectiveRoll > 0 ? String(effectiveRoll) : '',
    fatherName: row.father_name || '',
    motherName: row.mother_name || '',
    classId: row.class_id,
    className: row.class_name,
    section: row.section,
    photoUrl: row.photo_url || '',
    schoolName: schoolMeta.schoolName,
    schoolAddress: schoolMeta.schoolAddress,
    schoolPhone: schoolMeta.schoolPhone,
    schoolMotto: schoolMeta.schoolMotto,
    timetable: row.timetable,
  };
}

export function registerHallTicketRoutes(app: Express, helpers: HallTicketRouteHelpers): void {
  const { requireAuth, teacherCanManageClass } = helpers;

  function requireHallTicketManager(req: AuthedRequest, res: Response, next: NextFunction): void {
    requireAuth(['admin', 'teacher'])(req, res, () => {
      if (!req.user || !canManageHallTickets(req.user)) {
        res.status(403).json({
          error:
            'Only the Administrator, Principal, Headmaster, or Examination In-charge can modify examinations and generate hall tickets.',
        });
        return;
      }
      next();
    });
  }

  // ============================================================================
  // A. HALL TICKET DASHBOARD
  // ============================================================================
  app.get('/api/hall-tickets/dashboard', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const isManager = canManageHallTickets(user);
    const allowedClassIds = user.assignedClassIds || [];

    const totalClasses = isManager
      ? (db.prepare(`SELECT COUNT(*) AS c FROM classes`).get() as { c: number }).c
      : allowedClassIds.length;

    let totalStudents = 0;
    if (isManager) {
      totalStudents = (
        db
          .prepare(`SELECT COUNT(*) AS c FROM students WHERE COALESCE(status, 'Active') = 'Active'`)
          .get() as { c: number }
      ).c;
    } else if (allowedClassIds.length > 0) {
      const ph = allowedClassIds.map(() => '?').join(',');
      totalStudents = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM students WHERE COALESCE(status, 'Active') = 'Active' AND class_id IN (${ph})`
          )
          .get(...allowedClassIds) as { c: number }
      ).c;
    }

    const examRows = db
      .prepare(
        `SELECT e.id, e.exam_name, e.academic_year, e.exam_type, e.class_id,
                e.start_date, e.end_date, e.issue_date, e.exam_center, e.timetable_version,
                c.name AS class_name, c.section,
                (SELECT COUNT(*) FROM hall_ticket_timetable tt WHERE tt.ht_exam_id = e.id) AS subject_count,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = e.class_id AND COALESCE(s.status, 'Active') = 'Active') AS eligible_students,
                (SELECT COUNT(*) FROM hall_tickets ht WHERE ht.ht_exam_id = e.id AND ht.status = 'Generated') AS generated_count
         FROM hall_ticket_exams e
         JOIN classes c ON c.id = e.class_id
         ORDER BY e.start_date DESC, c.sort_order ASC, c.name ASC, c.section ASC`
      )
      .all() as Array<{
      id: number;
      exam_name: string;
      academic_year: string;
      exam_type: string;
      class_id: number;
      start_date: string;
      end_date: string;
      issue_date: string;
      exam_center: string;
      timetable_version: number;
      class_name: string;
      section: string;
      subject_count: number;
      eligible_students: number;
      generated_count: number;
    }>;

    const scopedExams = isManager
      ? examRows
      : examRows.filter((e) => teacherCanManageClass(user, e.class_id));

    const totalGenerated = scopedExams.reduce((acc, e) => acc + e.generated_count, 0);
    const totalPending = scopedExams.reduce(
      (acc, e) => acc + Math.max(0, e.eligible_students - e.generated_count),
      0
    );

    const latestExam = scopedExams[0] || null;

    res.json({
      canManage: isManager,
      summary: {
        totalStudents,
        totalClasses,
        totalExams: scopedExams.length,
        totalGenerated,
        totalPending,
        latestExamName: latestExam ? latestExam.exam_name : '',
        latestExamDates: latestExam ? `${latestExam.start_date} to ${latestExam.end_date}` : '',
      },
      classStatus: scopedExams.map((e) => ({
        ...e,
        pending_count: Math.max(0, e.eligible_students - e.generated_count),
      })),
    });
  });

  // ============================================================================
  // B. EXAMINATION SETUP CRUD
  // ============================================================================
  app.get('/api/hall-tickets/exams', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const isManager = canManageHallTickets(user);
    const classId = req.query.class_id ? Number(req.query.class_id) : null;

    const whereParts: string[] = [];
    const params: unknown[] = [];
    if (classId && !Number.isNaN(classId)) {
      whereParts.push('e.class_id = ?');
      params.push(classId);
    }

    const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT e.*, c.name AS class_name, c.section,
                (SELECT COUNT(*) FROM hall_ticket_timetable tt WHERE tt.ht_exam_id = e.id) AS subject_count,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = e.class_id AND COALESCE(s.status, 'Active') = 'Active') AS eligible_students,
                (SELECT COUNT(*) FROM hall_tickets ht WHERE ht.ht_exam_id = e.id AND ht.status = 'Generated') AS generated_count
         FROM hall_ticket_exams e
         JOIN classes c ON c.id = e.class_id
         ${whereSql}
         ORDER BY e.start_date DESC, c.sort_order ASC, c.name ASC, c.section ASC`
      )
      .all(...params) as Array<Record<string, unknown> & { class_id: number }>;

    const scoped = isManager ? rows : rows.filter((r) => teacherCanManageClass(user, r.class_id));
    res.json({ exams: scoped, canManage: isManager });
  });

  app.post('/api/hall-tickets/exams', requireHallTicketManager, (req: AuthedRequest, res) => {
    const b = req.body || {};
    const examName = cleanString(b.exam_name, 160);
    const academicYear = cleanString(b.academic_year, 30) || '2026-2027';
    const examType = cleanString(b.exam_type, 80) || 'Mid-Term Examination';
    const classId = Number(b.class_id);
    const startDate = cleanString(b.start_date, 20);
    const endDate = cleanString(b.end_date, 20);
    const issueDate = cleanString(b.issue_date, 20) || new Date().toISOString().slice(0, 10);
    const examCenter = cleanString(b.exam_center, 160);
    const instructions = cleanString(b.instructions, 2000);

    if (!examName) {
      res.status(400).json({ error: 'Examination Name is required.' });
      return;
    }
    if (!VALID_EXAM_TYPES.includes(examType)) {
      res.status(400).json({ error: 'Please select a valid Examination Type.' });
      return;
    }
    if (!classId || Number.isNaN(classId)) {
      res.status(400).json({ error: 'Please select a valid Class and Section.' });
      return;
    }
    const cls = db.prepare(`SELECT id FROM classes WHERE id = ?`).get(classId);
    if (!cls) {
      res.status(404).json({ error: 'Selected class does not exist.' });
      return;
    }
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
      res.status(400).json({ error: 'Valid Examination Start Date and End Date are required.' });
      return;
    }
    if (endDate < startDate) {
      res.status(400).json({ error: 'Examination End Date cannot be earlier than Start Date.' });
      return;
    }
    if (issueDate && !isIsoDate(issueDate)) {
      res.status(400).json({ error: 'Hall Ticket Issue Date must be a valid date.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO hall_ticket_exams (
           exam_name, academic_year, exam_type, class_id, start_date, end_date,
           issue_date, exam_center, instructions, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        examName,
        academicYear,
        examType,
        classId,
        startDate,
        endDate,
        issueDate,
        examCenter,
        instructions,
        req.user!.name
      );

    const created = db
      .prepare(
        `SELECT e.*, c.name AS class_name, c.section
         FROM hall_ticket_exams e
         JOIN classes c ON c.id = e.class_id
         WHERE e.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    res.status(201).json({ exam: created });
  });

  app.put('/api/hall-tickets/exams/:id', requireHallTicketManager, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid examination ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM hall_ticket_exams WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }

    const b = req.body || {};
    const examName = cleanString(b.exam_name, 160) || String(existing.exam_name);
    const academicYear = cleanString(b.academic_year, 30) || String(existing.academic_year);
    const examType = cleanString(b.exam_type, 80) || String(existing.exam_type);
    const classId = b.class_id ? Number(b.class_id) : Number(existing.class_id);
    const startDate = cleanString(b.start_date, 20) || String(existing.start_date);
    const endDate = cleanString(b.end_date, 20) || String(existing.end_date);
    const issueDate =
      b.issue_date !== undefined ? cleanString(b.issue_date, 20) : String(existing.issue_date || '');
    const examCenter =
      b.exam_center !== undefined
        ? cleanString(b.exam_center, 160)
        : String(existing.exam_center || '');
    const instructions =
      b.instructions !== undefined
        ? cleanString(b.instructions, 2000)
        : String(existing.instructions || '');

    if (!VALID_EXAM_TYPES.includes(examType)) {
      res.status(400).json({ error: 'Please select a valid Examination Type.' });
      return;
    }
    if (!isIsoDate(startDate) || !isIsoDate(endDate) || endDate < startDate) {
      res.status(400).json({ error: 'Please provide valid Start and End dates.' });
      return;
    }

    db.prepare(
      `UPDATE hall_ticket_exams SET
         exam_name = ?, academic_year = ?, exam_type = ?, class_id = ?,
         start_date = ?, end_date = ?, issue_date = ?, exam_center = ?,
         instructions = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      examName,
      academicYear,
      examType,
      classId,
      startDate,
      endDate,
      issueDate,
      examCenter,
      instructions,
      id
    );

    const updated = db
      .prepare(
        `SELECT e.*, c.name AS class_name, c.section
         FROM hall_ticket_exams e
         JOIN classes c ON c.id = e.class_id
         WHERE e.id = ?`
      )
      .get(id);

    res.json({ exam: updated });
  });

  app.delete('/api/hall-tickets/exams/:id', requireHallTicketManager, (req, res) => {
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid examination ID.' });
      return;
    }
    const existing = db.prepare(`SELECT id FROM hall_ticket_exams WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    db.prepare(`DELETE FROM hall_ticket_exams WHERE id = ?`).run(id);
    res.json({ deleted: true });
  });

  // ============================================================================
  // E. SUBJECT-WISE EXAMINATION TIMETABLE
  // ============================================================================
  app.get(
    '/api/hall-tickets/exams/:id/timetable',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const exam = db.prepare(`SELECT id, class_id, timetable_version FROM hall_ticket_exams WHERE id = ?`).get(id) as
        | { id: number; class_id: number; timetable_version: number }
        | undefined;
      if (!exam) {
        res.status(404).json({ error: 'Examination not found.' });
        return;
      }
      if (!canManageHallTickets(req.user!) && !teacherCanManageClass(req.user!, exam.class_id)) {
        res.status(403).json({ error: 'Access restricted to your assigned classes.' });
        return;
      }
      const entries = db
        .prepare(
          `SELECT * FROM hall_ticket_timetable
           WHERE ht_exam_id = ?
           ORDER BY exam_date ASC, start_time ASC, sort_order ASC, id ASC`
        )
        .all(id);
      const affectedCount = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM hall_tickets
             WHERE ht_exam_id = ? AND status = 'Generated' AND timetable_version_snapshot < ?`
          )
          .get(id, exam.timetable_version) as { c: number }
      ).c;

      res.json({ entries, timetableVersion: exam.timetable_version, outdatedHallTickets: affectedCount });
    }
  );

  app.put('/api/hall-tickets/exams/:id/timetable', requireHallTicketManager, (req, res) => {
    const id = Number(req.params.id);
    const exam = db.prepare(`SELECT id, timetable_version FROM hall_ticket_exams WHERE id = ?`).get(id) as
      | { id: number; timetable_version: number }
      | undefined;
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }

    const rawEntries = Array.isArray(req.body?.entries) ? req.body.entries : null;
    if (!rawEntries) {
      res.status(400).json({ error: 'Timetable entries array is required.' });
      return;
    }

    const cleaned: Array<{
      subject_name: string;
      subject_code: string;
      exam_date: string;
      exam_day: string;
      start_time: string;
      end_time: string;
      max_marks: number;
      sort_order: number;
    }> = [];

    for (let i = 0; i < rawEntries.length; i++) {
      const item = rawEntries[i] || {};
      const subjectName = cleanString(item.subject_name, 120);
      const subjectCode = cleanString(item.subject_code, 40);
      const examDate = cleanString(item.exam_date, 20);
      const examDay = cleanString(item.exam_day, 20) || computeDayOfWeek(examDate);
      const startTime = cleanString(item.start_time, 20);
      const endTime = cleanString(item.end_time, 20);
      const maxMarks = Number(item.max_marks);

      if (!subjectName) {
        res.status(400).json({ error: `Row ${i + 1}: Subject Name is required.` });
        return;
      }
      if (!isIsoDate(examDate)) {
        res.status(400).json({ error: `Row ${i + 1} (${subjectName}): Valid Examination Date is required.` });
        return;
      }
      if (!startTime || !endTime) {
        res.status(400).json({ error: `Row ${i + 1} (${subjectName}): Start Time and End Time are required.` });
        return;
      }
      if (!Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 1000) {
        res.status(400).json({ error: `Row ${i + 1} (${subjectName}): Maximum Marks must be between 1 and 1000.` });
        return;
      }

      cleaned.push({
        subject_name: subjectName,
        subject_code: subjectCode,
        exam_date: examDate,
        exam_day: examDay,
        start_time: startTime,
        end_time: endTime,
        max_marks: Math.round(maxMarks),
        sort_order: i + 1,
      });
    }

    const nextVersion = exam.timetable_version + 1;
    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM hall_ticket_timetable WHERE ht_exam_id = ?`).run(id);
      const ins = db.prepare(
        `INSERT INTO hall_ticket_timetable (
           ht_exam_id, subject_name, subject_code, exam_date, exam_day, start_time, end_time, max_marks, sort_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const row of cleaned) {
        ins.run(
          id,
          row.subject_name,
          row.subject_code,
          row.exam_date,
          row.exam_day,
          row.start_time,
          row.end_time,
          row.max_marks,
          row.sort_order
        );
      }
      db.prepare(
        `UPDATE hall_ticket_exams SET timetable_version = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nextVersion, id);
    });
    tx();

    const entries = db
      .prepare(
        `SELECT * FROM hall_ticket_timetable WHERE ht_exam_id = ? ORDER BY exam_date ASC, start_time ASC, sort_order ASC`
      )
      .all(id);
    const affectedCount = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM hall_tickets WHERE ht_exam_id = ? AND status = 'Generated'`)
        .get(id) as { c: number }
    ).c;

    res.json({ entries, timetableVersion: nextVersion, affectedHallTickets: affectedCount });
  });

  // ============================================================================
  // C & H. FETCH STUDENTS FROM EXISTING DB WITH VALIDATION STATUS
  // ============================================================================
  app.get(
    '/api/hall-tickets/exams/:id/students',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res) => {
      const examId = Number(req.params.id);
      const exam = db
        .prepare(
          `SELECT e.*, c.name AS class_name, c.section
           FROM hall_ticket_exams e
           JOIN classes c ON c.id = e.class_id
           WHERE e.id = ?`
        )
        .get(examId) as
        | {
            id: number;
            class_id: number;
            class_name: string;
            section: string;
            timetable_version: number;
          }
        | undefined;

      if (!exam) {
        res.status(404).json({ error: 'Examination not found.' });
        return;
      }
      if (!canManageHallTickets(req.user!) && !teacherCanManageClass(req.user!, exam.class_id)) {
        res.status(403).json({ error: 'Access restricted to your assigned classes.' });
        return;
      }

      const subjectCount = (
        db.prepare(`SELECT COUNT(*) AS c FROM hall_ticket_timetable WHERE ht_exam_id = ?`).get(examId) as {
          c: number;
        }
      ).c;

      const students = db
        .prepare(
          `SELECT s.id, s.student_code, s.admission_number, s.full_name,
                  s.father_name, s.mother_name, s.roll_number, s.class_id,
                  s.photo_url, COALESCE(s.status, 'Active') AS status,
                  c.name AS class_name, c.section,
                  ht.id AS hall_ticket_id, ht.hall_ticket_number,
                  ht.roll_number_snapshot, ht.timetable_version_snapshot,
                  ht.status AS hall_ticket_status, ht.generated_at
           FROM students s
           JOIN classes c ON c.id = s.class_id
           LEFT JOIN hall_tickets ht ON ht.student_id = s.id AND ht.ht_exam_id = ?
           WHERE s.class_id = ?
           ORDER BY s.roll_number ASC, s.full_name ASC`
        )
        .all(examId, exam.class_id) as Array<{
        id: number;
        student_code: string;
        admission_number: string;
        full_name: string;
        father_name: string;
        mother_name: string;
        roll_number: number;
        class_id: number;
        photo_url: string;
        status: string;
        class_name: string;
        section: string;
        hall_ticket_id: number | null;
        hall_ticket_number: string | null;
        roll_number_snapshot: number | null;
        timetable_version_snapshot: number | null;
        hall_ticket_status: string | null;
        generated_at: string | null;
      }>;

      const enriched = students.map((st) => {
        const errors: string[] = [];
        const warnings: string[] = [];

        if (st.status !== 'Active') {
          errors.push(`Student status is "${st.status}" (must be Active)`);
        }
        if (!st.full_name?.trim()) {
          errors.push('Student name is missing');
        }
        if (!st.admission_number?.trim() && !st.student_code?.trim()) {
          errors.push('Admission number is missing');
        }
        if (subjectCount === 0) {
          errors.push('Examination timetable has not been entered yet');
        }
        if (!st.roll_number || st.roll_number <= 0) {
          errors.push('Roll number is missing — assign roll number before generating');
        }
        if (!st.father_name?.trim()) {
          warnings.push("Father's name is blank in student record");
        }
        if (!st.photo_url?.trim()) {
          warnings.push('Student photograph not uploaded (blank photo box will appear)');
        }

        const needsRegeneration =
          Boolean(st.hall_ticket_id) &&
          ((st.timetable_version_snapshot ?? 0) < exam.timetable_version ||
            (st.roll_number_snapshot ?? 0) !== st.roll_number);

        return {
          ...st,
          admission_number: st.admission_number || st.student_code,
          validation_errors: errors,
          validation_warnings: warnings,
          is_eligible: errors.length === 0,
          needs_regeneration: needsRegeneration,
        };
      });

      res.json({
        exam,
        subjectCount,
        students: enriched,
      });
    }
  );

  // Assign / update missing Roll Number directly on existing student record
  app.put(
    '/api/hall-tickets/students/:studentId/roll-number',
    requireHallTicketManager,
    (req, res) => {
      const studentId = Number(req.params.studentId);
      const rollNumber = Number(req.body?.roll_number);
      if (!studentId || Number.isNaN(studentId)) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }
      if (!Number.isInteger(rollNumber) || rollNumber < 1 || rollNumber > 9999) {
        res.status(400).json({ error: 'Roll Number must be a positive whole number.' });
        return;
      }
      const student = db.prepare(`SELECT id, class_id, full_name FROM students WHERE id = ?`).get(studentId) as
        | { id: number; class_id: number; full_name: string }
        | undefined;
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      db.prepare(`UPDATE students SET roll_number = ? WHERE id = ?`).run(rollNumber, studentId);
      res.json({ updated: true, student_id: studentId, roll_number: rollNumber });
    }
  );

  // ============================================================================
  // F & H. GENERATE / REGENERATE HALL TICKETS (WITH STRICT VALIDATION)
  // ============================================================================
  app.post('/api/hall-tickets/generate', requireHallTicketManager, (req: AuthedRequest, res) => {
    const b = req.body || {};
    const examId = Number(b.ht_exam_id);
    const mode = cleanString(b.mode, 30) || 'all'; // 'individual' | 'selected' | 'class' | 'section' | 'all'
    const studentIdsInput: number[] = Array.isArray(b.student_ids)
      ? b.student_ids.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const regenerate = Boolean(b.regenerate);

    if (!examId || Number.isNaN(examId)) {
      res.status(400).json({ error: 'Please select an Examination first.' });
      return;
    }

    const exam = db
      .prepare(
        `SELECT e.*, c.name AS class_name, c.section
         FROM hall_ticket_exams e
         JOIN classes c ON c.id = e.class_id
         WHERE e.id = ?`
      )
      .get(examId) as
      | {
          id: number;
          exam_name: string;
          academic_year: string;
          class_id: number;
          class_name: string;
          section: string;
          issue_date: string;
          timetable_version: number;
        }
      | undefined;

    if (!exam) {
      res.status(404).json({ error: 'Selected examination was not found.' });
      return;
    }

    const subjectCount = (
      db.prepare(`SELECT COUNT(*) AS c FROM hall_ticket_timetable WHERE ht_exam_id = ?`).get(examId) as {
        c: number;
      }
    ).c;

    if (subjectCount === 0) {
      res.status(400).json({
        error:
          'Cannot generate hall tickets because the subject-wise examination timetable has not been entered for this examination yet.',
      });
      return;
    }

    let targetStudents: Array<{
      id: number;
      student_code: string;
      admission_number: string;
      full_name: string;
      roll_number: number;
      class_id: number;
      status: string;
    }> = [];

    if ((mode === 'individual' || mode === 'selected') && studentIdsInput.length > 0) {
      const ph = studentIdsInput.map(() => '?').join(',');
      targetStudents = db
        .prepare(
          `SELECT id, student_code, admission_number, full_name, roll_number, class_id,
                  COALESCE(status, 'Active') AS status
           FROM students
           WHERE id IN (${ph})`
        )
        .all(...studentIdsInput) as typeof targetStudents;
    } else {
      targetStudents = db
        .prepare(
          `SELECT id, student_code, admission_number, full_name, roll_number, class_id,
                  COALESCE(status, 'Active') AS status
           FROM students
           WHERE class_id = ?
           ORDER BY roll_number ASC, full_name ASC`
        )
        .all(exam.class_id) as typeof targetStudents;
    }

    if (targetStudents.length === 0) {
      res.status(400).json({ error: 'No students found for the selected class/criteria.' });
      return;
    }

    const issues: Array<{ student_id: number; student_name: string; reason: string }> = [];
    const eligible: typeof targetStudents = [];

    for (const st of targetStudents) {
      const reasons: string[] = [];
      if (st.class_id !== exam.class_id) {
        reasons.push('Examination is not assigned to this student’s class/section');
      }
      if (st.status !== 'Active') {
        reasons.push(`Student is not active (status: ${st.status})`);
      }
      if (!st.full_name?.trim()) {
        reasons.push('Student name is missing');
      }
      if (!st.admission_number?.trim() && !st.student_code?.trim()) {
        reasons.push('Admission number is missing');
      }
      if (!st.roll_number || st.roll_number <= 0) {
        reasons.push('Roll number is missing');
      }

      if (reasons.length > 0) {
        issues.push({
          student_id: st.id,
          student_name: st.full_name || `Student #${st.id}`,
          reason: reasons.join('; '),
        });
      } else {
        eligible.push(st);
      }
    }

    if (eligible.length === 0) {
      res.status(400).json({
        error: 'Hall tickets could not be generated due to validation issues.',
        issues,
      });
      return;
    }

    const issueDate = exam.issue_date || new Date().toISOString().slice(0, 10);
    const findExisting = db.prepare(
      `SELECT id, hall_ticket_number FROM hall_tickets WHERE ht_exam_id = ? AND student_id = ?`
    );
    const insertTicket = db.prepare(
      `INSERT INTO hall_tickets (
         ht_exam_id, student_id, hall_ticket_number, roll_number_snapshot,
         timetable_version_snapshot, status, issue_date, generated_by
       ) VALUES (?, ?, ?, ?, ?, 'Generated', ?, ?)`
    );
    const updateTicket = db.prepare(
      `UPDATE hall_tickets SET
         roll_number_snapshot = ?,
         timetable_version_snapshot = ?,
         status = 'Generated',
         issue_date = ?,
         generated_by = ?,
         updated_at = datetime('now')
       WHERE id = ?`
    );

    let generatedCount = 0;
    let regeneratedCount = 0;
    let skippedExistingCount = 0;
    const ticketIds: number[] = [];

    const tx = db.transaction(() => {
      for (const st of eligible) {
        const existing = findExisting.get(exam.id, st.id) as
          | { id: number; hall_ticket_number: string }
          | undefined;
        if (existing) {
          if (regenerate) {
            updateTicket.run(
              st.roll_number,
              exam.timetable_version,
              issueDate,
              req.user!.name,
              existing.id
            );
            regeneratedCount++;
          } else {
            skippedExistingCount++;
          }
          ticketIds.push(existing.id);
        } else {
          const htNo = generateHallTicketNumber(exam.id, st.id, exam.academic_year);
          const ins = insertTicket.run(
            exam.id,
            st.id,
            htNo,
            st.roll_number,
            exam.timetable_version,
            issueDate,
            req.user!.name
          );
          generatedCount++;
          ticketIds.push(Number(ins.lastInsertRowid));
        }
      }
    });
    tx();

    res.status(201).json({
      generatedCount,
      regeneratedCount,
      skippedExistingCount,
      issueCount: issues.length,
      issues,
      ticketIds,
    });
  });

  // ============================================================================
  // G. HALL TICKET MANAGEMENT (SEARCH, FILTER, VIEW, DELETE)
  // ============================================================================
  app.get('/api/hall-tickets/records', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    const examId = req.query.ht_exam_id ? Number(req.query.ht_exam_id) : null;
    const classId = req.query.class_id ? Number(req.query.class_id) : null;
    const className = cleanString(req.query.class_name, 60);
    const section = cleanString(req.query.section, 20);
    const search = cleanString(req.query.search, 100).toLowerCase();

    const whereParts: string[] = [`ht.status = 'Generated'`];
    const params: unknown[] = [];

    if (user.role === 'student') {
      whereParts.push('ht.student_id = ?');
      params.push(user.id);
    } else if (!canManageHallTickets(user)) {
      const assigned = user.assignedClassIds || [];
      if (assigned.length === 0) {
        res.json({ records: [] });
        return;
      }
      whereParts.push(`e.class_id IN (${assigned.map(() => '?').join(',')})`);
      params.push(...assigned);
    }

    if (examId && !Number.isNaN(examId)) {
      whereParts.push('ht.ht_exam_id = ?');
      params.push(examId);
    }
    if (classId && !Number.isNaN(classId)) {
      whereParts.push('e.class_id = ?');
      params.push(classId);
    }
    if (className && className !== 'All') {
      whereParts.push('c.name = ?');
      params.push(className);
    }
    if (section && section !== 'All') {
      whereParts.push('c.section = ?');
      params.push(section);
    }
    if (search) {
      whereParts.push(
        '(LOWER(s.full_name) LIKE ? OR LOWER(s.admission_number) LIKE ? OR LOWER(s.student_code) LIKE ? OR LOWER(ht.hall_ticket_number) LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    const idRows = db
      .prepare(
        `SELECT ht.id
         FROM hall_tickets ht
         JOIN hall_ticket_exams e ON e.id = ht.ht_exam_id
         JOIN students s ON s.id = ht.student_id
         JOIN classes c ON c.id = e.class_id
         WHERE ${whereParts.join(' AND ')}
         ORDER BY e.start_date DESC, c.sort_order ASC, c.name ASC, c.section ASC, s.roll_number ASC, s.full_name ASC`
      )
      .all(...params) as Array<{ id: number }>;

    const records = fetchFullHallTicketsByIds(idRows.map((r) => r.id));
    res.json({ records });
  });

  app.get('/api/hall-tickets/records/:id', requireAuth(), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid hall ticket ID.' });
      return;
    }
    const items = fetchFullHallTicketsByIds([id]);
    const record = items[0];
    if (!record) {
      res.status(404).json({ error: 'Hall ticket not found.' });
      return;
    }

    const user = req.user!;
    if (user.role === 'student' && record.student_id !== user.id) {
      res.status(403).json({ error: 'You may only view your own hall ticket.' });
      return;
    }
    if (user.role === 'teacher' && !canManageHallTickets(user) && !teacherCanManageClass(user, record.class_id)) {
      res.status(403).json({ error: 'Access restricted to your assigned classes.' });
      return;
    }

    res.json({ record, schoolMeta: getOfficialSchoolMeta() });
  });

  app.delete('/api/hall-tickets/records/:id', requireHallTicketManager, (req, res) => {
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid hall ticket ID.' });
      return;
    }
    db.prepare(`DELETE FROM hall_tickets WHERE id = ?`).run(id);
    res.json({ deleted: true });
  });

  // ============================================================================
  // F. INDIVIDUAL & BATCH HALL TICKET PDF DOWNLOADS
  // ============================================================================
  app.get('/api/reports/pdf/hall-ticket/:id', requireAuth(), async (req: AuthedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!id || Number.isNaN(id)) {
        res.status(400).json({ error: 'Invalid hall ticket ID.' });
        return;
      }
      const items = fetchFullHallTicketsByIds([id]);
      const record = items[0];
      if (!record) {
        res.status(404).json({ error: 'Hall ticket not found.' });
        return;
      }

      const user = req.user!;
      if (user.role === 'student' && record.student_id !== user.id) {
        res.status(403).json({ error: 'You may only download your own hall ticket.' });
        return;
      }
      if (user.role === 'teacher' && !canManageHallTickets(user) && !teacherCanManageClass(user, record.class_id)) {
        res.status(403).json({ error: 'Access restricted to your assigned classes.' });
        return;
      }

      const schoolMeta = getOfficialSchoolMeta();
      const pdfBuf = await generateHallTicketsPdf([toPdfItem(record, schoolMeta)]);
      const filename = sanitizeFilenameDisplay(
        `SBR_Hall_Ticket_${record.admission_number || record.student_code}_${record.exam_name}.pdf`
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuf.length));
      res.send(pdfBuf);
    } catch (err) {
      console.error('Hall ticket PDF error:', err);
      res.status(500).json({ error: 'Unable to generate Hall Ticket PDF.' });
    }
  });

  app.get(
    '/api/reports/pdf/hall-tickets/batch',
    requireAuth(['admin', 'teacher']),
    async (req: AuthedRequest, res) => {
      try {
        const user = req.user!;
        const idsParam = cleanString(req.query.ids, 2000);
        const examId = req.query.ht_exam_id ? Number(req.query.ht_exam_id) : null;
        const classId = req.query.class_id ? Number(req.query.class_id) : null;

        let targetIds: number[] = [];
        if (idsParam) {
          targetIds = idsParam
            .split(',')
            .map((x) => Number(x.trim()))
            .filter((n) => Number.isInteger(n) && n > 0);
        } else {
          const whereParts: string[] = [`ht.status = 'Generated'`];
          const params: unknown[] = [];
          if (examId && !Number.isNaN(examId)) {
            whereParts.push('ht.ht_exam_id = ?');
            params.push(examId);
          }
          if (classId && !Number.isNaN(classId)) {
            whereParts.push('e.class_id = ?');
            params.push(classId);
          }
          const rows = db
            .prepare(
              `SELECT ht.id FROM hall_tickets ht
               JOIN hall_ticket_exams e ON e.id = ht.ht_exam_id
               JOIN students s ON s.id = ht.student_id
               JOIN classes c ON c.id = e.class_id
               WHERE ${whereParts.join(' AND ')}
               ORDER BY c.sort_order ASC, c.name ASC, c.section ASC, s.roll_number ASC, s.full_name ASC`
            )
            .all(...params) as Array<{ id: number }>;
          targetIds = rows.map((r) => r.id);
        }

        const records = fetchFullHallTicketsByIds(targetIds).filter((rec) => {
          if (canManageHallTickets(user)) return true;
          return teacherCanManageClass(user, rec.class_id);
        });

        if (records.length === 0) {
          res.status(404).json({ error: 'No generated hall tickets found for the selected criteria.' });
          return;
        }

        const schoolMeta = getOfficialSchoolMeta();
        const pdfItems = records.map((r) => toPdfItem(r, schoolMeta));
        const pdfBuf = await generateHallTicketsPdf(pdfItems);
        const filename = sanitizeFilenameDisplay(
          `SBR_Hall_Tickets_${records[0].class_name}_${records[0].section}_${records.length}_Students.pdf`
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(pdfBuf.length));
        res.send(pdfBuf);
      } catch (err) {
        console.error('Batch hall ticket PDF error:', err);
        res.status(500).json({ error: 'Unable to generate batch Hall Tickets PDF.' });
      }
    }
  );
}
