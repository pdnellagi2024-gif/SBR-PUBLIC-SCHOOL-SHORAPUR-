import type { Express, NextFunction, Request, Response } from 'express';
import type multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import { db, UPLOAD_LEAVE_DOCS_DIR } from './database.ts';
import {
  cleanString,
  detectImageMime,
  isIsoDate,
  isValidPdfBuffer,
  resolveConfinedPath,
  sanitizeFilenameDisplay,
} from './security.ts';
import { generateProfilePdf, generateTablePdf } from './reportPdfGenerator.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

interface LeaveRouteHelpers {
  requireAuth: (roles?: UserRole[]) => (req: AuthedRequest, res: Response, next: NextFunction) => void;
  uploadMemory: multer.Multer;
}

export const LEAVE_TYPES = [
  'Casual Leave (CL)',
  'Sick Leave (SL)',
  'Earned Leave (EL)',
  'Medical Leave',
  'Maternity Leave',
  'Emergency Leave',
  'Unpaid Leave (LWP)',
  'Other',
] as const;

function calculateInclusiveDays(fromDate: string, toDate: string): number {
  const from = new Date(`${fromDate}T00:00:00Z`);
  const to = new Date(`${toDate}T00:00:00Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 0;
  const diffMs = to.getTime() - from.getTime();
  if (diffMs < 0) return 0;
  return Math.floor(diffMs / 86400000) + 1;
}

function resolveStaffRecord(
  staffType: 'teaching' | 'non_teaching',
  staffId: number
): {
  staff_code: string;
  staff_name: string;
  designation: string;
  department: string;
} | null {
  if (staffType === 'teaching') {
    const row = db
      .prepare(`SELECT teacher_code, full_name, designation, department FROM teachers WHERE id = ?`)
      .get(staffId) as
      | { teacher_code: string; full_name: string; designation: string; department: string }
      | undefined;
    if (!row) return null;
    return {
      staff_code: row.teacher_code,
      staff_name: row.full_name,
      designation: row.designation || 'Assistant Teacher',
      department: row.department || 'Teaching Staff',
    };
  }
  const row = db
    .prepare(`SELECT staff_code, full_name, designation FROM non_teaching_staff WHERE id = ?`)
    .get(staffId) as { staff_code: string; full_name: string; designation: string } | undefined;
  if (!row) return null;
  return {
    staff_code: row.staff_code,
    staff_name: row.full_name,
    designation: row.designation || 'Office Staff',
    department: 'Non-Teaching Staff',
  };
}

function logLeaveAudit(
  leaveId: number,
  action: string,
  actor: AuthUser,
  previousStatus: string,
  newStatus: string,
  details: string
): void {
  db.prepare(
    `INSERT INTO staff_leave_audit (leave_id, action, actor_name, actor_role, previous_status, new_status, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(leaveId, action, actor.name, actor.role, previousStatus, newStatus, details);
}

function findOverlappingLeave(
  staffType: string,
  staffId: number,
  fromDate: string,
  toDate: string,
  excludeId?: number
): { id: number; from_date: string; to_date: string; status: string } | undefined {
  let sql = `
    SELECT id, from_date, to_date, status
    FROM staff_leaves
    WHERE staff_type = ?
      AND staff_id = ?
      AND status IN ('Pending', 'Approved')
      AND from_date <= ?
      AND to_date >= ?
  `;
  const params: unknown[] = [staffType, staffId, toDate, fromDate];
  if (excludeId) {
    sql += ` AND id != ?`;
    params.push(excludeId);
  }
  sql += ` LIMIT 1`;
  return db.prepare(sql).get(...params) as
    | { id: number; from_date: string; to_date: string; status: string }
    | undefined;
}

export function registerLeaveRoutes(app: Express, helpers: LeaveRouteHelpers): void {
  const { requireAuth, uploadMemory } = helpers;

  // ============================================================================
  // UNIFIED STAFF DIRECTORY FOR LEAVE MODULE (Admin: all staff; Teacher: self)
  // ============================================================================
  app.get('/api/staff-leaves/staff-directory', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role === 'teacher') {
      const t = db
        .prepare(`SELECT id, teacher_code, full_name, designation, department FROM teachers WHERE id = ?`)
        .get(user.id) as
        | { id: number; teacher_code: string; full_name: string; designation: string; department: string }
        | undefined;
      res.json({
        staff: t
          ? [
              {
                staff_type: 'teaching',
                staff_id: t.id,
                staff_code: t.teacher_code,
                staff_name: t.full_name,
                designation: t.designation || 'Assistant Teacher',
                department: t.department || 'Teaching Staff',
              },
            ]
          : [],
      });
      return;
    }

    const teachers = db
      .prepare(`SELECT id, teacher_code, full_name, designation, department FROM teachers ORDER BY teacher_code ASC`)
      .all() as Array<{
      id: number;
      teacher_code: string;
      full_name: string;
      designation: string;
      department: string;
    }>;

    const nonTeaching = db
      .prepare(`SELECT id, staff_code, full_name, designation FROM non_teaching_staff ORDER BY staff_code ASC`)
      .all() as Array<{
      id: number;
      staff_code: string;
      full_name: string;
      designation: string;
    }>;

    const staff = [
      ...teachers.map((t) => ({
        staff_type: 'teaching' as const,
        staff_id: t.id,
        staff_code: t.teacher_code,
        staff_name: t.full_name,
        designation: t.designation || 'Assistant Teacher',
        department: t.department || 'Teaching Staff',
      })),
      ...nonTeaching.map((s) => ({
        staff_type: 'non_teaching' as const,
        staff_id: s.id,
        staff_code: s.staff_code,
        staff_name: s.full_name,
        designation: s.designation || 'Office Staff',
        department: 'Non-Teaching Staff',
      })),
    ];

    res.json({ staff });
  });

  // ============================================================================
  // STAFF LEAVE DASHBOARD
  // ============================================================================
  app.get('/api/staff-leaves/dashboard', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const today = new Date().toISOString().slice(0, 10);
    const currentMonth = today.slice(0, 7);

    if (user.role === 'teacher') {
      const ownCounts = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending,
                  SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved,
                  SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected
           FROM staff_leaves
           WHERE staff_type = 'teaching' AND staff_id = ?`
        )
        .get(user.id) as {
        total: number;
        pending: number | null;
        approved: number | null;
        rejected: number | null;
      };
      const approvedThisMonth = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM staff_leaves
             WHERE staff_type = 'teaching' AND staff_id = ?
               AND status = 'Approved'
               AND (substr(from_date, 1, 7) = ? OR substr(to_date, 1, 7) = ?)`
          )
          .get(user.id, currentMonth, currentMonth) as { c: number }
      ).c;

      const onLeaveToday = db
        .prepare(
          `SELECT * FROM staff_leaves
           WHERE staff_type = 'teaching' AND staff_id = ?
             AND status = 'Approved' AND from_date <= ? AND to_date >= ?`
        )
        .all(user.id, today, today);

      res.json({
        totalStaff: 1,
        staffOnLeaveTodayCount: onLeaveToday.length,
        pendingApplications: ownCounts.pending || 0,
        approvedLeavesThisMonth: approvedThisMonth,
        rejectedApplications: ownCounts.rejected || 0,
        staffOnLeaveToday: onLeaveToday,
      });
      return;
    }

    const totalTeachers = (db.prepare(`SELECT COUNT(*) AS c FROM teachers`).get() as { c: number }).c;
    const totalNonTeaching = (
      db.prepare(`SELECT COUNT(*) AS c FROM non_teaching_staff`).get() as { c: number }
    ).c;

    const pendingApplications = (
      db.prepare(`SELECT COUNT(*) AS c FROM staff_leaves WHERE status = 'Pending'`).get() as {
        c: number;
      }
    ).c;

    const approvedLeavesThisMonth = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM staff_leaves
           WHERE status = 'Approved'
             AND (substr(from_date, 1, 7) = ? OR substr(to_date, 1, 7) = ?)`
        )
        .get(currentMonth, currentMonth) as { c: number }
    ).c;

    const rejectedApplications = (
      db.prepare(`SELECT COUNT(*) AS c FROM staff_leaves WHERE status = 'Rejected'`).get() as {
        c: number;
      }
    ).c;

    const staffOnLeaveToday = db
      .prepare(
        `SELECT * FROM staff_leaves
         WHERE status = 'Approved' AND from_date <= ? AND to_date >= ?
         ORDER BY staff_type ASC, staff_name ASC`
      )
      .all(today, today);

    res.json({
      totalStaff: totalTeachers + totalNonTeaching,
      totalTeachers,
      totalNonTeaching,
      staffOnLeaveTodayCount: staffOnLeaveToday.length,
      pendingApplications,
      approvedLeavesThisMonth,
      rejectedApplications,
      staffOnLeaveToday,
    });
  });

  // ============================================================================
  // SUPPORTING DOCUMENT UPLOAD & AUTHENTICATED DOWNLOAD
  // ============================================================================
  app.post(
    '/api/staff-leaves/upload-doc',
    requireAuth(['admin', 'teacher']),
    uploadMemory.single('document'),
    (req: AuthedRequest, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please select a PDF or image file (max 5 MB).' });
        return;
      }
      if (req.file.buffer.length > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'Supporting document must be smaller than 5 MB.' });
        return;
      }
      let ext = '';
      if (isValidPdfBuffer(req.file.buffer)) {
        ext = '.pdf';
      } else {
        const img = detectImageMime(req.file.buffer);
        if (img) ext = img.ext;
      }
      if (!ext) {
        res.status(400).json({ error: 'Only valid PDF, JPEG, PNG, or WebP documents are allowed.' });
        return;
      }
      const filename = `leave_doc_${crypto.randomUUID()}${ext}`;
      const targetPath = resolveConfinedPath(UPLOAD_LEAVE_DOCS_DIR, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }
      fs.writeFileSync(targetPath, req.file.buffer);
      res.status(201).json({
        filename,
        originalName: sanitizeFilenameDisplay(req.file.originalname || `document${ext}`),
      });
    }
  );

  app.get('/api/files/leave-docs/:filename', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const filename = cleanString(req.params.filename, 140);
    if (user.role === 'teacher') {
      const owns = db
        .prepare(
          `SELECT id FROM staff_leaves WHERE supporting_doc_filename = ? AND staff_type = 'teaching' AND staff_id = ? LIMIT 1`
        )
        .get(filename, user.id);
      if (!owns) {
        res.status(403).json({ error: 'You are not authorized to access this supporting document.' });
        return;
      }
    }
    const targetPath = resolveConfinedPath(UPLOAD_LEAVE_DOCS_DIR, filename);
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Supporting document not found.' });
      return;
    }
    res.sendFile(targetPath);
  });

  // ============================================================================
  // LEAVE REGISTER & LISTING (Admin: full register; Teacher: own only)
  // ============================================================================
  app.get('/api/staff-leaves', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const search = cleanString(req.query.search, 80).toLowerCase();
    const designation = cleanString(req.query.designation, 80);
    const staffType = cleanString(req.query.staff_type, 20);
    const leaveType = cleanString(req.query.leave_type, 60);
    const status = cleanString(req.query.status, 20);
    const month = cleanString(req.query.month, 7);
    const year = cleanString(req.query.year, 4);
    const date = cleanString(req.query.date, 10);
    const staffIdParam = req.query.staff_id ? Number(req.query.staff_id) : null;

    let sql = `SELECT * FROM staff_leaves WHERE 1=1`;
    const params: unknown[] = [];

    if (user.role === 'teacher') {
      sql += ` AND staff_type = 'teaching' AND staff_id = ?`;
      params.push(user.id);
    } else {
      if (staffType === 'teaching' || staffType === 'non_teaching') {
        sql += ` AND staff_type = ?`;
        params.push(staffType);
      }
      if (staffIdParam) {
        sql += ` AND staff_id = ?`;
        params.push(staffIdParam);
      }
      if (search) {
        sql += ` AND (LOWER(staff_name) LIKE ? OR LOWER(staff_code) LIKE ? OR LOWER(designation) LIKE ? OR LOWER(reason) LIKE ?)`;
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }
      if (designation && designation !== 'All') {
        sql += ` AND designation = ?`;
        params.push(designation);
      }
    }

    if (leaveType && leaveType !== 'All') {
      sql += ` AND leave_type = ?`;
      params.push(leaveType);
    }
    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (isIsoDate(date)) {
      sql += ` AND from_date <= ? AND to_date >= ?`;
      params.push(date, date);
    } else if (/^\d{4}-\d{2}$/.test(month)) {
      sql += ` AND (substr(from_date, 1, 7) = ? OR substr(to_date, 1, 7) = ?)`;
      params.push(month, month);
    } else if (/^\d{4}$/.test(year)) {
      sql += ` AND (substr(from_date, 1, 4) = ? OR substr(to_date, 1, 4) = ?)`;
      params.push(year, year);
    }

    sql += ` ORDER BY application_date DESC, id DESC`;
    const leaves = db.prepare(sql).all(...params);
    res.json({ leaves });
  });

  // ============================================================================
  // INDIVIDUAL STAFF LEAVE HISTORY
  // ============================================================================
  app.get(
    '/api/staff-leaves/history/:staffType/:staffId',
    requireAuth(['admin', 'teacher']),
    (req: AuthedRequest, res) => {
      const user = req.user!;
      const staffType = req.params.staffType === 'non_teaching' ? 'non_teaching' : 'teaching';
      const staffId = Number(req.params.staffId);

      if (!staffId) {
        res.status(400).json({ error: 'Valid staff ID is required.' });
        return;
      }
      if (user.role === 'teacher' && (staffType !== 'teaching' || user.id !== staffId)) {
        res.status(403).json({ error: 'You can only view your own leave history.' });
        return;
      }

      const staff = resolveStaffRecord(staffType, staffId);
      if (!staff) {
        res.status(404).json({ error: 'Staff member not found.' });
        return;
      }

      const leaves = db
        .prepare(
          `SELECT * FROM staff_leaves
           WHERE staff_type = ? AND staff_id = ?
           ORDER BY from_date DESC, id DESC`
        )
        .all(staffType, staffId) as Array<Record<string, unknown>>;

      const summary = {
        total_applications: leaves.length,
        approved_leaves: leaves.filter((l) => l.status === 'Approved').length,
        approved_days: leaves
          .filter((l) => l.status === 'Approved')
          .reduce((sum, l) => sum + Number(l.total_days || 0), 0),
        rejected_leaves: leaves.filter((l) => l.status === 'Rejected').length,
        pending_leaves: leaves.filter((l) => l.status === 'Pending').length,
        cancelled_leaves: leaves.filter((l) => l.status === 'Cancelled').length,
      };

      res.json({ staff: { ...staff, staff_type: staffType, staff_id: staffId }, summary, leaves });
    }
  );

  // ============================================================================
  // SINGLE LEAVE APPLICATION DETAILS + AUDIT TRAIL
  // ============================================================================
  app.get('/api/staff-leaves/:id', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const leave = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!leave) {
      res.status(404).json({ error: 'Leave application not found.' });
      return;
    }
    if (
      user.role === 'teacher' &&
      (leave.staff_type !== 'teaching' || Number(leave.staff_id) !== user.id)
    ) {
      res.status(403).json({ error: 'You are not authorized to view this leave application.' });
      return;
    }
    const audit = db
      .prepare(`SELECT * FROM staff_leave_audit WHERE leave_id = ? ORDER BY id DESC`)
      .all(id);
    res.json({ leave, audit });
  });

  // ============================================================================
  // SUBMIT STAFF LEAVE APPLICATION
  // ============================================================================
  app.post('/api/staff-leaves', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const b = req.body || {};

    let staffType: 'teaching' | 'non_teaching' =
      b.staff_type === 'non_teaching' ? 'non_teaching' : 'teaching';
    let staffId = Number(b.staff_id);

    // Strict server-side ownership: teachers can ONLY apply for themselves
    if (user.role === 'teacher') {
      staffType = 'teaching';
      staffId = user.id;
    }

    const staff = resolveStaffRecord(staffType, staffId);
    if (!staff) {
      res.status(404).json({ error: 'Selected staff member was not found in the school directory.' });
      return;
    }

    const leaveType = cleanString(b.leave_type, 60);
    const fromDate = cleanString(b.from_date, 10);
    const toDate = cleanString(b.to_date, 10);
    const reason = cleanString(b.reason, 1000);
    const department = cleanString(b.department, 80) || staff.department;
    const applicationDate = isIsoDate(cleanString(b.application_date, 10))
      ? cleanString(b.application_date, 10)
      : new Date().toISOString().slice(0, 10);
    const docFilename = cleanString(b.supporting_doc_filename, 140);
    const docOriginal = cleanString(b.supporting_doc_original_name, 160);

    if (!LEAVE_TYPES.includes(leaveType as (typeof LEAVE_TYPES)[number])) {
      res.status(400).json({ error: 'Please select a valid Leave Type.' });
      return;
    }
    if (!isIsoDate(fromDate) || !isIsoDate(toDate)) {
      res.status(400).json({ error: 'Valid Leave From Date and Leave To Date are required.' });
      return;
    }
    const totalDays = calculateInclusiveDays(fromDate, toDate);
    if (totalDays <= 0) {
      res.status(400).json({ error: 'Leave To Date must be on or after Leave From Date.' });
      return;
    }
    if (!reason) {
      res.status(400).json({ error: 'Please provide a reason for the leave application.' });
      return;
    }

    // Rule 4: Prevent accidental overlapping leave applications
    const overlap = findOverlappingLeave(staffType, staffId, fromDate, toDate);
    if (overlap) {
      res.status(409).json({
        error: `Overlapping leave application detected (${overlap.status}: ${overlap.from_date} to ${overlap.to_date}). Please adjust the dates.`,
      });
      return;
    }

    // Rule 5: Submitting leave NEVER automatically marks the staff member absent in attendance
    const insertRes = db
      .prepare(
        `INSERT INTO staff_leaves (
          staff_type, staff_id, staff_code, staff_name, designation, department,
          leave_type, from_date, to_date, total_days, reason, application_date,
          supporting_doc_filename, supporting_doc_original_name, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`
      )
      .run(
        staffType,
        staffId,
        staff.staff_code,
        staff.staff_name,
        staff.designation,
        department,
        leaveType,
        fromDate,
        toDate,
        totalDays,
        reason,
        applicationDate,
        docFilename,
        docOriginal
      );

    const newId = Number(insertRes.lastInsertRowid);
    logLeaveAudit(
      newId,
      'Submitted',
      user,
      '',
      'Pending',
      `${leaveType} (${fromDate} to ${toDate}, ${totalDays} day${totalDays === 1 ? '' : 's'})`
    );

    const created = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(newId);
    res.status(201).json({ id: newId, leave: created });
  });

  // ============================================================================
  // PRINCIPAL / ADMIN LEAVE APPROVAL & REJECTION
  // ============================================================================
  app.post('/api/staff-leaves/:id/decision', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const decision = cleanString(req.body?.decision, 20);
    const approvalRemarks = cleanString(req.body?.approval_remarks, 600);
    const approvalDate = isIsoDate(cleanString(req.body?.approval_date, 10))
      ? cleanString(req.body?.approval_date, 10)
      : new Date().toISOString().slice(0, 10);

    if (decision !== 'Approved' && decision !== 'Rejected') {
      res.status(400).json({ error: 'Decision must be either Approved or Rejected.' });
      return;
    }

    const existing = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Leave application not found.' });
      return;
    }

    if (decision === 'Approved') {
      const overlap = findOverlappingLeave(
        String(existing.staff_type),
        Number(existing.staff_id),
        String(existing.from_date),
        String(existing.to_date),
        id
      );
      if (overlap && overlap.status === 'Approved') {
        res.status(409).json({
          error: `Cannot approve because an overlapping approved leave already exists (${overlap.from_date} to ${overlap.to_date}).`,
        });
        return;
      }
    }

    const prevStatus = String(existing.status);
    db.prepare(
      `UPDATE staff_leaves SET
        status = ?,
        approved_by = ?,
        approval_date = ?,
        approval_remarks = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(decision, user.name, approvalDate, approvalRemarks, id);

    logLeaveAudit(
      id,
      decision,
      user,
      prevStatus,
      decision,
      approvalRemarks || `${decision} by ${user.name} on ${approvalDate}`
    );

    const updated = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(id);
    res.json({ success: true, leave: updated });
  });

  // ============================================================================
  // UPDATE / CORRECT LEAVE RECORD (Admin with Audit Trail) OR CANCEL OWN PENDING
  // ============================================================================
  app.put('/api/staff-leaves/:id', requireAuth(['admin', 'teacher']), (req: AuthedRequest, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const b = req.body || {};

    const existing = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Leave application not found.' });
      return;
    }

    // Teacher can ONLY cancel their own Pending application
    if (user.role === 'teacher') {
      if (existing.staff_type !== 'teaching' || Number(existing.staff_id) !== user.id) {
        res.status(403).json({ error: 'You can only modify your own leave applications.' });
        return;
      }
      if (b.status !== 'Cancelled' || existing.status !== 'Pending') {
        res.status(403).json({ error: 'Teachers can only cancel their own Pending leave applications.' });
        return;
      }
      db.prepare(
        `UPDATE staff_leaves SET status = 'Cancelled', updated_at = datetime('now') WHERE id = ?`
      ).run(id);
      logLeaveAudit(id, 'Cancelled', user, 'Pending', 'Cancelled', 'Cancelled by applicant');
      res.json({ success: true });
      return;
    }

    // Admin correction with mandatory audit trail
    const leaveType = b.leave_type ? cleanString(b.leave_type, 60) : String(existing.leave_type);
    const fromDate = b.from_date ? cleanString(b.from_date, 10) : String(existing.from_date);
    const toDate = b.to_date ? cleanString(b.to_date, 10) : String(existing.to_date);
    const reason = b.reason !== undefined ? cleanString(b.reason, 1000) : String(existing.reason);
    const status = b.status ? cleanString(b.status, 20) : String(existing.status);
    const approvalRemarks =
      b.approval_remarks !== undefined
        ? cleanString(b.approval_remarks, 600)
        : String(existing.approval_remarks || '');
    const auditNote = cleanString(b.audit_note, 300) || 'Record corrected by administrator';

    if (!isIsoDate(fromDate) || !isIsoDate(toDate)) {
      res.status(400).json({ error: 'Valid From Date and To Date are required.' });
      return;
    }
    const totalDays = calculateInclusiveDays(fromDate, toDate);
    if (totalDays <= 0) {
      res.status(400).json({ error: 'Leave To Date must be on or after Leave From Date.' });
      return;
    }
    if (!['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(status)) {
      res.status(400).json({ error: 'Invalid leave status.' });
      return;
    }

    if (status === 'Pending' || status === 'Approved') {
      const overlap = findOverlappingLeave(
        String(existing.staff_type),
        Number(existing.staff_id),
        fromDate,
        toDate,
        id
      );
      if (overlap) {
        res.status(409).json({
          error: `Dates overlap with another active leave (${overlap.from_date} to ${overlap.to_date}).`,
        });
        return;
      }
    }

    db.prepare(
      `UPDATE staff_leaves SET
        leave_type = ?, from_date = ?, to_date = ?, total_days = ?, reason = ?,
        status = ?, approval_remarks = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(leaveType, fromDate, toDate, totalDays, reason, status, approvalRemarks, id);

    logLeaveAudit(
      id,
      'Admin Correction',
      user,
      String(existing.status),
      status,
      `${auditNote} (${fromDate} to ${toDate}, ${totalDays}d)`
    );

    const updated = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(id);
    res.json({ success: true, leave: updated });
  });

  // ============================================================================
  // LEAVE POLICIES (Admin-Configurable — Never Invented)
  // ============================================================================
  app.get('/api/leave-policies', requireAuth(['admin', 'teacher']), (_req, res) => {
    const policies = db.prepare(`SELECT * FROM leave_policies ORDER BY id ASC`).all();
    res.json({ policies });
  });

  app.post('/api/leave-policies', requireAuth(['admin']), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const leaveType = cleanString(b.leave_type, 60);
    const maxDaysRaw = b.max_days_per_year;
    const maxDays =
      maxDaysRaw === '' || maxDaysRaw === null || maxDaysRaw === undefined
        ? null
        : Math.max(0, Number(maxDaysRaw));
    const requiresDocument = b.requires_document ? 1 : 0;
    const notes = cleanString(b.notes, 400);

    if (!leaveType) {
      res.status(400).json({ error: 'Leave type is required.' });
      return;
    }
    if (maxDays !== null && Number.isNaN(maxDays)) {
      res.status(400).json({ error: 'Annual limit must be a valid number or left blank.' });
      return;
    }

    db.prepare(
      `INSERT INTO leave_policies (leave_type, max_days_per_year, requires_document, notes, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(leave_type) DO UPDATE SET
         max_days_per_year = excluded.max_days_per_year,
         requires_document = excluded.requires_document,
         notes = excluded.notes,
         updated_by = excluded.updated_by,
         updated_at = datetime('now')`
    ).run(leaveType, maxDays, requiresDocument, notes, req.user!.name);

    const policies = db.prepare(`SELECT * FROM leave_policies ORDER BY id ASC`).all();
    res.json({ success: true, policies });
  });

  app.delete('/api/leave-policies/:id', requireAuth(['admin']), (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM leave_policies WHERE id = ?`).run(id);
    res.json({ success: true });
  });

  // ============================================================================
  // STAFF LEAVE PDF EXPORTS (ALL 7 LEAVE DOCUMENTS WITH OFFICIAL HEADER)
  // ============================================================================
  app.get('/api/reports/pdf/staff-leave/:docType', requireAuth(['admin', 'teacher']), async (req: AuthedRequest, res) => {
    try {
      const user = req.user!;
      const docType = cleanString(req.params.docType, 40);
      const generatedBy = `${user.name} (${user.role.toUpperCase()})`;

      const sendPdf = (buf: Buffer, filename: string) => {
        const safeName = sanitizeFilenameDisplay(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.send(buf);
      };

      // 1 & 2: Individual Leave Application / Approved Leave Order
      if (docType === 'application' || docType === 'order') {
        const leaveId = Number(req.query.leave_id);
        if (!leaveId) {
          res.status(400).json({ error: 'Please select a leave application.' });
          return;
        }
        const lv = db.prepare(`SELECT * FROM staff_leaves WHERE id = ?`).get(leaveId) as
          | Record<string, unknown>
          | undefined;
        if (!lv) {
          res.status(404).json({ error: 'Leave application not found.' });
          return;
        }
        if (user.role === 'teacher' && (lv.staff_type !== 'teaching' || Number(lv.staff_id) !== user.id)) {
          res.status(403).json({ error: 'You are not authorized to download this leave document.' });
          return;
        }
        if (docType === 'order' && lv.status !== 'Approved') {
          res.status(400).json({ error: 'An Approved Leave Order can only be generated for approved applications.' });
          return;
        }

        const isOrder = docType === 'order';
        const pdfBuf = await generateProfilePdf({
          title: isOrder ? 'Official Approved Leave Order' : 'Staff Leave Application Form',
          subtitle: `Application Ref #${lv.id} · Status: ${lv.status} · Staff ID: ${lv.staff_code}`,
          generatedBy,
          sections: [
            {
              heading: 'Staff Member Details',
              fields: [
                { label: 'Staff ID', value: String(lv.staff_code) },
                { label: 'Staff Name', value: String(lv.staff_name) },
                { label: 'Designation', value: String(lv.designation || '—') },
                { label: 'Department / Category', value: `${lv.department || '—'} (${lv.staff_type === 'teaching' ? 'Teaching' : 'Non-Teaching'})` },
              ],
            },
            {
              heading: 'Leave Particulars',
              fields: [
                { label: 'Leave Type', value: String(lv.leave_type) },
                { label: 'Application Date', value: String(lv.application_date) },
                { label: 'Leave From Date', value: String(lv.from_date) },
                { label: 'Leave To Date', value: String(lv.to_date) },
                { label: 'Total Number of Days', value: `${lv.total_days} Day(s)` },
                { label: 'Supporting Document', value: String(lv.supporting_doc_original_name || 'None attached') },
                { label: 'Reason for Leave', value: String(lv.reason) },
                { label: 'Current Status', value: String(lv.status) },
              ],
            },
            {
              heading: 'Principal / Administration Decision',
              fields: [
                { label: 'Approval Status', value: String(lv.status) },
                { label: 'Reviewed / Approved By', value: String(lv.approved_by || 'Pending Principal Review') },
                { label: 'Approval / Decision Date', value: String(lv.approval_date || '—') },
                { label: 'Approval Remarks', value: String(lv.approval_remarks || '—') },
              ],
            },
          ],
          signatureBlocks: isOrder
            ? ['Staff Signature', 'Coordinator', 'Headmaster']
            : ['Applicant Signature', 'Coordinator', 'Headmaster'],
          signatureContext: {
            applicantTeacherId: lv.staff_type === 'teaching' ? Number(lv.staff_id) : null,
          },
        });
        sendPdf(
          pdfBuf,
          `SBR_${isOrder ? 'Approved_Leave_Order' : 'Leave_Application'}_${lv.staff_code}_${lv.id}.pdf`
        );
        return;
      }

      // 3: Individual Staff Leave History Statement
      if (docType === 'history') {
        const staffType =
          user.role === 'teacher'
            ? 'teaching'
            : req.query.staff_type === 'non_teaching'
            ? 'non_teaching'
            : 'teaching';
        const staffId = user.role === 'teacher' ? user.id : Number(req.query.staff_id);
        if (!staffId) {
          res.status(400).json({ error: 'Please select a staff member for the leave history statement.' });
          return;
        }
        const staff = resolveStaffRecord(staffType, staffId);
        if (!staff) {
          res.status(404).json({ error: 'Staff member not found.' });
          return;
        }

        const leaves = db
          .prepare(
            `SELECT * FROM staff_leaves WHERE staff_type = ? AND staff_id = ? ORDER BY from_date DESC, id DESC`
          )
          .all(staffType, staffId) as Array<Record<string, unknown>>;

        const approvedCount = leaves.filter((l) => l.status === 'Approved').length;
        const approvedDays = leaves
          .filter((l) => l.status === 'Approved')
          .reduce((s, l) => s + Number(l.total_days || 0), 0);
        const pendingCount = leaves.filter((l) => l.status === 'Pending').length;
        const rejectedCount = leaves.filter((l) => l.status === 'Rejected').length;

        const pdfBuf = await generateTablePdf({
          title: 'Individual Staff Leave History Statement',
          subtitle: `${staff.staff_name} (${staff.staff_code}) · ${staff.designation} · ${staff.department}`,
          generatedBy,
          landscape: true,
          summaryLine: `Applications: ${leaves.length} | Approved: ${approvedCount} (${approvedDays} days) | Pending: ${pendingCount} | Rejected: ${rejectedCount}`,
          columns: [
            { header: 'Sr.', key: 'sr', width: 28, align: 'center' },
            { header: 'Applied On', key: 'appDate', width: 68 },
            { header: 'Leave Type', key: 'type', width: 105 },
            { header: 'From Date', key: 'from', width: 68 },
            { header: 'To Date', key: 'to', width: 68 },
            { header: 'Days', key: 'days', width: 38, align: 'center' },
            { header: 'Reason', key: 'reason', width: 170 },
            { header: 'Status', key: 'status', width: 62, align: 'center' },
            { header: 'Approval Remarks', key: 'remarks', width: 120 },
          ],
          rows: leaves.map((l, idx) => ({
            sr: idx + 1,
            appDate: String(l.application_date),
            type: String(l.leave_type),
            from: String(l.from_date),
            to: String(l.to_date),
            days: Number(l.total_days),
            reason: String(l.reason),
            status: String(l.status),
            remarks: String(l.approval_remarks || '—'),
          })),
        });
        sendPdf(pdfBuf, `SBR_Staff_Leave_History_${staff.staff_code}.pdf`);
        return;
      }

      // 4, 5, 6, 7: Admin Central Leave Register / Monthly / Yearly / Daily / Teaching / Non-Teaching Reports
      if (user.role !== 'admin') {
        res.status(403).json({ error: 'Only administrators can export school-wide staff leave reports.' });
        return;
      }

      const month = cleanString(req.query.month, 7);
      const year = cleanString(req.query.year, 4);
      const date = cleanString(req.query.date, 10);
      const status = cleanString(req.query.status, 20);
      const leaveType = cleanString(req.query.leave_type, 60);
      const designation = cleanString(req.query.designation, 80);
      let staffType = cleanString(req.query.staff_type, 20);

      if (docType === 'teaching') staffType = 'teaching';
      if (docType === 'non-teaching') staffType = 'non_teaching';

      let sql = `SELECT * FROM staff_leaves WHERE 1=1`;
      const params: unknown[] = [];

      if (staffType === 'teaching' || staffType === 'non_teaching') {
        sql += ` AND staff_type = ?`;
        params.push(staffType);
      }
      if (designation && designation !== 'All') {
        sql += ` AND designation = ?`;
        params.push(designation);
      }
      if (leaveType && leaveType !== 'All') {
        sql += ` AND leave_type = ?`;
        params.push(leaveType);
      }
      if (status && status !== 'All') {
        sql += ` AND status = ?`;
        params.push(status);
      } else if (docType === 'approved') {
        sql += ` AND status = 'Approved'`;
      } else if (docType === 'pending') {
        sql += ` AND status = 'Pending'`;
      } else if (docType === 'rejected') {
        sql += ` AND status = 'Rejected'`;
      }

      let periodLabel = 'All Recorded Periods';
      if (docType === 'daily' || isIsoDate(date)) {
        const d = isIsoDate(date) ? date : new Date().toISOString().slice(0, 10);
        sql += ` AND from_date <= ? AND to_date >= ?`;
        params.push(d, d);
        periodLabel = `Date: ${d}`;
      } else if (docType === 'monthly' || /^\d{4}-\d{2}$/.test(month)) {
        const m = /^\d{4}-\d{2}$/.test(month) ? month : new Date().toISOString().slice(0, 7);
        sql += ` AND (substr(from_date, 1, 7) = ? OR substr(to_date, 1, 7) = ?)`;
        params.push(m, m);
        periodLabel = `Month: ${m}`;
      } else if (docType === 'yearly' || /^\d{4}$/.test(year)) {
        const y = /^\d{4}$/.test(year) ? year : new Date().toISOString().slice(0, 4);
        sql += ` AND (substr(from_date, 1, 4) = ? OR substr(to_date, 1, 4) = ?)`;
        params.push(y, y);
        periodLabel = `Year: ${y}`;
      }

      sql += ` ORDER BY from_date DESC, id DESC`;
      const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

      const titleMap: Record<string, string> = {
        register: 'Complete Staff Leave Register',
        daily: 'Daily Staff Leave Report',
        monthly: 'Monthly Staff Leave Report',
        yearly: 'Yearly Staff Leave Report',
        approved: 'Approved Staff Leave Register',
        pending: 'Pending Staff Leave Applications',
        rejected: 'Rejected Staff Leave Applications',
        teaching: 'Teaching Staff Leave Report',
        'non-teaching': 'Non-Teaching Staff Leave Report',
      };

      const totalDays = rows.reduce((s, r) => s + Number(r.total_days || 0), 0);

      const pdfBuf = await generateTablePdf({
        title: titleMap[docType] || 'Staff Leave Register',
        subtitle: `Sharnbasva Residential Public School, Shorapur · ${periodLabel}`,
        generatedBy,
        landscape: true,
        summaryLine: `Total Leave Records: ${rows.length} | Combined Leave Days: ${totalDays}`,
        columns: [
          { header: 'Sr.', key: 'sr', width: 26, align: 'center' },
          { header: 'Staff ID', key: 'code', width: 66 },
          { header: 'Staff Name', key: 'name', width: 112 },
          { header: 'Designation', key: 'desig', width: 88 },
          { header: 'Category', key: 'cat', width: 64 },
          { header: 'Leave Type', key: 'type', width: 90 },
          { header: 'From', key: 'from', width: 62 },
          { header: 'To', key: 'to', width: 62 },
          { header: 'Days', key: 'days', width: 32, align: 'center' },
          { header: 'Status', key: 'status', width: 58, align: 'center' },
          { header: 'Remarks / Reason', key: 'remarks', width: 110 },
        ],
        rows: rows.map((r, i) => ({
          sr: i + 1,
          code: String(r.staff_code),
          name: String(r.staff_name),
          desig: String(r.designation || '—'),
          cat: r.staff_type === 'teaching' ? 'Teaching' : 'Non-Teaching',
          type: String(r.leave_type),
          from: String(r.from_date),
          to: String(r.to_date),
          days: Number(r.total_days),
          status: String(r.status),
          remarks: String(r.approval_remarks || r.reason || '—'),
        })),
      });

      sendPdf(pdfBuf, `SBR_Staff_Leave_${docType}_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      console.error('Staff leave PDF generation error:', err);
      res.status(500).json({ error: 'Unable to generate staff leave PDF report.' });
    }
  });
}
