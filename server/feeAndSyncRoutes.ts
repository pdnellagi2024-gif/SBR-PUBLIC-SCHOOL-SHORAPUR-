import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  bumpDataRevision,
  createDatabaseBackup,
  db,
  flushDatabaseToDisk,
  getSyncMetadata,
  logAdminAudit,
  runTeacherPermanentPasswordMigration2026,
} from './database.ts';
import { cleanString, isIsoDate } from './security.ts';
import { drawInstitutionalPageBorder } from './reportPdfGenerator.ts';
import { drawSignatureAboveLine, resolveSignatureBufferForLabel } from './signatureHelpers.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
}

type RequireAuthMiddleware = (
  allowedRoles?: UserRole[]
) => (req: AuthedRequest, res: Response, next: NextFunction) => void;

const ALLOWED_PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card'] as const;

const SYNC_TABLES = [
  'school_info',
  'designations',
  'classes',
  'administrators',
  'teachers',
  'students',
  'non_teaching_staff',
  'attendance',
  'teacher_attendance',
  'non_teaching_attendance',
  'work_assignments',
  'staff_leaves',
  'staff_leave_audit',
  'leave_policies',
  'timetables',
  'examinations',
  'results',
  'notifications',
  'gallery',
  'study_materials',
  'hall_ticket_exams',
  'hall_ticket_timetable',
  'hall_tickets',
  'whatsapp_logs',
  'fee_accounts',
  'fee_payments',
  'fee_records',
  'star_of_the_week',
  'star_of_the_week_settings',
  'transport_buses',
  'transport_routes',
  'student_transport',
  'transport_fee_accounts',
  'transport_fee_payments',
  'transport_fuel_logs',
  'transport_maintenance',
  'digital_signatures',
  'app_migrations',
  'admin_audit_logs',
] as const;

const OFFICIAL_LOGO_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/sharana1_f13a014e.jpg'
);

function computeFeeStatus(
  totalAnnualFee: number,
  totalPaid: number
): 'Paid' | 'Partial' | 'Pending' | 'Unassigned' {
  if (totalAnnualFee <= 0 && totalPaid <= 0) return 'Unassigned';
  if (totalAnnualFee > 0 && totalPaid >= totalAnnualFee) return 'Paid';
  if (totalPaid > 0) return 'Partial';
  return 'Pending';
}

function recalculateStudentFeeAccount(
  studentId: number,
  academicYear: string,
  updatedBy: string,
  overrideAnnualFee?: number,
  overrideDueDate?: string,
  overrideNotes?: string
) {
  const existing = db
    .prepare(`SELECT * FROM fee_accounts WHERE student_id = ? AND academic_year = ?`)
    .get(studentId, academicYear) as
    | {
        id: number;
        total_annual_fee: number;
        due_date: string;
        notes: string;
      }
    | undefined;

  const paidRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total_paid, COUNT(*) AS payment_count
       FROM fee_payments
       WHERE student_id = ? AND academic_year = ?`
    )
    .get(studentId, academicYear) as { total_paid: number; payment_count: number };

  const totalAnnualFee =
    overrideAnnualFee !== undefined
      ? Math.max(0, Number(overrideAnnualFee))
      : Number(existing?.total_annual_fee ?? 0);
  const totalPaid = Math.round(Number(paidRow?.total_paid || 0) * 100) / 100;
  const pendingBalance = Math.max(0, Math.round((totalAnnualFee - totalPaid) * 100) / 100);
  const feeStatus = computeFeeStatus(totalAnnualFee, totalPaid);
  const dueDate = overrideDueDate !== undefined ? overrideDueDate : String(existing?.due_date || '');
  const notes = overrideNotes !== undefined ? overrideNotes : String(existing?.notes || '');

  if (existing) {
    db.prepare(
      `UPDATE fee_accounts
       SET total_annual_fee = ?, total_paid = ?, pending_balance = ?, fee_status = ?,
           due_date = ?, notes = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(totalAnnualFee, totalPaid, pendingBalance, feeStatus, dueDate, notes, updatedBy, existing.id);
  } else {
    db.prepare(
      `INSERT INTO fee_accounts (
         student_id, academic_year, total_annual_fee, total_paid, pending_balance,
         fee_status, due_date, notes, updated_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(studentId, academicYear, totalAnnualFee, totalPaid, pendingBalance, feeStatus, dueDate, notes, updatedBy);
  }

  return db
    .prepare(
      `SELECT fa.*, s.student_code, s.admission_number, s.full_name AS student_name,
              s.class_id, c.name AS class_name, c.section
       FROM fee_accounts fa
       JOIN students s ON s.id = fa.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       WHERE fa.student_id = ? AND fa.academic_year = ?`
    )
    .get(studentId, academicYear) as Record<string, unknown>;
}

function generateUniqueReceiptNo(): string {
  const year = new Date().getFullYear();
  const countRow = db.prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM fee_payments`).get() as {
    max_id: number;
  };
  let seq = Number(countRow?.max_id || 0) + 1;
  while (true) {
    const candidate = `SBR-RCP-${year}-${String(seq).padStart(4, '0')}`;
    const exists = db.prepare(`SELECT id FROM fee_payments WHERE receipt_no = ?`).get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

function generateTransactionUid(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `TXN-${datePart}-${rand}`;
}

function formatInr(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function registerFeeAndSyncRoutes(
  app: Express,
  requireAuth: RequireAuthMiddleware
): void {
  // ==========================================================================
  // 1. STUDENT FEE DETAILS (ALL 325+ STUDENTS WITH AUTO-CALCULATED BALANCES)
  // ==========================================================================
  app.get(
    '/api/fees/students',
    requireAuth(['admin', 'student']),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const academicYear = cleanString(req.query.academic_year, 20) || '2026-2027';
      const classId = Number(req.query.class_id);
      const statusFilter = cleanString(req.query.status, 20);
      const search = cleanString(req.query.search, 100);

      const conditions: string[] = [`s.status != 'Inactive'`];
      const params: unknown[] = [academicYear, academicYear];

      if (user.role === 'student') {
        conditions.push('s.id = ?');
        params.push(user.id);
      } else {
        if (Number.isInteger(classId) && classId > 0) {
          conditions.push('s.class_id = ?');
          params.push(classId);
        }
        if (search) {
          conditions.push(
            `(s.full_name LIKE ? OR s.student_code LIKE ? OR s.admission_number LIKE ? OR c.name LIKE ?)`
          );
          const like = `%${search}%`;
          params.push(like, like, like, like);
        }
      }

      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const rawRows = db
        .prepare(
          `SELECT
             s.id AS student_id,
             s.student_code,
             COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
             s.full_name AS student_name,
             s.father_name,
             s.guardian_phone,
             s.roll_number,
             s.class_id,
             COALESCE(c.name, 'Unassigned') AS class_name,
             COALESCE(c.section, 'A') AS section,
             ? AS academic_year,
             COALESCE(fa.total_annual_fee, 0) AS total_annual_fee,
             COALESCE(pay.total_paid, 0) AS total_paid,
             COALESCE(pay.payment_count, 0) AS payment_count,
             COALESCE(pay.last_payment_date, '') AS last_payment_date,
             COALESCE(fa.due_date, '') AS due_date,
             COALESCE(fa.notes, '') AS notes
           FROM students s
           LEFT JOIN classes c ON c.id = s.class_id
           LEFT JOIN fee_accounts fa ON fa.student_id = s.id AND fa.academic_year = ?
           LEFT JOIN (
             SELECT student_id, academic_year, SUM(amount) AS total_paid,
                    COUNT(*) AS payment_count, MAX(payment_date) AS last_payment_date
             FROM fee_payments
             GROUP BY student_id, academic_year
           ) pay ON pay.student_id = s.id AND pay.academic_year = ?
           ${whereSql}
           ORDER BY c.sort_order ASC, s.roll_number ASC, s.full_name ASC`
        )
        .all(academicYear, ...params) as Array<Record<string, unknown>>;

      let students = rawRows.map((row) => {
        const totalAnnualFee = Math.round(Number(row.total_annual_fee || 0) * 100) / 100;
        const totalPaid = Math.round(Number(row.total_paid || 0) * 100) / 100;
        const pendingBalance = Math.max(0, Math.round((totalAnnualFee - totalPaid) * 100) / 100);
        const feeStatus = computeFeeStatus(totalAnnualFee, totalPaid);
        return {
          ...row,
          total_annual_fee: totalAnnualFee,
          total_paid: totalPaid,
          pending_balance: pendingBalance,
          fee_status: feeStatus,
        };
      });

      if (user.role === 'admin' && statusFilter && statusFilter !== 'All') {
        students = students.filter((st) => st.fee_status === statusFilter);
      }

      const summary = students.reduce(
        (acc, st) => {
          acc.totalAnnualFee += Number(st.total_annual_fee || 0);
          acc.totalPaid += Number(st.total_paid || 0);
          acc.totalPending += Number(st.pending_balance || 0);
          if (st.fee_status === 'Paid') acc.paidCount += 1;
          else if (st.fee_status === 'Partial') acc.partialCount += 1;
          else if (st.fee_status === 'Pending') acc.pendingCount += 1;
          return acc;
        },
        {
          studentCount: students.length,
          totalAnnualFee: 0,
          totalPaid: 0,
          totalPending: 0,
          paidCount: 0,
          partialCount: 0,
          pendingCount: 0,
        }
      );

      res.json({ academicYear, students, summary });
    }
  );

  // ==========================================================================
  // 2. SET / UPDATE INDIVIDUAL STUDENT ANNUAL FEE
  // ==========================================================================
  app.put('/api/fees/account', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const studentId = Number(req.body?.student_id);
    const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
    const totalAnnualFee = Number(req.body?.total_annual_fee);
    const dueDate = cleanString(req.body?.due_date, 20);
    const notes = cleanString(req.body?.notes, 400);

    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: 'Please select a valid student.' });
      return;
    }
    if (!Number.isFinite(totalAnnualFee) || totalAnnualFee < 0 || totalAnnualFee > 10000000) {
      res.status(400).json({ error: 'Total annual fee must be a valid non-negative amount.' });
      return;
    }

    const student = db.prepare(`SELECT id, full_name, student_code FROM students WHERE id = ?`).get(studentId) as
      | { id: number; full_name: string; student_code: string }
      | undefined;
    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const tx = db.transaction(() => {
      const account = recalculateStudentFeeAccount(
        studentId,
        academicYear,
        req.user!.name,
        totalAnnualFee,
        dueDate,
        notes
      );
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_FEE_ACCOUNT',
        'fee_account',
        `${studentId}_${academicYear}`,
        `Set annual fee ₹${totalAnnualFee} for ${student.full_name} (${student.student_code}) [${academicYear}]`
      );
      return account;
    });

    const account = tx();
    const revision = bumpDataRevision();
    res.json({ success: true, account, revision });
  });

  // ==========================================================================
  // 3. BULK ASSIGN ANNUAL FEE TO AN ENTIRE CLASS (PRESERVES ALL PAYMENTS!)
  // ==========================================================================
  app.post('/api/fees/bulk-assign', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const classId = Number(req.body?.class_id);
    const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
    const totalAnnualFee = Number(req.body?.total_annual_fee);
    const dueDate = cleanString(req.body?.due_date, 20);
    const notes = cleanString(req.body?.notes, 300);

    if (!Number.isInteger(classId) || classId <= 0) {
      res.status(400).json({ error: 'Please select a valid class.' });
      return;
    }
    if (!Number.isFinite(totalAnnualFee) || totalAnnualFee <= 0 || totalAnnualFee > 10000000) {
      res.status(400).json({ error: 'Annual fee amount must be greater than zero.' });
      return;
    }

    const cls = db.prepare(`SELECT id, name, section FROM classes WHERE id = ?`).get(classId) as
      | { id: number; name: string; section: string }
      | undefined;
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const students = db
      .prepare(`SELECT id FROM students WHERE class_id = ? AND status != 'Inactive'`)
      .all(classId) as Array<{ id: number }>;

    if (students.length === 0) {
      res.status(400).json({ error: `No active students found in ${cls.name} - ${cls.section}.` });
      return;
    }

    const tx = db.transaction(() => {
      const updatedAccounts: Array<Record<string, unknown>> = [];
      for (const st of students) {
        const acc = recalculateStudentFeeAccount(
          st.id,
          academicYear,
          req.user!.name,
          totalAnnualFee,
          dueDate || undefined,
          notes || undefined
        );
        updatedAccounts.push(acc);
      }
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'BULK_ASSIGN_FEE',
        'fee_account',
        `class_${classId}_${academicYear}`,
        `Assigned annual fee ₹${totalAnnualFee} to ${students.length} students in ${cls.name}-${cls.section} (${academicYear})`
      );
      return updatedAccounts;
    });

    const accounts = tx();
    const revision = bumpDataRevision();
    res.json({
      success: true,
      updatedCount: accounts.length,
      accounts,
      revision,
    });
  });

  // ==========================================================================
  // 4. RECORD NEW FEE PAYMENT (ATOMIC TRANSACTION + DUPLICATE PROTECTION)
  // ==========================================================================
  app.post('/api/fees/payments', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const studentId = Number(req.body?.student_id);
    const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
    const feeCategory = cleanString(req.body?.fee_category, 80) || 'Tuition Fee';
    const amount = Math.round(Number(req.body?.amount) * 100) / 100;
    const paymentDate = cleanString(req.body?.payment_date, 20) || new Date().toISOString().slice(0, 10);
    const paymentMode = cleanString(req.body?.payment_mode, 30) || 'Cash';
    const referenceNo = cleanString(req.body?.reference_no, 100);
    const remarks = cleanString(req.body?.remarks, 400);
    const idempotencyKey = cleanString(req.body?.idempotency_key, 100) || null;
    const allowDuplicate = Boolean(req.body?.allow_duplicate);
    const optionalAnnualFee =
      req.body?.total_annual_fee !== undefined &&
      req.body?.total_annual_fee !== null &&
      String(req.body?.total_annual_fee).trim() !== ''
        ? Number(req.body.total_annual_fee)
        : undefined;

    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: 'Please select a valid student.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
      res.status(400).json({ error: 'Payment amount must be greater than ₹0.' });
      return;
    }
    if (!isIsoDate(paymentDate)) {
      res.status(400).json({ error: 'Please select a valid payment date (YYYY-MM-DD).' });
      return;
    }
    if (!ALLOWED_PAYMENT_MODES.includes(paymentMode as (typeof ALLOWED_PAYMENT_MODES)[number])) {
      res.status(400).json({ error: 'Please select a valid payment mode (Cash, UPI, Bank Transfer, Cheque, Online, Card).' });
      return;
    }
    if (
      optionalAnnualFee !== undefined &&
      (!Number.isFinite(optionalAnnualFee) || optionalAnnualFee < 0 || optionalAnnualFee > 10000000)
    ) {
      res.status(400).json({ error: 'Total annual fee must be a valid non-negative amount.' });
      return;
    }

    const student = db
      .prepare(
        `SELECT s.id, s.student_code, s.admission_number, s.full_name, s.class_id,
                c.name AS class_name, c.section
         FROM students s
         LEFT JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(studentId) as
      | {
          id: number;
          student_code: string;
          admission_number: string;
          full_name: string;
          class_id: number;
          class_name: string;
          section: string;
        }
      | undefined;

    if (!student) {
      res.status(404).json({ error: 'Selected student record was not found in the database.' });
      return;
    }

    // 1. Idempotency key duplicate check (prevents double-click duplicate saves)
    if (idempotencyKey) {
      const existingByKey = db
        .prepare(`SELECT id, receipt_no, transaction_uid FROM fee_payments WHERE idempotency_key = ?`)
        .get(idempotencyKey) as { id: number; receipt_no: string; transaction_uid: string } | undefined;
      if (existingByKey) {
        res.status(409).json({
          error: `This payment was already recorded under Receipt #${existingByKey.receipt_no}. Duplicate entry prevented.`,
          existingReceiptNo: existingByKey.receipt_no,
        });
        return;
      }
    }

    // 2. Same-reference duplicate check (when reference number is supplied for UPI/Bank/Cheque)
    if (referenceNo && !allowDuplicate) {
      const dupRef = db
        .prepare(
          `SELECT receipt_no FROM fee_payments
           WHERE student_id = ? AND LOWER(TRIM(reference_no)) = LOWER(TRIM(?)) AND amount = ?
           LIMIT 1`
        )
        .get(studentId, referenceNo, amount) as { receipt_no: string } | undefined;
      if (dupRef) {
        res.status(409).json({
          error: `A payment with reference "${referenceNo}" for ₹${amount.toLocaleString('en-IN')} already exists (Receipt #${dupRef.receipt_no}).`,
          duplicateDetected: true,
        });
        return;
      }
    }

    // 3. Rapid accidental identical submission guard (within last 2 minutes)
    if (!allowDuplicate) {
      const recentDup = db
        .prepare(
          `SELECT receipt_no FROM fee_payments
           WHERE student_id = ? AND academic_year = ? AND amount = ?
             AND payment_date = ? AND payment_mode = ? AND fee_category = ?
             AND created_at >= datetime('now', '-2 minutes')
           LIMIT 1`
        )
        .get(studentId, academicYear, amount, paymentDate, paymentMode, feeCategory) as
        | { receipt_no: string }
        | undefined;
      if (recentDup) {
        res.status(409).json({
          error: `An identical payment of ₹${amount.toLocaleString('en-IN')} (${paymentMode}) was just recorded under Receipt #${recentDup.receipt_no}. Confirm only if this is a second separate payment.`,
          duplicateDetected: true,
        });
        return;
      }
    }

    const tx = db.transaction(() => {
      const transactionUid = generateTransactionUid();
      const receiptNo = generateUniqueReceiptNo();

      const insertRes = db
        .prepare(
          `INSERT INTO fee_payments (
             transaction_uid, receipt_no, idempotency_key, student_id, class_id,
             academic_year, fee_category, amount, payment_date, payment_mode,
             reference_no, remarks, collected_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          transactionUid,
          receiptNo,
          idempotencyKey,
          student.id,
          student.class_id,
          academicYear,
          feeCategory,
          amount,
          paymentDate,
          paymentMode,
          referenceNo,
          remarks,
          req.user!.name
        );

      const newPaymentId = Number(insertRes.lastInsertRowid);
      const account = recalculateStudentFeeAccount(
        student.id,
        academicYear,
        req.user!.name,
        optionalAnnualFee
      );

      const payment = db
        .prepare(
          `SELECT p.*, s.student_code,
                  COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
                  s.full_name AS student_name, s.father_name, s.guardian_phone,
                  c.name AS class_name, c.section
           FROM fee_payments p
           JOIN students s ON s.id = p.student_id
           LEFT JOIN classes c ON c.id = p.class_id
           WHERE p.id = ?`
        )
        .get(newPaymentId) as Record<string, unknown>;

      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'COLLECT_FEE_PAYMENT',
        'fee_payment',
        newPaymentId,
        `Collected ₹${amount} (${paymentMode}) from ${student.full_name} (${student.student_code}) — Receipt ${receiptNo}`
      );

      return { payment, account };
    });

    const { payment, account } = tx();
    const revision = bumpDataRevision();

    res.status(201).json({
      success: true,
      payment,
      account,
      revision,
    });
  });

  // ==========================================================================
  // 5. PAYMENT HISTORY LIST (ADMIN ALL, STUDENT OWN ONLY)
  // ==========================================================================
  app.get(
    '/api/fees/payments',
    requireAuth(['admin', 'student']),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const studentIdParam = Number(req.query.student_id);
      const classIdParam = Number(req.query.class_id);
      const academicYear = cleanString(req.query.academic_year, 20);
      const paymentMode = cleanString(req.query.payment_mode, 30);
      const search = cleanString(req.query.search, 100);

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (user.role === 'student') {
        conditions.push('p.student_id = ?');
        params.push(user.id);
      } else {
        if (Number.isInteger(studentIdParam) && studentIdParam > 0) {
          conditions.push('p.student_id = ?');
          params.push(studentIdParam);
        }
        if (Number.isInteger(classIdParam) && classIdParam > 0) {
          conditions.push('p.class_id = ?');
          params.push(classIdParam);
        }
        if (paymentMode && paymentMode !== 'All') {
          conditions.push('p.payment_mode = ?');
          params.push(paymentMode);
        }
        if (search) {
          conditions.push(
            `(s.full_name LIKE ? OR s.student_code LIKE ? OR s.admission_number LIKE ? OR p.receipt_no LIKE ? OR p.transaction_uid LIKE ? OR p.reference_no LIKE ?)`
          );
          const like = `%${search}%`;
          params.push(like, like, like, like, like, like);
        }
      }

      if (academicYear && academicYear !== 'All') {
        conditions.push('p.academic_year = ?');
        params.push(academicYear);
      }

      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const payments = db
        .prepare(
          `SELECT p.*, s.student_code,
                  COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
                  s.full_name AS student_name, s.father_name, s.guardian_phone,
                  c.name AS class_name, c.section
           FROM fee_payments p
           JOIN students s ON s.id = p.student_id
           LEFT JOIN classes c ON c.id = p.class_id
           ${whereSql}
           ORDER BY p.payment_date DESC, p.id DESC`
        )
        .all(...params);

      res.json({ payments });
    }
  );

  // ==========================================================================
  // 6. DELETE ERRONEOUS PAYMENT (ATOMIC RECALCULATION)
  // ==========================================================================
  app.delete('/api/fees/payments/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }

    const existing = db
      .prepare(`SELECT * FROM fee_payments WHERE id = ?`)
      .get(id) as
      | {
          id: number;
          student_id: number;
          academic_year: string;
          receipt_no: string;
          transaction_uid: string;
          amount: number;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM fee_payments WHERE id = ?`).run(id);
      const account = recalculateStudentFeeAccount(
        existing.student_id,
        existing.academic_year,
        req.user!.name
      );
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'DELETE_FEE_PAYMENT',
        'fee_payment',
        id,
        `Deleted payment Receipt ${existing.receipt_no} (₹${existing.amount}) and recalculated balance`
      );
      return account;
    });

    const account = tx();
    const revision = bumpDataRevision();
    res.json({
      success: true,
      deletedTransactionUid: existing.transaction_uid,
      account,
      revision,
    });
  });

  // ==========================================================================
  // 7. OFFICIAL A4 FEE RECEIPT PDF (/api/reports/pdf/fee-receipt/:paymentId)
  // ==========================================================================
  app.get(
    '/api/reports/pdf/fee-receipt/:paymentId',
    requireAuth(['admin', 'student']),
    (req: AuthedRequest, res: Response) => {
      const paymentId = Number(req.params.paymentId);
      if (!Number.isInteger(paymentId) || paymentId <= 0) {
        res.status(400).json({ error: 'Invalid payment receipt ID.' });
        return;
      }

      const payment = db
        .prepare(
          `SELECT p.*, s.student_code,
                  COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
                  s.full_name AS student_name, s.father_name, s.guardian_phone,
                  c.name AS class_name, c.section
           FROM fee_payments p
           JOIN students s ON s.id = p.student_id
           LEFT JOIN classes c ON c.id = p.class_id
           WHERE p.id = ?`
        )
        .get(paymentId) as
        | {
            id: number;
            transaction_uid: string;
            receipt_no: string;
            student_id: number;
            student_code: string;
            admission_number: string;
            student_name: string;
            father_name: string;
            guardian_phone: string;
            class_name: string;
            section: string;
            academic_year: string;
            fee_category: string;
            amount: number;
            payment_date: string;
            payment_mode: string;
            reference_no: string;
            remarks: string;
            collected_by: string;
            created_at: string;
          }
        | undefined;

      if (!payment) {
        res.status(404).json({ error: 'Fee payment receipt not found.' });
        return;
      }

      if (req.user!.role === 'student' && payment.student_id !== req.user!.id) {
        res.status(403).json({ error: 'You are only authorised to download your own fee receipts.' });
        return;
      }

      const account = db
        .prepare(`SELECT * FROM fee_accounts WHERE student_id = ? AND academic_year = ?`)
        .get(payment.student_id, payment.academic_year) as
        | { total_annual_fee: number; total_paid: number; pending_balance: number; fee_status: string }
        | undefined;

      const schoolInfo = db.prepare(`SELECT * FROM school_info WHERE id = 1`).get() as
        | { full_name: string; location: string; phone: string; email: string }
        | undefined;

      const doc = new PDFDocument({ size: 'A4', margin: 36 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => {
        const pdfBuffer = Buffer.concat(chunks);
        const safeFilename = `Fee_Receipt_${payment.receipt_no.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
        res.setHeader('Content-Length', String(pdfBuffer.length));
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.end(pdfBuffer);
      });

      const pageW = doc.page.width;
      const pageH = doc.page.height;
      const left = 36;
      const contentW = pageW - left * 2;

      // Full-page A4 institutional double-line border (logo & content sit safely inside)
      drawInstitutionalPageBorder(doc);

      // Header Banner
      doc.roundedRect(left, 36, contentW, 84, 6).fill('#1E3A8A');
      if (fs.existsSync(OFFICIAL_LOGO_PATH)) {
        try {
          doc.save();
          doc.circle(left + 44, 78, 28).clip();
          doc.image(OFFICIAL_LOGO_PATH, left + 16, 50, { width: 56, height: 56 });
          doc.restore();
          doc.circle(left + 44, 78, 28).lineWidth(1.5).strokeColor('#FDE68A').stroke();
        } catch {
          // ignore logo rendering error
        }
      }

      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(14)
        .text(
          schoolInfo?.full_name || 'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR',
          left + 82,
          54,
          { width: contentW - 94 }
        );
      doc
        .fillColor('#DBEAFE')
        .font('Helvetica')
        .fontSize(9)
        .text(
          schoolInfo?.location || 'Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India',
          left + 82,
          75,
          { width: contentW - 94 }
        );
      doc
        .fillColor('#FDE68A')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(
          `Phone: ${schoolInfo?.phone || '7795315210'}  |  Email: ${schoolInfo?.email || 'sbrpublicschoolshorapur@gmail.com'}`,
          left + 82,
          92,
          { width: contentW - 94 }
        );

      // Receipt Title Strip
      doc.rect(left, 130, contentW, 28).fill('#EFF6FF');
      doc
        .fillColor('#1E3A8A')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text('OFFICIAL FEE PAYMENT RECEIPT', left, 138, { width: contentW, align: 'center' });

      // Receipt Meta Row
      let y = 172;
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10);
      doc.text(`Receipt No: ${payment.receipt_no}`, left + 8, y);
      doc.text(`Payment Date: ${payment.payment_date}`, left + contentW - 190, y, {
        width: 182,
        align: 'right',
      });
      y += 18;
      doc.fillColor('#475569').font('Helvetica').fontSize(9);
      doc.text(`Transaction ID: ${payment.transaction_uid}`, left + 8, y);
      doc.text(`Academic Year: ${payment.academic_year}`, left + contentW - 190, y, {
        width: 182,
        align: 'right',
      });

      y += 22;
      doc.moveTo(left + 8, y).lineTo(left + contentW - 8, y).strokeColor('#CBD5E1').lineWidth(0.8).stroke();

      // Student Details Grid
      y += 14;
      const drawRow = (l1: string, v1: string, l2: string, v2: string) => {
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text(l1, left + 8, y);
        doc.fillColor('#0F172A').font('Helvetica').fontSize(10).text(v1 || '—', left + 108, y - 1, { width: 155 });
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.5).text(l2, left + 275, y);
        doc.fillColor('#0F172A').font('Helvetica').fontSize(10).text(v2 || '—', left + 365, y - 1, { width: 145 });
        y += 22;
      };

      drawRow('Student Name:', payment.student_name, 'Admission No:', payment.admission_number);
      drawRow('Class & Section:', `${payment.class_name} - ${payment.section}`, 'Father Name:', payment.father_name || '—');
      drawRow('Payment Mode:', payment.payment_mode, 'Reference / UTR:', payment.reference_no || 'N/A');
      drawRow('Fee Category:', payment.fee_category, 'Collected By:', payment.collected_by || 'School Office');

      // Payment Breakdown Box
      y += 8;
      doc.rect(left + 8, y, contentW - 16, 26).fill('#1E3A8A');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
      doc.text('Particulars', left + 18, y + 8);
      doc.text('Amount', left + contentW - 150, y + 8, { width: 132, align: 'right' });

      y += 26;
      doc.rect(left + 8, y, contentW - 16, 30).fill('#F8FAFC').strokeColor('#CBD5E1').stroke();
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5);
      doc.text(`${payment.fee_category} (${payment.academic_year})`, left + 18, y + 9);
      doc.fillColor('#047857').text(formatInr(payment.amount), left + contentW - 150, y + 9, {
        width: 132,
        align: 'right',
      });

      // Account Balance Summary
      y += 42;
      const totalAnnual = Number(account?.total_annual_fee ?? 0);
      const totalPaid = Number(account?.total_paid ?? payment.amount);
      const pendingBal = Math.max(0, totalAnnual - totalPaid);
      const statusLabel = account?.fee_status || computeFeeStatus(totalAnnual, totalPaid);

      doc.roundedRect(left + 8, y, contentW - 16, 62, 5).fill('#F1F5F9').strokeColor('#CBD5E1').stroke();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
      doc.text(`Total Annual Fee: ${formatInr(totalAnnual)}`, left + 18, y + 12);
      doc.text(`Total Paid (To Date): ${formatInr(totalPaid)}`, left + 18, y + 32);
      doc.fillColor(pendingBal > 0 ? '#B45309' : '#047857');
      doc.text(`Pending Balance: ${formatInr(pendingBal)}`, left + 275, y + 12);
      doc.fillColor('#1E3A8A').text(`Fee Status: ${statusLabel}`, left + 275, y + 32);

      if (payment.remarks) {
        y += 74;
        doc.fillColor('#475569').font('Helvetica').fontSize(9);
        doc.text(`Remarks: ${payment.remarks}`, left + 8, y, { width: contentW - 16 });
      }

      // Signature Footer cleanly positioned inside the bottom border
      const sigY = Math.max(y + 84, pageH - 130);
      const authSigBuf = resolveSignatureBufferForLabel('Headmaster');
      drawSignatureAboveLine(doc, authSigBuf, left + contentW - 186, sigY, 170, 30);
      doc.moveTo(left + 16, sigY).lineTo(left + 186, sigY).strokeColor('#94A3B8').lineWidth(0.75).stroke();
      doc.moveTo(left + contentW - 186, sigY).lineTo(left + contentW - 16, sigY).stroke();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5);
      doc.text('Depositor / Parent Signature', left + 16, sigY + 6, { width: 170, align: 'center' });
      doc.text('Headmaster & School Seal', left + contentW - 186, sigY + 6, {
        width: 170,
        align: 'center',
      });

      const footerY = pageH - 34;
      const prevBottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .moveTo(left, footerY - 8)
        .lineTo(pageW - left, footerY - 8)
        .lineWidth(0.5)
        .strokeColor('#CBD5E1')
        .stroke();
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(8)
        .text(
          'This is a computer-generated official fee receipt from Sharnbasva Residential Public School, Shorapur.',
          left,
          footerY,
          { width: contentW, align: 'center', lineBreak: false }
        );
      doc.page.margins.bottom = prevBottomMargin;

      doc.end();
    }
  );

  // ==========================================================================
  // 8. PERMANENT CLOUD SYNC SNAPSHOT API (ADMIN ONLY)
  // ==========================================================================
  app.get(
    '/api/admin/cloud-sync/status',
    requireAuth(['admin']),
    (_req: AuthedRequest, res: Response) => {
      const meta = getSyncMetadata();
      const counts: Record<string, number> = {};
      let totalRecords = 0;
      for (const tbl of SYNC_TABLES) {
        try {
          const c = (db.prepare(`SELECT COUNT(*) AS c FROM ${tbl}`).get() as { c: number }).c;
          counts[tbl] = c;
          totalRecords += c;
        } catch {
          counts[tbl] = 0;
        }
      }
      res.json({
        revision: meta.revision,
        hydratedFromCloud: Boolean(meta.hydrated_from_cloud),
        containerInstanceId: meta.container_instance_id,
        lastSyncedAt: meta.last_synced_at,
        lastSyncedBy: meta.last_synced_by,
        totalRecords,
        tableCount: SYNC_TABLES.length,
        counts,
      });
    }
  );

  app.get(
    '/api/admin/cloud-sync/export',
    requireAuth(['admin']),
    (_req: AuthedRequest, res: Response) => {
      flushDatabaseToDisk();
      const meta = getSyncMetadata();
      const tables: Record<string, Array<Record<string, unknown>>> = {};
      const tableChecksums: Record<string, string> = {};
      const tableCounts: Record<string, number> = {};
      let totalRecords = 0;

      for (const tableName of SYNC_TABLES) {
        try {
          const rows = db.prepare(`SELECT * FROM ${tableName}`).all() as Array<Record<string, unknown>>;
          tables[tableName] = rows;
          tableCounts[tableName] = rows.length;
          totalRecords += rows.length;
          tableChecksums[tableName] = crypto
            .createHash('sha256')
            .update(JSON.stringify(rows))
            .digest('hex')
            .slice(0, 20);
        } catch {
          tables[tableName] = [];
          tableCounts[tableName] = 0;
          tableChecksums[tableName] = 'empty';
        }
      }

      const schoolInfo = (tables.school_info?.[0] || {}) as Record<string, unknown>;
      const checksum = crypto
        .createHash('sha256')
        .update(JSON.stringify(tableChecksums))
        .digest('hex')
        .slice(0, 32);

      res.json({
        revision: meta.revision,
        hydratedFromCloud: Boolean(meta.hydrated_from_cloud),
        containerInstanceId: meta.container_instance_id,
        checksum,
        totalRecords,
        tableCounts,
        tableChecksums,
        exportedAt: new Date().toISOString(),
        schoolMeta: {
          schoolName: String(schoolInfo.school_name || 'SBR PUBLIC SCHOOL').slice(0, 160),
          motto: String(schoolInfo.motto || 'Quality Education, Strong Values, Bright Futures.').slice(0, 240),
        },
        tables,
      });
    }
  );

  app.post(
    '/api/admin/cloud-sync/restore',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const cloudRevision = Number(req.body?.revision ?? 0);
      const syncedBy = cleanString(req.body?.syncedBy, 160) || req.user!.name;
      const incomingTables = req.body?.tables as Record<string, Array<Record<string, unknown>>> | undefined;

      if (!incomingTables || typeof incomingTables !== 'object') {
        res.status(400).json({ error: 'Invalid cloud snapshot payload.' });
        return;
      }

      // Safety guard: never restore an empty snapshot over valid students/classes
      const incomingStudents = Array.isArray(incomingTables.students) ? incomingTables.students : [];
      const incomingClasses = Array.isArray(incomingTables.classes) ? incomingTables.classes : [];
      if (incomingClasses.length === 0 || incomingStudents.length === 0) {
        res.status(400).json({
          error: 'Cloud snapshot is incomplete (missing classes or students). Restore aborted to protect existing data.',
        });
        return;
      }

      // Always create a local backup before applying a cloud restore
      createDatabaseBackup('pre_cloud_restore');

      const restoreTx = db.transaction(() => {
        for (const tableName of SYNC_TABLES) {
          const rows = incomingTables[tableName];
          if (!Array.isArray(rows)) continue;

          // Fetch real column allowlist from live SQLite schema (prevents SQL injection / unknown column crashes)
          const tableCols = (
            db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
          ).map((c) => c.name);
          if (tableCols.length === 0) continue;
          const colSet = new Set(tableCols);

          db.prepare(`DELETE FROM ${tableName}`).run();

          for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            const validCols = Object.keys(row).filter((k) => colSet.has(k));
            if (validCols.length === 0) continue;
            const placeholders = validCols.map(() => '?').join(', ');
            const values = validCols.map((k) => {
              const v = (row as Record<string, unknown>)[k];
              if (v === undefined) return null;
              if (typeof v === 'boolean') return v ? 1 : 0;
              return v;
            });
            db.prepare(
              `INSERT OR REPLACE INTO ${tableName} (${validCols.join(', ')}) VALUES (${placeholders})`
            ).run(...values);
          }

          // Synchronise sqlite_sequence so subsequent AUTOINCREMENT inserts never collide with restored IDs
          if (colSet.has('id')) {
            try {
              const maxRow = db
                .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${tableName}`)
                .get() as { max_id: number };
              const seqExists = db
                .prepare(`SELECT name FROM sqlite_sequence WHERE name = ?`)
                .get(tableName);
              if (seqExists) {
                db.prepare(`UPDATE sqlite_sequence SET seq = ? WHERE name = ?`).run(
                  Number(maxRow?.max_id || 0),
                  tableName
                );
              }
            } catch {
              // Table does not use AUTOINCREMENT
            }
          }
        }

        db.prepare(
          `UPDATE sync_metadata
           SET revision = ?, hydrated_from_cloud = 1, last_synced_at = datetime('now'),
               last_synced_by = ?, updated_at = datetime('now')
           WHERE id = 1`
        ).run(Math.max(1, Math.floor(cloudRevision)), syncedBy);
      });

      try {
        db.pragma('foreign_keys = OFF');
        restoreTx();
        db.pragma('foreign_keys = ON');
        runTeacherPermanentPasswordMigration2026();
        flushDatabaseToDisk();

        const tableCounts: Record<string, number> = {};
        let restoredRecords = 0;
        for (const tbl of SYNC_TABLES) {
          try {
            const c = (db.prepare(`SELECT COUNT(*) AS c FROM ${tbl}`).get() as { c: number }).c;
            tableCounts[tbl] = c;
            restoredRecords += c;
          } catch {
            tableCounts[tbl] = 0;
          }
        }

        res.json({
          success: true,
          revision: Math.max(1, Math.floor(cloudRevision)),
          restoredStudents: tableCounts.students || 0,
          restoredPayments: tableCounts.fee_payments || 0,
          restoredRecords,
          tableCounts,
        });
      } catch (err) {
        db.pragma('foreign_keys = ON');
        console.error('Cloud restore failed:', err);
        res.status(500).json({ error: 'Unable to apply cloud snapshot cleanly.' });
      }
    }
  );

  app.post(
    '/api/admin/cloud-sync/mark-synced',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const revision = Number(req.body?.revision ?? 0);
      const syncedBy = cleanString(req.body?.syncedBy, 160) || req.user!.name;
      db.prepare(
        `UPDATE sync_metadata
         SET revision = MAX(revision, ?), hydrated_from_cloud = 1,
             last_synced_at = datetime('now'), last_synced_by = ?, updated_at = datetime('now')
         WHERE id = 1`
      ).run(Math.max(0, Math.floor(revision)), syncedBy);
      flushDatabaseToDisk();
      res.json({ success: true, meta: getSyncMetadata() });
    }
  );
}
