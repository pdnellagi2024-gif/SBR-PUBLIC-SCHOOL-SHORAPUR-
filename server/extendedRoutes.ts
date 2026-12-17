import type { Express, NextFunction, Request, Response } from 'express';
import type multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import { db, logAdminAudit, UPLOAD_PHOTOS_DIR } from './database.ts';
import {
  cleanString,
  detectImageMime,
  isIsoDate,
  resolveConfinedPath,
  sanitizeFilenameDisplay,
} from './security.ts';
import { generateMarksCardPdf, generateProfilePdf, generateTablePdf } from './reportPdfGenerator.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

interface RouteHelpers {
  requireAuth: (roles?: UserRole[]) => (req: AuthedRequest, res: Response, next: NextFunction) => void;
  attachOptionalAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  teacherCanManageClass: (user: AuthUser, classId: number) => boolean;
  uploadMemory: multer.Multer;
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

export function registerExtendedRoutes(app: Express, helpers: RouteHelpers): void {
  const { requireAuth, attachOptionalAuth, teacherCanManageClass, uploadMemory } = helpers;

  // Health endpoints (/health and /api/health) are registered in server.ts via checkDatabaseHealth()

  // ============================================================================
  // PHOTOGRAPH UPLOAD & SERVING (Students, Teachers, Non-Teaching Staff)
  // ============================================================================
  app.post(
    '/api/uploads/photo',
    requireAuth(['admin']),
    uploadMemory.single('photo'),
    (req: AuthedRequest, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please select a photograph (JPEG, PNG, or WebP).' });
        return;
      }
      if (req.file.buffer.length > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'Photograph must be smaller than 5 MB.' });
        return;
      }
      const detected = detectImageMime(req.file.buffer);
      if (!detected) {
        res.status(400).json({ error: 'Only valid JPEG, PNG, or WebP images are accepted.' });
        return;
      }
      const filename = `photo_${crypto.randomUUID()}${detected.ext}`;
      const targetPath = resolveConfinedPath(UPLOAD_PHOTOS_DIR, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }
      fs.writeFileSync(targetPath, req.file.buffer);
      res.status(201).json({ photo_url: `/api/files/photos/${filename}` });
    }
  );

  app.get('/api/files/photos/:filename', (req, res) => {
    const filename = req.params.filename;
    const targetPath = resolveConfinedPath(UPLOAD_PHOTOS_DIR, filename);
    if (!targetPath) {
      res.status(404).json({ error: 'Photograph not found.' });
      return;
    }
    if (fs.existsSync(targetPath)) {
      res.sendFile(targetPath);
      return;
    }
    // Durable recovery: if container disk restarted, restore Star of the Week photo from SQLite/Firestore photo_data_url
    try {
      const row = db
        .prepare(
          `SELECT photo_data_url FROM star_of_the_week WHERE photo_url = ? AND photo_data_url != '' LIMIT 1`
        )
        .get(`/api/files/photos/${filename}`) as { photo_data_url?: string } | undefined;
      if (row?.photo_data_url) {
        const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
          row.photo_data_url
        );
        if (m) {
          const buf = Buffer.from(m[2], 'base64');
          fs.writeFileSync(targetPath, buf);
          res.setHeader('Content-Type', m[1] === 'image/jpg' ? 'image/jpeg' : m[1]);
          res.send(buf);
          return;
        }
      }
    } catch {
      // fall through to 404
    }
    res.status(404).json({ error: 'Photograph not found.' });
  });

  // ============================================================================
  // ADMISSION UTILITIES & FULL STUDENT PROFILE
  // ============================================================================
  app.get('/api/admissions/next-number', requireAuth(['admin']), (_req, res) => {
    const year = new Date().getFullYear();
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM students`).get() as { c: number };
    let seq = countRow.c + 1;
    let candidate = `SBR-${year}-${String(seq).padStart(4, '0')}`;
    const checkStmt = db.prepare(
      `SELECT id FROM students WHERE UPPER(student_code) = UPPER(?) OR UPPER(admission_number) = UPPER(?) LIMIT 1`
    );
    while (checkStmt.get(candidate, candidate)) {
      seq++;
      candidate = `SBR-${year}-${String(seq).padStart(4, '0')}`;
    }
    res.json({ admission_number: candidate });
  });

  app.get('/api/students/:id/full-profile', requireAuth(), (req: AuthedRequest, res) => {
    const user = req.user!;
    const studentId = Number(req.params.id);
    if (!studentId) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    if (user.role === 'student' && user.id !== studentId) {
      res.status(403).json({ error: 'Students can only view their own profile.' });
      return;
    }

    const student = db
      .prepare(
        `SELECT s.id, s.student_code, s.admission_number, s.full_name, s.father_name, s.mother_name,
                s.roll_number, s.class_id, c.name AS class_name, c.section,
                COALESCE(NULLIF(s.academic_year, ''), c.academic_year, '2026-2027') AS academic_year,
                s.dob, s.gender, s.religion, s.caste, s.guardian_name, s.guardian_phone,
                s.student_mobile, s.email, s.address, s.blood_group, s.previous_school, s.previous_class,
                s.admission_date, s.photo_url, s.additional_info, s.status, s.created_at
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(studentId) as Record<string, unknown> | undefined;

    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    if (user.role === 'teacher' && !teacherCanManageClass(user, Number(student.class_id))) {
      res.status(403).json({ error: 'You are not authorized to view this student profile.' });
      return;
    }

    const attendanceRecords = db
      .prepare(
        `SELECT id, date, status, remarks, updated_at
         FROM attendance
         WHERE student_id = ?
         ORDER BY date DESC
         LIMIT 60`
      )
      .all(studentId) as Array<{ id: number; date: string; status: string; remarks: string }>;

    const attTotals = db
      .prepare(
        `SELECT COUNT(*) AS total_days,
                SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
         FROM attendance
         WHERE student_id = ?`
      )
      .get(studentId) as {
      total_days: number;
      present_days: number | null;
      absent_days: number | null;
      leave_days: number | null;
    };

    const totalDays = attTotals.total_days || 0;
    const presentDays = attTotals.present_days || 0;
    const attendanceSummary = {
      total_days: totalDays,
      present_days: presentDays,
      absent_days: attTotals.absent_days || 0,
      leave_days: attTotals.leave_days || 0,
      percentage: totalDays > 0 ? Number(((presentDays / totalDays) * 100).toFixed(1)) : 0,
    };

    const resultRows = db
      .prepare(
        `SELECT r.*, c.name AS class_name, c.section
         FROM results r
         JOIN classes c ON c.id = r.class_id
         WHERE r.student_id = ?
         ORDER BY r.updated_at DESC`
      )
      .all(studentId) as Array<Record<string, unknown>>;

    const results = resultRows.map((r) => ({
      ...r,
      subjects: parseJsonArray(String(r.subjects_json || '[]')),
    }));

    res.json({
      student,
      attendanceSummary,
      attendanceRecords,
      results,
    });
  });

  // ============================================================================
  // DESIGNATIONS MANAGEMENT (Teachers & Staff)
  // ============================================================================
  app.get('/api/designations', requireAuth(['admin', 'teacher']), (_req, res) => {
    const designations = db
      .prepare(`SELECT id, name, category, created_at FROM designations ORDER BY id ASC`)
      .all();
    res.json({ designations });
  });

  app.post('/api/designations', requireAuth(['admin']), (req, res) => {
    const name = cleanString(req.body?.name, 80);
    const category = cleanString(req.body?.category, 40) || 'Teaching';
    if (!name) {
      res.status(400).json({ error: 'Designation name is required.' });
      return;
    }
    try {
      const result = db
        .prepare(`INSERT INTO designations (name, category) VALUES (?, ?)`)
        .run(name, category);
      res.status(201).json({ id: Number(result.lastInsertRowid), name, category });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: `Designation "${name}" already exists.` });
        return;
      }
      res.status(400).json({ error: 'Unable to add designation.' });
    }
  });

  app.put('/api/designations/:id', requireAuth(['admin']), (req, res) => {
    const id = Number(req.params.id);
    const name = cleanString(req.body?.name, 80);
    if (!id || !name) {
      res.status(400).json({ error: 'Valid designation name is required.' });
      return;
    }
    try {
      const existing = db.prepare(`SELECT name FROM designations WHERE id = ?`).get(id) as
        | { name: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Designation not found.' });
        return;
      }
      db.prepare(`UPDATE designations SET name = ? WHERE id = ?`).run(name, id);
      // Keep teacher records synchronized when renaming a designation
      db.prepare(`UPDATE teachers SET designation = ? WHERE designation = ?`).run(name, existing.name);
      res.json({ success: true });
    } catch {
      res.status(409).json({ error: `Designation "${name}" already exists.` });
    }
  });

  app.delete('/api/designations/:id', requireAuth(['admin']), (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM designations WHERE id = ?`).run(id);
    res.json({ success: true });
  });

  // ============================================================================
  // TEACHER ATTENDANCE (DAILY, MONTHLY, INDIVIDUAL, ABSENT, SUMMARY)
  // ============================================================================
  app.get('/api/teacher-attendance/daily', requireAuth(['admin']), (req, res) => {
    const date = cleanString(req.query.date, 10) || new Date().toISOString().slice(0, 10);
    if (!isIsoDate(date)) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
      return;
    }

    const teachers = db
      .prepare(
        `SELECT id, teacher_code, full_name, designation, subject_specialization, phone
         FROM teachers
         ORDER BY teacher_code ASC`
      )
      .all() as Array<{
      id: number;
      teacher_code: string;
      full_name: string;
      designation: string;
      subject_specialization: string;
      phone: string;
    }>;

    const existing = db
      .prepare(`SELECT teacher_id, status, remarks FROM teacher_attendance WHERE date = ?`)
      .all(date) as Array<{ teacher_id: number; status: string; remarks: string }>;

    const map = new Map(existing.map((r) => [r.teacher_id, r]));
    const entries = teachers.map((t) => {
      const rec = map.get(t.id);
      return {
        teacher_id: t.id,
        teacher_code: t.teacher_code,
        full_name: t.full_name,
        designation: t.designation || 'Assistant Teacher',
        subject_specialization: t.subject_specialization,
        phone: t.phone,
        status: rec?.status || 'Present',
        remarks: rec?.remarks || '',
        marked: Boolean(rec),
      };
    });

    res.json({ date, entries });
  });

  app.post('/api/teacher-attendance/bulk', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const date = cleanString(req.body?.date, 10);
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    if (!isIsoDate(date) || records.length === 0) {
      res.status(400).json({ error: 'Valid date and attendance records are required.' });
      return;
    }

    const validStatuses = ['Present', 'Absent', 'Half Day', 'Leave'];
    const upsert = db.prepare(`
      INSERT INTO teacher_attendance (teacher_id, date, status, remarks, marked_by_id, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(teacher_id, date) DO UPDATE SET
        status = excluded.status,
        remarks = excluded.remarks,
        marked_by_id = excluded.marked_by_id,
        updated_at = datetime('now')
    `);

    const tx = db.transaction(() => {
      for (const r of records) {
        const teacherId = Number(r?.teacher_id);
        const status = cleanString(r?.status, 20);
        const remarks = cleanString(r?.remarks, 200);
        if (!teacherId || !validStatuses.includes(status)) continue;
        upsert.run(teacherId, date, status, remarks, req.user!.id);
      }
    });
    tx();

    res.json({ success: true, savedCount: records.length });
  });

  app.get('/api/teacher-attendance/report', requireAuth(['admin']), (req, res) => {
    const month = cleanString(req.query.month, 7);
    const fromDate = cleanString(req.query.from, 10);
    const toDate = cleanString(req.query.to, 10);
    const teacherId = req.query.teacher_id ? Number(req.query.teacher_id) : null;
    const onlyAbsent = req.query.only_absent === '1' || req.query.only_absent === 'true';

    let whereClause = 'WHERE 1=1';
    const params: unknown[] = [];
    if (isIsoDate(fromDate) && isIsoDate(toDate)) {
      whereClause += ` AND ta.date >= ? AND ta.date <= ?`;
      params.push(fromDate, toDate);
    } else if (/^\d{4}-\d{2}$/.test(month)) {
      whereClause += ` AND substr(ta.date, 1, 7) = ?`;
      params.push(month);
    }
    if (teacherId) {
      whereClause += ` AND ta.teacher_id = ?`;
      params.push(teacherId);
    }
    if (onlyAbsent) {
      whereClause += ` AND ta.status = 'Absent'`;
    }

    const records = db
      .prepare(
        `SELECT ta.id, ta.teacher_id, t.teacher_code, t.full_name, t.designation,
                t.subject_specialization, ta.date, ta.status, ta.remarks, ta.updated_at
         FROM teacher_attendance ta
         JOIN teachers t ON t.id = ta.teacher_id
         ${whereClause}
         ORDER BY ta.date DESC, t.teacher_code ASC`
      )
      .all(...params);

    // Summary per teacher
    let sumFilter = '';
    const sumParams: unknown[] = [];
    if (isIsoDate(fromDate) && isIsoDate(toDate)) {
      sumFilter = ` AND ta.date >= ? AND ta.date <= ?`;
      sumParams.push(fromDate, toDate);
    } else if (/^\d{4}-\d{2}$/.test(month)) {
      sumFilter = ` AND substr(ta.date, 1, 7) = ?`;
      sumParams.push(month);
    }

    let teacherWhere = '';
    if (teacherId) {
      teacherWhere = ` WHERE t.id = ?`;
      sumParams.push(teacherId);
    }

    const rawSummary = db
      .prepare(
        `SELECT t.id AS teacher_id, t.teacher_code, t.full_name, t.designation,
                t.subject_specialization,
                COUNT(ta.id) AS total_days,
                SUM(CASE WHEN ta.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                SUM(CASE WHEN ta.status = 'Half Day' THEN 1 ELSE 0 END) AS half_days,
                SUM(CASE WHEN ta.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                SUM(CASE WHEN ta.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
         FROM teachers t
         LEFT JOIN teacher_attendance ta ON ta.teacher_id = t.id ${sumFilter}
         ${teacherWhere}
         GROUP BY t.id
         ORDER BY t.teacher_code ASC`
      )
      .all(...sumParams) as Array<{
      teacher_id: number;
      teacher_code: string;
      full_name: string;
      designation: string;
      subject_specialization: string;
      total_days: number;
      present_days: number | null;
      half_days: number | null;
      absent_days: number | null;
      leave_days: number | null;
    }>;

    const summary = rawSummary.map((r) => {
      const total = r.total_days || 0;
      const present = r.present_days || 0;
      const half = r.half_days || 0;
      const effectivePresent = present + half * 0.5;
      return {
        ...r,
        present_days: present,
        half_days: half,
        absent_days: r.absent_days || 0,
        leave_days: r.leave_days || 0,
        percentage: total > 0 ? Number(((effectivePresent / total) * 100).toFixed(1)) : 0,
      };
    });

    res.json({ month: month || null, records, summary });
  });

  // ============================================================================
  // NON-TEACHING STAFF MANAGEMENT
  // ============================================================================
  app.get('/api/non-teaching-staff/next-code', requireAuth(['admin']), (_req, res) => {
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM non_teaching_staff`).get() as {
      c: number;
    };
    let seq = countRow.c + 1;
    let code = `SBR-NTS-${String(seq).padStart(3, '0')}`;
    const check = db.prepare(`SELECT id FROM non_teaching_staff WHERE UPPER(staff_code) = UPPER(?)`);
    while (check.get(code)) {
      seq++;
      code = `SBR-NTS-${String(seq).padStart(3, '0')}`;
    }
    res.json({ staff_code: code });
  });

  app.get('/api/non-teaching-staff', requireAuth(['admin']), (req, res) => {
    const search = cleanString(req.query.search, 80).toLowerCase();
    const status = cleanString(req.query.status, 30);
    const designation = cleanString(req.query.designation, 80);
    let sql = `SELECT * FROM non_teaching_staff WHERE 1=1`;
    const params: unknown[] = [];

    if (search) {
      sql += ` AND (LOWER(full_name) LIKE ? OR LOWER(staff_code) LIKE ? OR LOWER(designation) LIKE ? OR LOWER(department) LIKE ? OR LOWER(contact_number) LIKE ? OR LOWER(email) LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like, like, like, like);
    }
    if (status && status !== 'All') {
      sql += ` AND employment_status = ?`;
      params.push(status);
    }
    if (designation && designation !== 'All') {
      sql += ` AND designation = ?`;
      params.push(designation);
    }
    sql += ` ORDER BY staff_code ASC`;

    const staff = db.prepare(sql).all(...params);
    res.json({ staff });
  });

  app.post('/api/non-teaching-staff', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const staffCode = cleanString(b.staff_code, 32).toUpperCase();
    const fullName = cleanString(b.full_name, 120);
    const designation = cleanString(b.designation, 80);
    const department = cleanString(b.department, 80);
    const gender = cleanString(b.gender, 20);
    const dob = cleanString(b.dob, 20);
    const contactNumber = cleanString(b.contact_number, 40);
    const email = cleanString(b.email, 120).toLowerCase();
    const address = cleanString(b.address, 300);
    const dateOfJoining = cleanString(b.date_of_joining, 20);
    const photoUrl = cleanString(b.photo_url, 200);
    const status = cleanString(b.employment_status, 20) || 'Active';
    const notes = cleanString(b.notes, 500);

    const validStatuses = ['Active', 'On Leave', 'Inactive', 'Resigned'];
    if (!staffCode || !fullName || !designation || !validStatuses.includes(status)) {
      res.status(400).json({ error: 'Staff ID, name, designation, and valid status are required.' });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (contactNumber) {
      const digits = contactNumber.replace(/[^0-9]/g, '');
      if (digits.length < 10 || digits.length > 15) {
        res.status(400).json({ error: 'Contact number must contain 10 to 15 digits.' });
        return;
      }
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO non_teaching_staff (
            staff_code, full_name, designation, department, gender, dob, contact_number,
            email, address, date_of_joining, photo_url, employment_status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          staffCode,
          fullName,
          designation,
          department,
          gender,
          dob,
          contactNumber,
          email,
          address,
          dateOfJoining,
          photoUrl,
          status,
          notes
        );
      const newId = Number(result.lastInsertRowid);
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'CREATE_NON_TEACHING_STAFF',
        'non_teaching_staff',
        String(newId),
        `Added non-teaching staff ${fullName} (${staffCode} - ${designation})`
      );
      res.status(201).json({ id: newId });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: `Staff ID "${staffCode}" already exists.` });
        return;
      }
      res.status(400).json({ error: 'Unable to add non-teaching staff member.' });
    }
  });

  app.put('/api/non-teaching-staff/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body || {};
    const staffCode = cleanString(b.staff_code, 32).toUpperCase();
    const fullName = cleanString(b.full_name, 120);
    const designation = cleanString(b.designation, 80);
    const department = cleanString(b.department, 80);
    const gender = cleanString(b.gender, 20);
    const dob = cleanString(b.dob, 20);
    const contactNumber = cleanString(b.contact_number, 40);
    const email = cleanString(b.email, 120).toLowerCase();
    const address = cleanString(b.address, 300);
    const dateOfJoining = cleanString(b.date_of_joining, 20);
    const photoUrl = cleanString(b.photo_url, 200);
    const status = cleanString(b.employment_status, 20) || 'Active';
    const notes = cleanString(b.notes, 500);

    const validStatuses = ['Active', 'On Leave', 'Inactive', 'Resigned'];
    if (!id || !staffCode || !fullName || !designation || !validStatuses.includes(status)) {
      res.status(400).json({ error: 'Valid Staff ID, name, designation, and status are required.' });
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (contactNumber) {
      const digits = contactNumber.replace(/[^0-9]/g, '');
      if (digits.length < 10 || digits.length > 15) {
        res.status(400).json({ error: 'Contact number must contain 10 to 15 digits.' });
        return;
      }
    }

    try {
      db.prepare(
        `UPDATE non_teaching_staff SET
          staff_code = ?, full_name = ?, designation = ?, department = ?, gender = ?, dob = ?,
          contact_number = ?, email = ?, address = ?, date_of_joining = ?, photo_url = ?,
          employment_status = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        staffCode,
        fullName,
        designation,
        department,
        gender,
        dob,
        contactNumber,
        email,
        address,
        dateOfJoining,
        photoUrl,
        status,
        notes,
        id
      );
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_NON_TEACHING_STAFF',
        'non_teaching_staff',
        String(id),
        `Updated non-teaching staff ${fullName} (${staffCode})`
      );
      res.json({ success: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: `Staff ID "${staffCode}" is already in use.` });
        return;
      }
      res.status(400).json({ error: 'Unable to update staff record.' });
    }
  });

  app.delete('/api/non-teaching-staff/:id', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(`SELECT staff_code, full_name FROM non_teaching_staff WHERE id = ?`)
      .get(id) as { staff_code: string; full_name: string } | undefined;
    db.prepare(`DELETE FROM non_teaching_staff WHERE id = ?`).run(id);
    if (existing) {
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'DELETE_NON_TEACHING_STAFF',
        'non_teaching_staff',
        String(id),
        `Deleted non-teaching staff ${existing.full_name} (${existing.staff_code})`
      );
    }
    res.json({ success: true });
  });

  // ============================================================================
  // NON-TEACHING STAFF ATTENDANCE
  // ============================================================================
  app.get('/api/non-teaching-attendance/daily', requireAuth(['admin']), (req, res) => {
    const date = cleanString(req.query.date, 10) || new Date().toISOString().slice(0, 10);
    if (!isIsoDate(date)) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
      return;
    }

    const staff = db
      .prepare(
        `SELECT id, staff_code, full_name, designation, contact_number, employment_status
         FROM non_teaching_staff
         ORDER BY staff_code ASC`
      )
      .all() as Array<{
      id: number;
      staff_code: string;
      full_name: string;
      designation: string;
      contact_number: string;
      employment_status: string;
    }>;

    const existing = db
      .prepare(`SELECT staff_id, status, remarks FROM non_teaching_attendance WHERE date = ?`)
      .all(date) as Array<{ staff_id: number; status: string; remarks: string }>;

    const map = new Map(existing.map((r) => [r.staff_id, r]));
    const entries = staff.map((s) => {
      const rec = map.get(s.id);
      return {
        staff_id: s.id,
        staff_code: s.staff_code,
        full_name: s.full_name,
        designation: s.designation,
        contact_number: s.contact_number,
        employment_status: s.employment_status,
        status: rec?.status || 'Present',
        remarks: rec?.remarks || '',
        marked: Boolean(rec),
      };
    });

    res.json({ date, entries });
  });

  app.post('/api/non-teaching-attendance/bulk', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const date = cleanString(req.body?.date, 10);
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    if (!isIsoDate(date) || records.length === 0) {
      res.status(400).json({ error: 'Valid date and attendance records are required.' });
      return;
    }

    const validStatuses = ['Present', 'Absent', 'Half Day', 'Leave'];
    const upsert = db.prepare(`
      INSERT INTO non_teaching_attendance (staff_id, date, status, remarks, marked_by_id, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(staff_id, date) DO UPDATE SET
        status = excluded.status,
        remarks = excluded.remarks,
        marked_by_id = excluded.marked_by_id,
        updated_at = datetime('now')
    `);

    const tx = db.transaction(() => {
      for (const r of records) {
        const staffId = Number(r?.staff_id);
        const status = cleanString(r?.status, 20);
        const remarks = cleanString(r?.remarks, 200);
        if (!staffId || !validStatuses.includes(status)) continue;
        upsert.run(staffId, date, status, remarks, req.user!.id);
      }
    });
    tx();

    res.json({ success: true, savedCount: records.length });
  });

  app.get('/api/non-teaching-attendance/report', requireAuth(['admin']), (req, res) => {
    const month = cleanString(req.query.month, 7);
    const fromDate = cleanString(req.query.from, 10);
    const toDate = cleanString(req.query.to, 10);
    const staffId = req.query.staff_id ? Number(req.query.staff_id) : null;

    let where = 'WHERE 1=1';
    const params: unknown[] = [];
    if (isIsoDate(fromDate) && isIsoDate(toDate)) {
      where += ` AND na.date >= ? AND na.date <= ?`;
      params.push(fromDate, toDate);
    } else if (/^\d{4}-\d{2}$/.test(month)) {
      where += ` AND substr(na.date, 1, 7) = ?`;
      params.push(month);
    }
    if (staffId) {
      where += ` AND na.staff_id = ?`;
      params.push(staffId);
    }

    const records = db
      .prepare(
        `SELECT na.id, na.staff_id, s.staff_code, s.full_name, s.designation,
                na.date, na.status, na.remarks, na.updated_at
         FROM non_teaching_attendance na
         JOIN non_teaching_staff s ON s.id = na.staff_id
         ${where}
         ORDER BY na.date DESC, s.staff_code ASC`
      )
      .all(...params);

    let sumFilter = '';
    const sumParams: unknown[] = [];
    if (isIsoDate(fromDate) && isIsoDate(toDate)) {
      sumFilter = ` AND na.date >= ? AND na.date <= ?`;
      sumParams.push(fromDate, toDate);
    } else if (/^\d{4}-\d{2}$/.test(month)) {
      sumFilter = ` AND substr(na.date, 1, 7) = ?`;
      sumParams.push(month);
    }

    let staffWhere = '';
    if (staffId) {
      staffWhere = ` WHERE s.id = ?`;
      sumParams.push(staffId);
    }

    const rawSummary = db
      .prepare(
        `SELECT s.id AS staff_id, s.staff_code, s.full_name, s.designation,
                COUNT(na.id) AS total_days,
                SUM(CASE WHEN na.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                SUM(CASE WHEN na.status = 'Half Day' THEN 1 ELSE 0 END) AS half_days,
                SUM(CASE WHEN na.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                SUM(CASE WHEN na.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
         FROM non_teaching_staff s
         LEFT JOIN non_teaching_attendance na ON na.staff_id = s.id ${sumFilter}
         ${staffWhere}
         GROUP BY s.id
         ORDER BY s.staff_code ASC`
      )
      .all(...sumParams) as Array<{
      staff_id: number;
      staff_code: string;
      full_name: string;
      designation: string;
      total_days: number;
      present_days: number | null;
      half_days: number | null;
      absent_days: number | null;
      leave_days: number | null;
    }>;

    const summary = rawSummary.map((r) => {
      const total = r.total_days || 0;
      const present = r.present_days || 0;
      const half = r.half_days || 0;
      const effectivePresent = present + half * 0.5;
      return {
        ...r,
        present_days: present,
        half_days: half,
        absent_days: r.absent_days || 0,
        leave_days: r.leave_days || 0,
        percentage: total > 0 ? Number(((effectivePresent / total) * 100).toFixed(1)) : 0,
      };
    });

    res.json({ month: month || null, records, summary });
  });

  // ============================================================================
  // NON-TEACHING STAFF WORK ASSIGNED
  // ============================================================================
  app.get('/api/work-assignments', requireAuth(['admin']), (req, res) => {
    const staffId = req.query.staff_id ? Number(req.query.staff_id) : null;
    const status = cleanString(req.query.status, 30);

    let sql = `
      SELECT w.*, s.staff_code, s.full_name AS staff_name, s.designation AS staff_designation
      FROM work_assignments w
      JOIN non_teaching_staff s ON s.id = w.staff_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (staffId) {
      sql += ` AND w.staff_id = ?`;
      params.push(staffId);
    }
    if (status && status !== 'All') {
      sql += ` AND w.work_status = ?`;
      params.push(status);
    }
    sql += ` ORDER BY w.date_assigned DESC, w.id DESC`;

    const assignments = db.prepare(sql).all(...params);
    res.json({ assignments });
  });

  app.post('/api/work-assignments', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const staffId = Number(b.staff_id);
    const workAssigned = cleanString(b.work_assigned, 500);
    const dateAssigned = cleanString(b.date_assigned, 10) || new Date().toISOString().slice(0, 10);
    const deadline = cleanString(b.deadline, 10);
    const assignedBy = cleanString(b.assigned_by, 120) || req.user!.name;
    const workStatus = cleanString(b.work_status, 20) || 'Pending';
    const remarks = cleanString(b.remarks, 500);

    const validStatuses = ['Pending', 'In Progress', 'Completed'];
    if (!staffId || !workAssigned || !isIsoDate(dateAssigned) || !validStatuses.includes(workStatus)) {
      res.status(400).json({ error: 'Staff member, work description, valid date, and status are required.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO work_assignments (staff_id, work_assigned, date_assigned, deadline, assigned_by, work_status, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(staffId, workAssigned, dateAssigned, deadline, assignedBy, workStatus, remarks);

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.put('/api/work-assignments/:id', requireAuth(['admin']), (req, res) => {
    const id = Number(req.params.id);
    const b = req.body || {};
    const existing = db.prepare(`SELECT * FROM work_assignments WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Work assignment not found.' });
      return;
    }

    const staffId = b.staff_id ? Number(b.staff_id) : Number(existing.staff_id);
    const workAssigned =
      b.work_assigned !== undefined ? cleanString(b.work_assigned, 500) : String(existing.work_assigned);
    const dateAssigned =
      b.date_assigned !== undefined ? cleanString(b.date_assigned, 10) : String(existing.date_assigned);
    const deadline =
      b.deadline !== undefined ? cleanString(b.deadline, 10) : String(existing.deadline || '');
    const assignedBy =
      b.assigned_by !== undefined ? cleanString(b.assigned_by, 120) : String(existing.assigned_by || '');
    const workStatus =
      b.work_status !== undefined ? cleanString(b.work_status, 20) : String(existing.work_status);
    const remarks =
      b.remarks !== undefined ? cleanString(b.remarks, 500) : String(existing.remarks || '');

    const validStatuses = ['Pending', 'In Progress', 'Completed'];
    if (!validStatuses.includes(workStatus)) {
      res.status(400).json({ error: 'Invalid work status.' });
      return;
    }

    db.prepare(
      `UPDATE work_assignments SET
        staff_id = ?, work_assigned = ?, date_assigned = ?, deadline = ?,
        assigned_by = ?, work_status = ?, remarks = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(staffId, workAssigned, dateAssigned, deadline, assignedBy, workStatus, remarks, id);

    res.json({ success: true });
  });

  app.delete('/api/work-assignments/:id', requireAuth(['admin']), (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM work_assignments WHERE id = ?`).run(id);
    res.json({ success: true });
  });

  // ============================================================================
  // UNIFIED OFFICIAL PDF REPORT ENGINE (ALL 16 DOCUMENT TYPES)
  // ============================================================================
  app.get('/api/reports/pdf/:reportType', attachOptionalAuth, async (req: AuthedRequest, res) => {
    try {
      const reportType = cleanString(req.params.reportType, 60);
      const user = req.user;
      const generatedBy = user ? `${user.name} (${user.role.toUpperCase()})` : 'Public Portal';

      const publicAllowed = ['class-timetable', 'exam-timetable'];
      if (!user && !publicAllowed.includes(reportType)) {
        res.status(401).json({ error: 'Authentication required to download this PDF report.' });
        return;
      }

      const classIdParam = req.query.class_id ? Number(req.query.class_id) : null;
      const sectionParam = cleanString(req.query.section, 20).toUpperCase();
      const studentIdParam = req.query.student_id ? Number(req.query.student_id) : null;
      const teacherIdParam = req.query.teacher_id ? Number(req.query.teacher_id) : null;
      const staffIdParam = req.query.staff_id ? Number(req.query.staff_id) : null;
      const resultIdParam = req.query.result_id ? Number(req.query.result_id) : null;
      const dateParam = cleanString(req.query.date, 10);
      const monthParam = cleanString(req.query.month, 7);
      const fromParam = cleanString(req.query.from, 10);
      const toParam = cleanString(req.query.to, 10);
      const subtype = cleanString(req.query.subtype, 30) || 'summary';
      const examNameParam = cleanString(req.query.exam_name, 120);
      const statusParam = cleanString(req.query.status, 30);

      const sendPdf = (buf: Buffer, filename: string) => {
        const safeName = sanitizeFilenameDisplay(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.send(buf);
      };

      // ---- 1, 2, 3: STUDENTS DETAILS / COMPLETE STUDENTS LIST / CLASS-WISE STUDENTS LIST ----
      if (
        reportType === 'students-details' ||
        reportType === 'students-list' ||
        reportType === 'class-students'
      ) {
        if (!user || !['admin', 'teacher'].includes(user.role)) {
          res.status(403).json({ error: 'Only administrators and teachers can export student lists.' });
          return;
        }

        let sql = `
          SELECT s.admission_number, s.student_code, s.roll_number, s.full_name,
                 COALESCE(NULLIF(s.father_name, ''), s.guardian_name, '') AS father_name,
                 s.mother_name, c.name AS class_name, c.section, s.dob, s.gender,
                 s.guardian_phone, s.admission_date, s.status, s.address
          FROM students s
          JOIN classes c ON c.id = s.class_id
          WHERE 1=1
        `;
        const params: unknown[] = [];

        if (user.role === 'teacher') {
          const allowed = user.assignedClassIds || [];
          if (allowed.length === 0) {
            res.status(403).json({ error: 'No assigned classes found.' });
            return;
          }
          if (classIdParam && !allowed.includes(classIdParam)) {
            res.status(403).json({ error: 'You can only export students from your assigned classes.' });
            return;
          }
          sql += ` AND s.class_id IN (${allowed.map(() => '?').join(',')})`;
          params.push(...allowed);
        }

        let subtitle = 'Complete School Student Directory · Academic Year 2026-2027';
        if (classIdParam) {
          sql += ` AND s.class_id = ?`;
          params.push(classIdParam);
          const cls = db
            .prepare(`SELECT name, section FROM classes WHERE id = ?`)
            .get(classIdParam) as { name: string; section: string } | undefined;
          if (cls) subtitle = `Class: ${cls.name} - Section ${cls.section} · Academic Year 2026-2027`;
        }
        if (sectionParam && sectionParam !== 'ALL') {
          sql += ` AND UPPER(c.section) = ?`;
          params.push(sectionParam);
        }

        sql += ` ORDER BY c.sort_order ASC, c.name ASC, c.section ASC, s.roll_number ASC, s.full_name ASC`;
        const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

        const numberedRows = rows.map((r, idx) => ({
          sr: idx + 1,
          adm: String(r.admission_number || r.student_code || ''),
          name: String(r.full_name || ''),
          father: String(r.father_name || ''),
          mother: String(r.mother_name || ''),
          cls: `${r.class_name} - ${r.section}`,
          dob: String(r.dob || ''),
          gender: String(r.gender || ''),
          phone: String(r.guardian_phone || ''),
          admDate: String(r.admission_date || ''),
          status: String(r.status || 'Active'),
          roll: String(r.roll_number || ''),
        }));

        const title =
          reportType === 'class-students'
            ? 'Class-Wise Students List'
            : reportType === 'students-details'
            ? 'Students Detailed Directory'
            : 'Complete Students List';

        const pdfBuf = await generateTablePdf({
          title,
          subtitle,
          generatedBy,
          landscape: true,
          summaryLine: `Total Students Listed: ${numberedRows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Adm. No.', key: 'adm', width: 76 },
            { header: 'Student Name', key: 'name', width: 120 },
            { header: "Father's Name", key: 'father', width: 112 },
            { header: "Mother's Name", key: 'mother', width: 82 },
            { header: 'Class / Sec', key: 'cls', width: 68 },
            { header: 'DOB', key: 'dob', width: 60 },
            { header: 'Gender', key: 'gender', width: 46 },
            { header: 'Contact', key: 'phone', width: 76 },
            { header: 'Adm. Date', key: 'admDate', width: 60 },
            { header: 'Status', key: 'status', width: 46, align: 'center' },
          ],
          rows: numberedRows,
        });
        sendPdf(pdfBuf, `SBR_${reportType}_${new Date().toISOString().slice(0, 10)}.pdf`);
        return;
      }

      // ---- 4 & 13: INDIVIDUAL STUDENT PROFILE / ADMISSION RECORD ----
      if (reportType === 'student-profile' || reportType === 'admission-record') {
        const targetStudentId = user?.role === 'student' ? user.id : studentIdParam;
        if (!targetStudentId) {
          res.status(400).json({ error: 'Please select a student to generate this PDF.' });
          return;
        }
        const st = db
          .prepare(
            `SELECT s.*, c.name AS class_name, c.section, c.academic_year
             FROM students s JOIN classes c ON c.id = s.class_id
             WHERE s.id = ?`
          )
          .get(targetStudentId) as Record<string, unknown> | undefined;

        if (!st) {
          res.status(404).json({ error: 'Student not found.' });
          return;
        }
        if (user?.role === 'teacher' && !teacherCanManageClass(user, Number(st.class_id))) {
          res.status(403).json({ error: 'Not authorized for this student.' });
          return;
        }

        const isAdmission = reportType === 'admission-record';
        const attTotals = db
          .prepare(
            `SELECT COUNT(*) AS total,
                    SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) AS present,
                    SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) AS absent,
                    SUM(CASE WHEN status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
             FROM attendance WHERE student_id = ?`
          )
          .get(targetStudentId) as { total: number; present: number; absent: number; leave_days: number };

        const attPct =
          attTotals.total > 0 ? `${((attTotals.present / attTotals.total) * 100).toFixed(1)}%` : 'No records';

        const resultRows = db
          .prepare(`SELECT exam_name, total_obtained, total_max, percentage, grade, status FROM results WHERE student_id = ? ORDER BY updated_at DESC`)
          .all(targetStudentId) as Array<Record<string, unknown>>;

        const pdfBuf = await generateProfilePdf({
          title: isAdmission ? 'Official Student Admission Record' : 'Individual Student Profile',
          subtitle: `Admission No: ${st.admission_number || st.student_code} · Class ${st.class_name} - ${st.section}`,
          generatedBy,
          photoUrl: String(st.photo_url || ''),
          sections: [
            {
              heading: 'Personal Information',
              fields: [
                { label: 'Admission Number', value: String(st.admission_number || st.student_code || '—') },
                { label: 'Student Login ID', value: String(st.student_code || '—') },
                { label: 'Student Full Name', value: String(st.full_name || '—') },
                { label: 'Date of Birth', value: String(st.dob || '—') },
                { label: 'Gender', value: String(st.gender || '—') },
                { label: 'Blood Group', value: String(st.blood_group || '—') },
                { label: 'Religion', value: String(st.religion || '—') },
                { label: 'Caste', value: String(st.caste || '—') },
              ],
            },
            {
              heading: 'Parent / Guardian Information',
              fields: [
                { label: "Father's Name", value: String(st.father_name || st.guardian_name || '—') },
                { label: "Mother's Name", value: String(st.mother_name || '—') },
                { label: 'Contact Number', value: String(st.guardian_phone || '—') },
                { label: 'Residential Address', value: String(st.address || '—') },
              ],
            },
            {
              heading: 'Academic & Admission Information',
              fields: [
                { label: 'Class & Section', value: `${st.class_name} - Section ${st.section}` },
                { label: 'Roll Number', value: String(st.roll_number || '—') },
                { label: 'Admission Date', value: String(st.admission_date || '—') },
                { label: 'Student Status', value: String(st.status || 'Active') },
                { label: 'Previous School Name', value: String(st.previous_school || '—') },
                { label: 'Previous Class', value: String(st.previous_class || '—') },
                { label: 'Attendance Summary', value: `${attPct} (${attTotals.present || 0}P / ${attTotals.absent || 0}A / ${attTotals.leave_days || 0}L)` },
                { label: 'Additional Information', value: String(st.additional_info || '—') },
              ],
            },
          ],
          tables: isAdmission
            ? undefined
            : [
                {
                  heading: 'Examination Results Summary',
                  columns: [
                    { header: 'Examination', key: 'exam_name', width: 180 },
                    { header: 'Marks', key: 'marks', width: 90, align: 'center' },
                    { header: 'Percentage', key: 'pct', width: 70, align: 'center' },
                    { header: 'Grade', key: 'grade', width: 55, align: 'center' },
                    { header: 'Result', key: 'status', width: 65, align: 'center' },
                  ],
                  rows: resultRows.map((r) => ({
                    exam_name: String(r.exam_name),
                    marks: `${r.total_obtained} / ${r.total_max}`,
                    pct: `${r.percentage}%`,
                    grade: String(r.grade),
                    status: String(r.status),
                  })),
                },
              ],
          signatureBlocks: isAdmission
            ? ['Parent / Guardian Signature', 'Coordinator', 'Headmaster']
            : ['Class Teacher', 'Coordinator', 'Headmaster'],
          signatureContext: {
            classId: Number(st.class_id) || null,
          },
        });

        sendPdf(pdfBuf, `SBR_${reportType}_${st.admission_number || st.student_code}.pdf`);
        return;
      }

      // ---- 5: STUDENT ATTENDANCE REPORTS (daily / class-wise / monthly / individual / absent / percentage) ----
      if (reportType === 'student-attendance') {
        if (!user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        const effectiveStudentId = user.role === 'student' ? user.id : studentIdParam;
        const targetClassId = user.role === 'student' ? user.classId || null : classIdParam;

        if (user.role === 'teacher' && targetClassId && !teacherCanManageClass(user, targetClassId)) {
          res.status(403).json({ error: 'You are not authorized to export attendance for this class.' });
          return;
        }

        if (subtype === 'individual' && effectiveStudentId) {
          const st = db
            .prepare(
              `SELECT s.full_name, s.admission_number, s.student_code, s.roll_number, c.name AS class_name, c.section
               FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
            )
            .get(effectiveStudentId) as Record<string, unknown> | undefined;
          if (!st) {
            res.status(404).json({ error: 'Student not found.' });
            return;
          }
          let sql = `SELECT date, status, remarks FROM attendance WHERE student_id = ?`;
          const params: unknown[] = [effectiveStudentId];
          if (isIsoDate(fromParam) && isIsoDate(toParam)) {
            sql += ` AND date >= ? AND date <= ?`;
            params.push(fromParam, toParam);
          } else if (/^\d{4}-\d{2}$/.test(monthParam)) {
            sql += ` AND substr(date, 1, 7) = ?`;
            params.push(monthParam);
          }
          sql += ` ORDER BY date DESC`;
          const rows = db.prepare(sql).all(...params) as Array<{ date: string; status: string; remarks: string }>;
          const present = rows.filter((r) => r.status === 'Present').length;
          const absent = rows.filter((r) => r.status === 'Absent').length;
          const leave = rows.filter((r) => r.status === 'Leave').length;
          const pct = rows.length > 0 ? ((present / rows.length) * 100).toFixed(1) : '0.0';

          const pdfBuf = await generateTablePdf({
            title: 'Individual Student Attendance Report',
            subtitle: `${st.full_name} (${st.admission_number || st.student_code}) · ${st.class_name} - ${st.section}`,
            generatedBy,
            summaryLine: `Total Days: ${rows.length} | Present: ${present} | Absent: ${absent} | Leave: ${leave} | Attendance: ${pct}%`,
            columns: [
              { header: 'Sr.', key: 'sr', width: 35, align: 'center' },
              { header: 'Date', key: 'date', width: 100 },
              { header: 'Status', key: 'status', width: 90, align: 'center' },
              { header: 'Remarks', key: 'remarks', width: 260 },
            ],
            rows: rows.map((r, i) => ({ sr: i + 1, date: r.date, status: r.status, remarks: r.remarks || '—' })),
          });
          sendPdf(pdfBuf, `SBR_Student_Attendance_${st.admission_number || st.student_code}.pdf`);
          return;
        }

        if (subtype === 'daily' || subtype === 'absent') {
          const targetDate = isIsoDate(dateParam) ? dateParam : new Date().toISOString().slice(0, 10);
          let sql = `
            SELECT s.roll_number, s.admission_number, s.student_code, s.full_name,
                   c.name AS class_name, c.section, a.date, a.status, a.remarks
            FROM attendance a
            JOIN students s ON s.id = a.student_id
            JOIN classes c ON c.id = a.class_id
            WHERE 1=1
          `;
          const params: unknown[] = [];
          if (isIsoDate(fromParam) && isIsoDate(toParam)) {
            sql += ` AND a.date >= ? AND a.date <= ?`;
            params.push(fromParam, toParam);
          } else if (subtype === 'absent' && /^\d{4}-\d{2}$/.test(monthParam)) {
            sql += ` AND substr(a.date, 1, 7) = ?`;
            params.push(monthParam);
          } else {
            sql += ` AND a.date = ?`;
            params.push(targetDate);
          }

          if (subtype === 'absent') {
            sql += ` AND a.status = 'Absent'`;
          }
          if (targetClassId) {
            sql += ` AND a.class_id = ?`;
            params.push(targetClassId);
          } else if (user.role === 'teacher') {
            const allowed = user.assignedClassIds || [];
            if (allowed.length > 0) {
              sql += ` AND a.class_id IN (${allowed.map(() => '?').join(',')})`;
              params.push(...allowed);
            }
          }
          sql += ` ORDER BY a.date DESC, c.sort_order ASC, s.roll_number ASC`;
          const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

          const pdfBuf = await generateTablePdf({
            title: subtype === 'absent' ? 'Absent Students Attendance List' : 'Daily Student Attendance Register',
            subtitle:
              isIsoDate(fromParam) && isIsoDate(toParam)
                ? `Period: ${fromParam} to ${toParam}`
                : subtype === 'absent' && /^\d{4}-\d{2}$/.test(monthParam)
                ? `Month: ${monthParam}`
                : `Date: ${targetDate}`,
            generatedBy,
            summaryLine: `Total Entries: ${rows.length}`,
            columns: [
              { header: 'Sr.', key: 'sr', width: 30, align: 'center' },
              { header: 'Date', key: 'date', width: 70 },
              { header: 'Class', key: 'cls', width: 72 },
              { header: 'Roll', key: 'roll', width: 35, align: 'center' },
              { header: 'Adm. No.', key: 'adm', width: 85 },
              { header: 'Student Name', key: 'name', width: 135 },
              { header: 'Status', key: 'status', width: 58, align: 'center' },
              { header: 'Remarks', key: 'remarks', width: 95 },
            ],
            rows: rows.map((r, i) => ({
              sr: i + 1,
              date: String(r.date),
              cls: `${r.class_name} - ${r.section}`,
              roll: String(r.roll_number),
              adm: String(r.admission_number || r.student_code),
              name: String(r.full_name),
              status: String(r.status),
              remarks: String(r.remarks || '—'),
            })),
          });
          sendPdf(pdfBuf, `SBR_Student_Attendance_${subtype}_${targetDate}.pdf`);
          return;
        }

        // Monthly / Class-wise / Percentage report
        const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : new Date().toISOString().slice(0, 7);
        let dateJoinCond = `AND substr(a.date, 1, 7) = ?`;
        const params: unknown[] = [month];
        let periodLabel = `Month: ${month}`;

        if (isIsoDate(fromParam) && isIsoDate(toParam)) {
          dateJoinCond = `AND a.date >= ? AND a.date <= ?`;
          params.length = 0;
          params.push(fromParam, toParam);
          periodLabel = `Date Range: ${fromParam} to ${toParam}`;
        }

        let where = 'WHERE 1=1';
        if (targetClassId) {
          where += ` AND s.class_id = ?`;
          params.push(targetClassId);
          const cls = db.prepare(`SELECT name, section FROM classes WHERE id = ?`).get(targetClassId) as
            | { name: string; section: string }
            | undefined;
          if (cls) periodLabel += ` · Class: ${cls.name} - ${cls.section}`;
        } else if (user.role === 'teacher') {
          const allowed = user.assignedClassIds || [];
          if (allowed.length > 0) {
            where += ` AND s.class_id IN (${allowed.map(() => '?').join(',')})`;
            params.push(...allowed);
          }
        }

        const rows = db
          .prepare(
            `SELECT s.roll_number, s.admission_number, s.student_code, s.full_name,
                    c.name AS class_name, c.section,
                    COUNT(a.id) AS total_days,
                    SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                    SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                    SUM(CASE WHEN a.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
             FROM students s
             JOIN classes c ON c.id = s.class_id
             LEFT JOIN attendance a ON a.student_id = s.id ${dateJoinCond}
             ${where}
             GROUP BY s.id
             ORDER BY c.sort_order ASC, c.section ASC, s.roll_number ASC`
          )
          .all(...params) as Array<Record<string, unknown>>;

        const titleMap: Record<string, string> = {
          'class-wise': 'Class-Wise Student Attendance Report',
          monthly: 'Monthly Student Attendance Report',
          percentage: 'Student Attendance Percentage Report',
        };

        const pdfBuf = await generateTablePdf({
          title: titleMap[subtype] || 'Student Attendance Report',
          subtitle: periodLabel,
          generatedBy,
          summaryLine: `Total Students: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Class', key: 'cls', width: 70 },
            { header: 'Roll', key: 'roll', width: 34, align: 'center' },
            { header: 'Adm. No.', key: 'adm', width: 82 },
            { header: 'Student Name', key: 'name', width: 138 },
            { header: 'Present', key: 'p', width: 46, align: 'center' },
            { header: 'Absent', key: 'a', width: 46, align: 'center' },
            { header: 'Leave', key: 'l', width: 44, align: 'center' },
            { header: 'Total', key: 't', width: 44, align: 'center' },
            { header: 'Attendance %', key: 'pct', width: 60, align: 'center' },
          ],
          rows: rows.map((r, i) => {
            const total = Number(r.total_days || 0);
            const present = Number(r.present_days || 0);
            return {
              sr: i + 1,
              cls: `${r.class_name} - ${r.section}`,
              roll: String(r.roll_number),
              adm: String(r.admission_number || r.student_code),
              name: String(r.full_name),
              p: present,
              a: Number(r.absent_days || 0),
              l: Number(r.leave_days || 0),
              t: total,
              pct: total > 0 ? `${((present / total) * 100).toFixed(1)}%` : '0.0%',
            };
          }),
        });
        sendPdf(pdfBuf, `SBR_Student_Attendance_${subtype}_${month}.pdf`);
        return;
      }

      // ---- 6 & 7: TEACHER DETAILS / COMPLETE TEACHER LIST ----
      if (reportType === 'teacher-details' || reportType === 'teachers-list') {
        if (!user || user.role !== 'admin') {
          res.status(403).json({ error: 'Only administrators can export teacher directories.' });
          return;
        }
        const classLookup = new Map<number, string>();
        for (const c of db.prepare(`SELECT id, name, section FROM classes`).all() as Array<{
          id: number;
          name: string;
          section: string;
        }>) {
          classLookup.set(c.id, `${c.name}-${c.section}`);
        }

        if (reportType === 'teacher-details' && teacherIdParam) {
          const t = db.prepare(`SELECT * FROM teachers WHERE id = ?`).get(teacherIdParam) as
            | Record<string, unknown>
            | undefined;
          if (!t) {
            res.status(404).json({ error: 'Teacher not found.' });
            return;
          }
          const assignedIds = parseJsonArray<number>(String(t.assigned_class_ids || '[]'));
          const assignedLabels = assignedIds.map((id) => classLookup.get(id) || `#${id}`).join(', ') || 'None';

          const pdfBuf = await generateProfilePdf({
            title: 'Teacher Official Profile & Details',
            subtitle: `Teacher ID: ${t.teacher_code} · ${t.designation || 'Assistant Teacher'}${t.department ? ` · ${t.department}` : ''}`,
            generatedBy,
            photoUrl: String(t.photo_url || ''),
            sections: [
              {
                heading: 'Faculty Details',
                fields: [
                  { label: 'Staff / Teacher ID', value: String(t.teacher_code) },
                  { label: 'Full Name', value: String(t.full_name) },
                  { label: 'Designation', value: String(t.designation || 'Assistant Teacher') },
                  { label: 'Department', value: String(t.department || '—') },
                  { label: 'Subject Specialization', value: String(t.subject_specialization || '—') },
                  { label: 'Qualification', value: String(t.qualification || '—') },
                  { label: 'Contact Number', value: String(t.phone || '—') },
                  { label: 'Email Address', value: String(t.email || '—') },
                  { label: 'Date of Joining', value: String(t.date_of_joining || '—') },
                  { label: 'Employment Status', value: String(t.status || 'Active') },
                  { label: 'Residential Address', value: String(t.address || '—') },
                  { label: 'Assigned Classes', value: assignedLabels },
                ],
              },
            ],
            signatureBlocks: ['Staff Signature', 'Headmaster'],
            signatureContext: {
              applicantTeacherId: Number(t.id) || null,
            },
          });
          sendPdf(pdfBuf, `SBR_Teacher_${t.teacher_code}.pdf`);
          return;
        }

        const designationParam = cleanString(req.query.designation, 80);
        const departmentParam = cleanString(req.query.department, 60);
        let tSql = `SELECT * FROM teachers WHERE 1=1`;
        const tParams: unknown[] = [];
        if (designationParam && designationParam !== 'All') {
          tSql += ` AND designation = ?`;
          tParams.push(designationParam);
        }
        if (departmentParam && departmentParam !== 'All') {
          tSql += ` AND department = ?`;
          tParams.push(departmentParam);
        }
        tSql += ` ORDER BY department ASC, teacher_code ASC`;

        const teachers = db.prepare(tSql).all(...tParams) as Array<Record<string, unknown>>;
        const pdfBuf = await generateTablePdf({
          title: reportType === 'teacher-details' ? 'Detailed Teaching Staff Register' : 'Complete Teaching Staff List',
          subtitle: `Sharnbasva Residential Public School, Shorapur${designationParam && designationParam !== 'All' ? ` · Designation: ${designationParam}` : ''}${departmentParam && departmentParam !== 'All' ? ` · Department: ${departmentParam}` : ''}`,
          generatedBy,
          landscape: true,
          summaryLine: `Total Teaching Staff: ${teachers.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 26, align: 'center' },
            { header: 'Staff ID', key: 'code', width: 68 },
            { header: 'Staff Name', key: 'name', width: 132 },
            { header: 'Designation', key: 'desig', width: 102 },
            { header: 'Department', key: 'dept', width: 78 },
            { header: 'Subject', key: 'subject', width: 82 },
            { header: 'Contact', key: 'phone', width: 78 },
            { header: 'Date of Joining', key: 'doj', width: 68 },
            { header: 'Address', key: 'address', width: 100 },
          ],
          rows: teachers.map((t, idx) => ({
            sr: idx + 1,
            code: String(t.teacher_code),
            name: String(t.full_name),
            desig: String(t.designation || 'Assistant Teacher'),
            dept: String(t.department || '—'),
            subject: String(t.subject_specialization || '—'),
            phone: String(t.phone || '—'),
            doj: String(t.date_of_joining || '—'),
            address: String(t.address || '—'),
          })),
        });
        sendPdf(pdfBuf, `SBR_Teachers_List_${new Date().toISOString().slice(0, 10)}.pdf`);
        return;
      }

      // ---- 8: TEACHER ATTENDANCE REPORTS (daily / monthly / individual / absent / summary) ----
      if (reportType === 'teacher-attendance') {
        if (!user || user.role !== 'admin') {
          res.status(403).json({ error: 'Only administrators can export teacher attendance reports.' });
          return;
        }
        const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : new Date().toISOString().slice(0, 7);
        const targetDate = isIsoDate(dateParam) ? dateParam : new Date().toISOString().slice(0, 10);

        if (subtype === 'daily' || subtype === 'absent' || subtype === 'individual') {
          let sql = `
            SELECT ta.date, t.teacher_code, t.full_name, t.designation, ta.status, ta.remarks
            FROM teacher_attendance ta
            JOIN teachers t ON t.id = ta.teacher_id
            WHERE 1=1
          `;
          const params: unknown[] = [];
          if (subtype === 'individual' && teacherIdParam) {
            sql += ` AND ta.teacher_id = ?`;
            params.push(teacherIdParam);
            if (isIsoDate(fromParam) && isIsoDate(toParam)) {
              sql += ` AND ta.date >= ? AND ta.date <= ?`;
              params.push(fromParam, toParam);
            } else if (/^\d{4}-\d{2}$/.test(monthParam)) {
              sql += ` AND substr(ta.date, 1, 7) = ?`;
              params.push(monthParam);
            }
          } else if (subtype === 'absent') {
            sql += ` AND ta.status = 'Absent'`;
            if (isIsoDate(fromParam) && isIsoDate(toParam)) {
              sql += ` AND ta.date >= ? AND ta.date <= ?`;
              params.push(fromParam, toParam);
            } else if (/^\d{4}-\d{2}$/.test(monthParam)) {
              sql += ` AND substr(ta.date, 1, 7) = ?`;
              params.push(monthParam);
            } else if (isIsoDate(dateParam)) {
              sql += ` AND ta.date = ?`;
              params.push(dateParam);
            }
          } else {
            sql += ` AND ta.date = ?`;
            params.push(targetDate);
          }

          sql += ` ORDER BY ta.date DESC, t.teacher_code ASC`;
          const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
          const title =
            subtype === 'absent'
              ? 'Absent Teachers Report'
              : subtype === 'individual'
              ? 'Individual Teacher Attendance Report'
              : 'Daily Teacher Attendance Register';

          const pdfBuf = await generateTablePdf({
            title,
            subtitle: subtype === 'daily' ? `Date: ${targetDate}` : `Month / Range: ${fromParam && toParam ? `${fromParam} to ${toParam}` : month}`,
            generatedBy,
            summaryLine: `Total Records: ${rows.length}`,
            columns: [
              { header: 'Sr.', key: 'sr', width: 30, align: 'center' },
              { header: 'Date', key: 'date', width: 78 },
              { header: 'Teacher ID', key: 'code', width: 82 },
              { header: 'Teacher Name', key: 'name', width: 140 },
              { header: 'Designation', key: 'desig', width: 105 },
              { header: 'Status', key: 'status', width: 65, align: 'center' },
              { header: 'Remarks', key: 'remarks', width: 100 },
            ],
            rows: rows.map((r, i) => ({
              sr: i + 1,
              date: String(r.date),
              code: String(r.teacher_code),
              name: String(r.full_name),
              desig: String(r.designation || 'Assistant Teacher'),
              status: String(r.status),
              remarks: String(r.remarks || '—'),
            })),
          });
          sendPdf(pdfBuf, `SBR_Teacher_Attendance_${subtype}_${targetDate}.pdf`);
          return;
        }

        // Monthly / Summary teacher attendance report
        let joinFilter = `AND substr(ta.date, 1, 7) = ?`;
        const params: unknown[] = [month];
        let subtitle = `Month: ${month}`;
        if (isIsoDate(fromParam) && isIsoDate(toParam)) {
          joinFilter = `AND ta.date >= ? AND ta.date <= ?`;
          params.length = 0;
          params.push(fromParam, toParam);
          subtitle = `Period: ${fromParam} to ${toParam}`;
        }

        const rows = db
          .prepare(
            `SELECT t.teacher_code, t.full_name, t.designation,
                    COUNT(ta.id) AS total_days,
                    SUM(CASE WHEN ta.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                    SUM(CASE WHEN ta.status = 'Half Day' THEN 1 ELSE 0 END) AS half_days,
                    SUM(CASE WHEN ta.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                    SUM(CASE WHEN ta.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
             FROM teachers t
             LEFT JOIN teacher_attendance ta ON ta.teacher_id = t.id ${joinFilter}
             GROUP BY t.id
             ORDER BY t.teacher_code ASC`
          )
          .all(...params) as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: subtype === 'monthly' ? 'Monthly Teacher Attendance Report' : 'Teacher Attendance Summary Report',
          subtitle,
          generatedBy,
          summaryLine: `Total Teaching Staff: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Teacher ID', key: 'code', width: 78 },
            { header: 'Teacher Name', key: 'name', width: 135 },
            { header: 'Designation', key: 'desig', width: 105 },
            { header: 'Present', key: 'p', width: 44, align: 'center' },
            { header: 'Half Day', key: 'h', width: 48, align: 'center' },
            { header: 'Absent', key: 'a', width: 44, align: 'center' },
            { header: 'Leave', key: 'l', width: 42, align: 'center' },
            { header: 'Attendance %', key: 'pct', width: 64, align: 'center' },
          ],
          rows: rows.map((r, i) => {
            const total = Number(r.total_days || 0);
            const p = Number(r.present_days || 0);
            const h = Number(r.half_days || 0);
            return {
              sr: i + 1,
              code: String(r.teacher_code),
              name: String(r.full_name),
              desig: String(r.designation || 'Assistant Teacher'),
              p,
              h,
              a: Number(r.absent_days || 0),
              l: Number(r.leave_days || 0),
              pct: total > 0 ? `${(((p + h * 0.5) / total) * 100).toFixed(1)}%` : '0.0%',
            };
          }),
        });
        sendPdf(pdfBuf, `SBR_Teacher_Attendance_${subtype}_${month}.pdf`);
        return;
      }

      // ---- 9: EXAMINATION RESULTS REPORT ----
      if (reportType === 'exam-results') {
        if (!user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        let sql = `
          SELECT r.*, s.student_code, s.admission_number, s.full_name AS student_name, s.roll_number,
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
            res.status(403).json({ error: 'No assigned classes.' });
            return;
          }
          if (classIdParam && !allowed.includes(classIdParam)) {
            res.status(403).json({ error: 'Not authorized for this class.' });
            return;
          }
          sql += ` AND r.class_id IN (${allowed.map(() => '?').join(',')})`;
          params.push(...allowed);
        }
        if (classIdParam && user.role !== 'student') {
          sql += ` AND r.class_id = ?`;
          params.push(classIdParam);
        }
        if (examNameParam) {
          sql += ` AND r.exam_name = ?`;
          params.push(examNameParam);
        }
        sql += ` ORDER BY c.sort_order ASC, c.section ASC, s.roll_number ASC, r.updated_at DESC`;
        const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: 'Examination Results Statement',
          subtitle: examNameParam ? `Examination: ${examNameParam}` : 'Consolidated School Examination Results',
          generatedBy,
          landscape: true,
          summaryLine: `Total Published Results: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Class', key: 'cls', width: 70 },
            { header: 'Roll', key: 'roll', width: 34, align: 'center' },
            { header: 'Adm. No.', key: 'adm', width: 82 },
            { header: 'Student Name', key: 'name', width: 132 },
            { header: 'Examination', key: 'exam', width: 120 },
            { header: 'Obtained / Max', key: 'marks', width: 78, align: 'center' },
            { header: '%', key: 'pct', width: 52, align: 'center' },
            { header: 'Grade', key: 'grade', width: 44, align: 'center' },
            { header: 'Status', key: 'status', width: 52, align: 'center' },
          ],
          rows: rows.map((r, i) => ({
            sr: i + 1,
            cls: `${r.class_name} - ${r.section}`,
            roll: String(r.roll_number),
            adm: String(r.admission_number || r.student_code),
            name: String(r.student_name),
            exam: String(r.exam_name),
            marks: `${r.total_obtained} / ${r.total_max}`,
            pct: `${r.percentage}%`,
            grade: String(r.grade),
            status: String(r.status),
          })),
        });
        sendPdf(pdfBuf, `SBR_Exam_Results_${new Date().toISOString().slice(0, 10)}.pdf`);
        return;
      }

      // ---- 10: OFFICIAL MARKS CARD ----
      if (reportType === 'marks-card') {
        if (!user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        let resultRow: Record<string, unknown> | undefined;
        if (resultIdParam) {
          resultRow = db
            .prepare(
              `SELECT r.*, s.student_code, s.admission_number, s.full_name AS student_name,
                      s.father_name, s.guardian_name, s.roll_number, s.dob, s.photo_url,
                      c.name AS class_name, c.section
               FROM results r
               JOIN students s ON s.id = r.student_id
               JOIN classes c ON c.id = r.class_id
               WHERE r.id = ?`
            )
            .get(resultIdParam) as Record<string, unknown> | undefined;
        } else if (studentIdParam || user.role === 'student') {
          const sid = user.role === 'student' ? user.id : studentIdParam;
          resultRow = db
            .prepare(
              `SELECT r.*, s.student_code, s.admission_number, s.full_name AS student_name,
                      s.father_name, s.guardian_name, s.roll_number, s.dob, s.photo_url,
                      c.name AS class_name, c.section
               FROM results r
               JOIN students s ON s.id = r.student_id
               JOIN classes c ON c.id = r.class_id
               WHERE r.student_id = ?
               ORDER BY r.updated_at DESC LIMIT 1`
            )
            .get(sid) as Record<string, unknown> | undefined;
        }

        if (!resultRow) {
          res.status(404).json({ error: 'Marks card record not found.' });
          return;
        }
        if (user.role === 'student' && Number(resultRow.student_id) !== user.id) {
          res.status(403).json({ error: 'Students can only download their own Marks Card.' });
          return;
        }
        if (user.role === 'teacher' && !teacherCanManageClass(user, Number(resultRow.class_id))) {
          res.status(403).json({ error: 'Not authorized for this class.' });
          return;
        }

        const subjects = parseJsonArray<{ subject: string; maxMarks: number; obtainedMarks: number }>(
          String(resultRow.subjects_json || '[]')
        );

        const pdfBuf = await generateMarksCardPdf({
          examName: String(resultRow.exam_name),
          academicYear: String(resultRow.academic_year),
          studentName: String(resultRow.student_name),
          admissionNumber: String(resultRow.admission_number || resultRow.student_code),
          studentCode: String(resultRow.student_code),
          fatherName: String(resultRow.father_name || resultRow.guardian_name || '—'),
          className: String(resultRow.class_name),
          section: String(resultRow.section),
          rollNumber: String(resultRow.roll_number),
          dob: String(resultRow.dob || '—'),
          photoUrl: String(resultRow.photo_url || ''),
          subjects,
          totalMax: Number(resultRow.total_max),
          totalObtained: Number(resultRow.total_obtained),
          percentage: Number(resultRow.percentage),
          grade: String(resultRow.grade),
          status: String(resultRow.status),
          remarks: String(resultRow.remarks || ''),
          publishedBy: String(resultRow.published_by || 'Examination Cell'),
          generatedBy,
          signatureContext: {
            classId: Number(resultRow.class_id) || null,
          },
        });
        sendPdf(
          pdfBuf,
          `SBR_MarksCard_${resultRow.admission_number || resultRow.student_code}_${resultRow.exam_name}.pdf`
        );
        return;
      }

      // ---- 11: CLASS-WISE TIMETABLE ----
      if (reportType === 'class-timetable') {
        let targetClassId = user?.role === 'student' ? user.classId || null : classIdParam;
        if (!targetClassId) {
          const first = db
            .prepare(`SELECT id FROM classes ORDER BY sort_order ASC, name ASC LIMIT 1`)
            .get() as { id: number } | undefined;
          targetClassId = first?.id || null;
        }
        if (!targetClassId) {
          res.status(404).json({ error: 'No class selected for timetable.' });
          return;
        }

        const cls = db
          .prepare(`SELECT name, section, academic_year FROM classes WHERE id = ?`)
          .get(targetClassId) as { name: string; section: string; academic_year: string } | undefined;

        const slots = db
          .prepare(
            `SELECT day_of_week, period_number, start_time, end_time, subject, teacher_name, is_break
             FROM timetables
             WHERE class_id = ?
             ORDER BY
               CASE day_of_week
                 WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
                 WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6
               END,
               period_number ASC`
          )
          .all(targetClassId) as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: 'Class-Wise Weekly Timetable',
          subtitle: cls
            ? `${cls.name} - Section ${cls.section} · Academic Year ${cls.academic_year}`
            : 'Weekly Class Timetable',
          generatedBy,
          columns: [
            { header: 'Day', key: 'day', width: 78 },
            { header: 'Period', key: 'period', width: 52, align: 'center' },
            { header: 'Timing', key: 'time', width: 92, align: 'center' },
            { header: 'Subject / Activity', key: 'subject', width: 165 },
            { header: 'Faculty Name', key: 'teacher', width: 155 },
          ],
          rows: slots.map((s) => ({
            day: String(s.day_of_week),
            period: s.is_break ? 'Break' : `P-${s.period_number}`,
            time: `${s.start_time} – ${s.end_time}`,
            subject: String(s.subject),
            teacher: s.is_break ? '—' : String(s.teacher_name || '—'),
          })),
        });
        sendPdf(pdfBuf, `SBR_Timetable_${cls ? `${cls.name}_${cls.section}` : targetClassId}.pdf`);
        return;
      }

      // ---- 12: EXAMINATION TIMETABLE ----
      if (reportType === 'exam-timetable') {
        let sql = `
          SELECT e.*, c.name AS class_name, c.section
          FROM examinations e
          JOIN classes c ON c.id = e.class_id
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (user?.role === 'student') {
          sql += ` AND e.class_id = ?`;
          params.push(user.classId);
        } else if (classIdParam) {
          sql += ` AND e.class_id = ?`;
          params.push(classIdParam);
        }
        if (examNameParam) {
          sql += ` AND e.exam_name = ?`;
          params.push(examNameParam);
        }
        sql += ` ORDER BY e.exam_date ASC, e.start_time ASC, c.sort_order ASC`;
        const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: 'Official Examination Timetable',
          subtitle: examNameParam || 'Scheduled School Examinations · Academic Year 2026-2027',
          generatedBy,
          summaryLine: `Total Papers Scheduled: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Examination', key: 'exam', width: 118 },
            { header: 'Class', key: 'cls', width: 68 },
            { header: 'Subject', key: 'subj', width: 102 },
            { header: 'Date', key: 'date', width: 72, align: 'center' },
            { header: 'Timing', key: 'time', width: 82, align: 'center' },
            { header: 'Max Marks', key: 'max', width: 52, align: 'center' },
            { header: 'Hall / Room', key: 'room', width: 72 },
          ],
          rows: rows.map((r, i) => ({
            sr: i + 1,
            exam: String(r.exam_name),
            cls: `${r.class_name} - ${r.section}`,
            subj: String(r.subject),
            date: String(r.exam_date),
            time: `${r.start_time} – ${r.end_time}`,
            max: Number(r.max_marks),
            room: String(r.room_no || '—'),
          })),
        });
        sendPdf(pdfBuf, `SBR_Exam_Timetable_${new Date().toISOString().slice(0, 10)}.pdf`);
        return;
      }

      // ---- 14: NON-TEACHING STAFF DETAILS ----
      if (reportType === 'non-teaching-staff') {
        if (!user || user.role !== 'admin') {
          res.status(403).json({ error: 'Only administrators can export non-teaching staff records.' });
          return;
        }
        if (staffIdParam) {
          const st = db
            .prepare(`SELECT * FROM non_teaching_staff WHERE id = ?`)
            .get(staffIdParam) as Record<string, unknown> | undefined;
          if (!st) {
            res.status(404).json({ error: 'Non-teaching staff member not found.' });
            return;
          }
          const pdfBuf = await generateProfilePdf({
            title: 'Non-Teaching Staff Profile',
            subtitle: `Staff ID: ${st.staff_code} · ${st.designation}`,
            generatedBy,
            photoUrl: String(st.photo_url || ''),
            sections: [
              {
                heading: 'Staff Details',
                fields: [
                  { label: 'Staff ID', value: String(st.staff_code) },
                  { label: 'Full Name', value: String(st.full_name) },
                  { label: 'Designation', value: String(st.designation) },
                  { label: 'Gender', value: String(st.gender || '—') },
                  { label: 'Date of Birth', value: String(st.dob || '—') },
                  { label: 'Contact Number', value: String(st.contact_number || '—') },
                  { label: 'Date of Joining', value: String(st.date_of_joining || '—') },
                  { label: 'Employment Status', value: String(st.employment_status) },
                  { label: 'Residential Address', value: String(st.address || '—') },
                ],
              },
            ],
            signatureBlocks: ['Staff Signature', 'Headmaster'],
            signatureContext: {},
          });
          sendPdf(pdfBuf, `SBR_NonTeaching_Staff_${st.staff_code}.pdf`);
          return;
        }

        const staffRows = db
          .prepare(`SELECT * FROM non_teaching_staff ORDER BY staff_code ASC`)
          .all() as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: 'Non-Teaching Staff Directory',
          subtitle: 'Sharnbasva Residential Public School, Shorapur',
          generatedBy,
          landscape: true,
          summaryLine: `Total Non-Teaching Staff: ${staffRows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Staff ID', key: 'code', width: 78 },
            { header: 'Staff Name', key: 'name', width: 128 },
            { header: 'Designation', key: 'desig', width: 102 },
            { header: 'Gender', key: 'gender', width: 54 },
            { header: 'DOB', key: 'dob', width: 66 },
            { header: 'Contact', key: 'phone', width: 85 },
            { header: 'Date of Joining', key: 'doj', width: 72 },
            { header: 'Status', key: 'status', width: 62, align: 'center' },
          ],
          rows: staffRows.map((s, i) => ({
            sr: i + 1,
            code: String(s.staff_code),
            name: String(s.full_name),
            desig: String(s.designation),
            gender: String(s.gender || '—'),
            dob: String(s.dob || '—'),
            phone: String(s.contact_number || '—'),
            doj: String(s.date_of_joining || '—'),
            status: String(s.employment_status),
          })),
        });
        sendPdf(pdfBuf, `SBR_NonTeaching_Staff_List_${new Date().toISOString().slice(0, 10)}.pdf`);
        return;
      }

      // ---- 15: NON-TEACHING STAFF ATTENDANCE REPORTS ----
      if (reportType === 'non-teaching-attendance') {
        if (!user || user.role !== 'admin') {
          res.status(403).json({ error: 'Only administrators can export non-teaching staff attendance.' });
          return;
        }
        const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : new Date().toISOString().slice(0, 7);
        const targetDate = isIsoDate(dateParam) ? dateParam : new Date().toISOString().slice(0, 10);

        if (subtype === 'daily' || subtype === 'individual') {
          let sql = `
            SELECT na.date, s.staff_code, s.full_name, s.designation, na.status, na.remarks
            FROM non_teaching_attendance na
            JOIN non_teaching_staff s ON s.id = na.staff_id
            WHERE 1=1
          `;
          const params: unknown[] = [];
          if (subtype === 'individual' && staffIdParam) {
            sql += ` AND na.staff_id = ?`;
            params.push(staffIdParam);
            if (isIsoDate(fromParam) && isIsoDate(toParam)) {
              sql += ` AND na.date >= ? AND na.date <= ?`;
              params.push(fromParam, toParam);
            } else if (/^\d{4}-\d{2}$/.test(monthParam)) {
              sql += ` AND substr(na.date, 1, 7) = ?`;
              params.push(monthParam);
            }
          } else {
            sql += ` AND na.date = ?`;
            params.push(targetDate);
          }
          sql += ` ORDER BY na.date DESC, s.staff_code ASC`;
          const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

          const pdfBuf = await generateTablePdf({
            title:
              subtype === 'individual'
                ? 'Individual Non-Teaching Staff Attendance Report'
                : 'Daily Non-Teaching Staff Attendance Register',
            subtitle: subtype === 'daily' ? `Date: ${targetDate}` : `Period: ${month}`,
            generatedBy,
            summaryLine: `Total Entries: ${rows.length}`,
            columns: [
              { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
              { header: 'Date', key: 'date', width: 78 },
              { header: 'Staff ID', key: 'code', width: 82 },
              { header: 'Staff Name', key: 'name', width: 140 },
              { header: 'Designation', key: 'desig', width: 105 },
              { header: 'Status', key: 'status', width: 65, align: 'center' },
              { header: 'Remarks', key: 'remarks', width: 100 },
            ],
            rows: rows.map((r, i) => ({
              sr: i + 1,
              date: String(r.date),
              code: String(r.staff_code),
              name: String(r.full_name),
              desig: String(r.designation),
              status: String(r.status),
              remarks: String(r.remarks || '—'),
            })),
          });
          sendPdf(pdfBuf, `SBR_NonTeaching_Attendance_${subtype}_${targetDate}.pdf`);
          return;
        }

        // Monthly / Staff-wise summary
        let joinFilter = `AND substr(na.date, 1, 7) = ?`;
        const params: unknown[] = [month];
        let subtitle = `Month: ${month}`;
        if (isIsoDate(fromParam) && isIsoDate(toParam)) {
          joinFilter = `AND na.date >= ? AND na.date <= ?`;
          params.length = 0;
          params.push(fromParam, toParam);
          subtitle = `Period: ${fromParam} to ${toParam}`;
        }

        const rows = db
          .prepare(
            `SELECT s.staff_code, s.full_name, s.designation,
                    COUNT(na.id) AS total_days,
                    SUM(CASE WHEN na.status = 'Present' THEN 1 ELSE 0 END) AS present_days,
                    SUM(CASE WHEN na.status = 'Half Day' THEN 1 ELSE 0 END) AS half_days,
                    SUM(CASE WHEN na.status = 'Absent' THEN 1 ELSE 0 END) AS absent_days,
                    SUM(CASE WHEN na.status = 'Leave' THEN 1 ELSE 0 END) AS leave_days
             FROM non_teaching_staff s
             LEFT JOIN non_teaching_attendance na ON na.staff_id = s.id ${joinFilter}
             GROUP BY s.id
             ORDER BY s.staff_code ASC`
          )
          .all(...params) as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: 'Non-Teaching Staff Attendance Report',
          subtitle,
          generatedBy,
          summaryLine: `Total Staff: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Staff ID', key: 'code', width: 78 },
            { header: 'Staff Name', key: 'name', width: 135 },
            { header: 'Designation', key: 'desig', width: 105 },
            { header: 'Present', key: 'p', width: 44, align: 'center' },
            { header: 'Half Day', key: 'h', width: 48, align: 'center' },
            { header: 'Absent', key: 'a', width: 44, align: 'center' },
            { header: 'Leave', key: 'l', width: 42, align: 'center' },
            { header: 'Attendance %', key: 'pct', width: 64, align: 'center' },
          ],
          rows: rows.map((r, i) => {
            const total = Number(r.total_days || 0);
            const p = Number(r.present_days || 0);
            const h = Number(r.half_days || 0);
            return {
              sr: i + 1,
              code: String(r.staff_code),
              name: String(r.full_name),
              desig: String(r.designation),
              p,
              h,
              a: Number(r.absent_days || 0),
              l: Number(r.leave_days || 0),
              pct: total > 0 ? `${(((p + h * 0.5) / total) * 100).toFixed(1)}%` : '0.0%',
            };
          }),
        });
        sendPdf(pdfBuf, `SBR_NonTeaching_Attendance_${month}.pdf`);
        return;
      }

      // ---- 16: WORK ASSIGNED REPORTS ----
      if (reportType === 'work-assigned') {
        if (!user || user.role !== 'admin') {
          res.status(403).json({ error: 'Only administrators can export work assignment reports.' });
          return;
        }
        let sql = `
          SELECT w.*, s.staff_code, s.full_name AS staff_name, s.designation AS staff_designation
          FROM work_assignments w
          JOIN non_teaching_staff s ON s.id = w.staff_id
          WHERE 1=1
        `;
        const params: unknown[] = [];
        if (staffIdParam) {
          sql += ` AND w.staff_id = ?`;
          params.push(staffIdParam);
        }
        if (statusParam && statusParam !== 'All') {
          sql += ` AND w.work_status = ?`;
          params.push(statusParam);
        }
        if (isIsoDate(fromParam) && isIsoDate(toParam)) {
          sql += ` AND w.date_assigned >= ? AND w.date_assigned <= ?`;
          params.push(fromParam, toParam);
        }
        sql += ` ORDER BY w.date_assigned DESC, w.id DESC`;
        const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

        const pdfBuf = await generateTablePdf({
          title: 'Non-Teaching Staff Work Assignment Report',
          subtitle: statusParam && statusParam !== 'All' ? `Status Filter: ${statusParam}` : 'All Assigned Tasks & Duties',
          generatedBy,
          landscape: true,
          summaryLine: `Total Work Assignments: ${rows.length}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 26, align: 'center' },
            { header: 'Staff Name', key: 'staff', width: 112 },
            { header: 'Designation', key: 'desig', width: 85 },
            { header: 'Work Assigned', key: 'work', width: 185 },
            { header: 'Assigned On', key: 'date', width: 66, align: 'center' },
            { header: 'Deadline', key: 'deadline', width: 66, align: 'center' },
            { header: 'Assigned By', key: 'by', width: 88 },
            { header: 'Status', key: 'status', width: 62, align: 'center' },
            { header: 'Remarks', key: 'remarks', width: 95 },
          ],
          rows: rows.map((r, i) => ({
            sr: i + 1,
            staff: `${r.staff_name} (${r.staff_code})`,
            desig: String(r.staff_designation),
            work: String(r.work_assigned),
            date: String(r.date_assigned),
            deadline: String(r.deadline || '—'),
            by: String(r.assigned_by || '—'),
            status: String(r.work_status),
            remarks: String(r.remarks || '—'),
          })),
        });
        sendPdf(pdfBuf, `SBR_Work_Assigned_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
        return;
      }

      res.status(404).json({ error: `Unknown report type: "${reportType}".` });
    } catch (err) {
      console.error('PDF generation error:', err);
      res.status(500).json({ error: 'Unable to generate PDF document at this time.' });
    }
  });
}
