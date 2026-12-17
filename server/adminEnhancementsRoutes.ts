import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { bumpDataRevision, db, logAdminAudit } from './database.ts';
import {
  cleanString,
  generateTeacherPermanentPassword,
  hashPassword,
  hashToken,
  timingSafeStringCompare,
} from './security.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
}

type RequireAuthMiddleware = (
  allowedRoles?: UserRole[]
) => (req: AuthedRequest, res: Response, next: NextFunction) => void;

// In-memory rate limiter for public Forgot Password requests
const forgotAttempts = new Map<string, { count: number; windowStart: number }>();

function checkForgotRateLimit(key: string): boolean {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = forgotAttempts.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    forgotAttempts.set(key, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= 6) return false;
  entry.count += 1;
  return true;
}

function normalizePhoneDigits(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

function isValidEmail(value: string): boolean {
  if (!value) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidMobile(value: string): boolean {
  if (!value) return true;
  const digits = normalizePhoneDigits(value);
  return digits.length >= 10 && digits.length <= 13;
}

function maskContact(value: string): string {
  if (!value) return '';
  if (value.includes('@')) {
    const [local, domain] = value.split('@');
    const safeLocal = local.length > 2 ? `${local.slice(0, 2)}***` : '***';
    return `${safeLocal}@${domain || ''}`;
  }
  const digits = normalizePhoneDigits(value);
  if (digits.length >= 6) {
    return `${digits.slice(0, 2)}******${digits.slice(-2)}`;
  }
  return '***';
}

interface MatchedAccount {
  id: number;
  code: string;
  name: string;
  contactType: 'email' | 'mobile';
  contactValue: string;
}

function findAccountForRecovery(role: UserRole, rawContact: string): MatchedAccount | null {
  const trimmed = rawContact.trim();
  const isEmail = trimmed.includes('@');
  const lowerEmail = trimmed.toLowerCase();
  const targetDigits = normalizePhoneDigits(trimmed);

  if (role === 'student') {
    const rows = db
      .prepare(
        `SELECT id, student_code, full_name, student_mobile, guardian_phone, email, status
         FROM students WHERE status != 'Inactive'`
      )
      .all() as Array<{
      id: number;
      student_code: string;
      full_name: string;
      student_mobile: string;
      guardian_phone: string;
      email: string;
    }>;

    for (const r of rows) {
      if (isEmail && r.email && r.email.trim().toLowerCase() === lowerEmail) {
        return {
          id: r.id,
          code: r.student_code,
          name: r.full_name,
          contactType: 'email',
          contactValue: r.email.trim(),
        };
      }
      if (!isEmail && targetDigits.length >= 10) {
        const sDigits = normalizePhoneDigits(r.student_mobile || '');
        const gDigits = normalizePhoneDigits(r.guardian_phone || '');
        if ((sDigits && sDigits === targetDigits) || (gDigits && gDigits === targetDigits)) {
          return {
            id: r.id,
            code: r.student_code,
            name: r.full_name,
            contactType: 'mobile',
            contactValue: r.student_mobile || r.guardian_phone,
          };
        }
      }
    }
    return null;
  }

  if (role === 'teacher') {
    const rows = db
      .prepare(
        `SELECT id, teacher_code, full_name, phone, email, status
         FROM teachers WHERE status != 'Inactive'`
      )
      .all() as Array<{
      id: number;
      teacher_code: string;
      full_name: string;
      phone: string;
      email: string;
    }>;

    for (const r of rows) {
      if (isEmail && r.email && r.email.trim().toLowerCase() === lowerEmail) {
        return {
          id: r.id,
          code: r.teacher_code,
          name: r.full_name,
          contactType: 'email',
          contactValue: r.email.trim(),
        };
      }
      if (!isEmail && targetDigits.length >= 10) {
        const pDigits = normalizePhoneDigits(r.phone || '');
        if (pDigits && pDigits === targetDigits) {
          return {
            id: r.id,
            code: r.teacher_code,
            name: r.full_name,
            contactType: 'mobile',
            contactValue: r.phone,
          };
        }
      }
    }
    return null;
  }

  // Administrator
  const admins = db
    .prepare(`SELECT id, admin_code, full_name, email, phone FROM administrators`)
    .all() as Array<{
    id: number;
    admin_code: string;
    full_name: string;
    email: string;
    phone: string;
  }>;

  for (const a of admins) {
    if (isEmail && a.email && a.email.trim().toLowerCase() === lowerEmail) {
      return {
        id: a.id,
        code: a.admin_code,
        name: a.full_name,
        contactType: 'email',
        contactValue: a.email.trim(),
      };
    }
    if (!isEmail && targetDigits.length >= 10) {
      const pDigits = normalizePhoneDigits(a.phone || '');
      if (pDigits && pDigits === targetDigits) {
        return {
          id: a.id,
          code: a.admin_code,
          name: a.full_name,
          contactType: 'mobile',
          contactValue: a.phone,
        };
      }
    }
  }
  return null;
}

export function registerAdminEnhancementsRoutes(
  app: Express,
  requireAuth: RequireAuthMiddleware
): void {
  // ==========================================================================
  // 1. FORGOT PASSWORD (PUBLIC, RATE-LIMITED, SECURE OTP + ADMIN RECOVERY)
  // ==========================================================================
  app.post('/api/auth/forgot-password/request', (req: Request, res: Response) => {
    const role = cleanString(req.body?.role, 20) as UserRole;
    const contact = cleanString(req.body?.contact, 120);

    if (role === 'teacher') {
      res.status(400).json({
        error:
          'Teacher accounts use the permanent school-assigned password format (first 4 letters of name in CAPITAL letters + @2026) and do not require password resets.',
      });
      return;
    }

    if (!['student', 'teacher', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Please select a valid role (Student, Teacher, or Administrator).' });
      return;
    }
    if (!contact) {
      res.status(400).json({ error: 'Please enter your registered mobile number or email address.' });
      return;
    }
    if (contact.includes('@') && !isValidEmail(contact)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!contact.includes('@') && !isValidMobile(contact)) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number or email address.' });
      return;
    }

    const rateKey = `${req.ip || 'unknown'}:${role}:${contact.toLowerCase()}`;
    if (!checkForgotRateLimit(rateKey)) {
      res.status(429).json({
        error: 'Too many recovery attempts. Please wait 15 minutes before trying again.',
      });
      return;
    }

    const matched = findAccountForRecovery(role, contact);
    if (!matched) {
      res.status(404).json({
        error:
          'No active account matches this registered mobile number or email address for the selected role. Please contact the School Administrator to verify or update your contact details.',
      });
      return;
    }

    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    // Check if an active admin-approved OTP already exists for this user
    const existingApproved = db
      .prepare(
        `SELECT id, expires_at FROM password_reset_otps
         WHERE role = ? AND user_id = ? AND used = 0 AND status = 'Approved' AND expires_at > datetime('now')
         ORDER BY id DESC LIMIT 1`
      )
      .get(role, matched.id) as { id: number; expires_at: string } | undefined;

    if (existingApproved) {
      res.json({
        verified: true,
        deliveryMode: 'admin_recovery_ready',
        maskedContact: maskContact(matched.contactValue),
        accountCode: matched.code,
        message:
          'An Administrator-approved one-time recovery code is already active for your account. Enter the 6-digit code shared by the School Administrator below to set a new password.',
      });
      return;
    }

    // Expire previous unused pending requests for this user
    db.prepare(
      `UPDATE password_reset_otps SET status = 'Expired', used = 1
       WHERE role = ? AND user_id = ? AND used = 0`
    ).run(role, matched.id);

    db.prepare(
      `INSERT INTO password_reset_otps (
         role, user_id, user_code, user_name, contact_type, contact_value,
         otp_hash, status, attempts, max_attempts, expires_at, used
       ) VALUES (?, ?, ?, ?, ?, ?, '', 'Pending Admin Approval', 0, 5, ?, 0)`
    ).run(
      role,
      matched.id,
      matched.code,
      matched.name,
      matched.contactType,
      matched.contactValue,
      expiresAt
    );

    res.json({
      verified: true,
      deliveryMode: 'admin_approval_required',
      maskedContact: maskContact(matched.contactValue),
      accountCode: matched.code,
      freePlanNotice:
        'Automated SMS/Email OTP gateways require paid third-party service plans. To keep the app 100% free and secure, your recovery request has been logged for the School Administrator.',
      message:
        role === 'admin'
          ? 'Administrator account verified. If you have an Administrator recovery code or need to recover access, please use your verified administrator credentials or configure ADMIN_PASSWORD in server settings.'
          : 'Your account has been verified and a secure password recovery request has been sent to the School Administrator. Obtain the 6-digit one-time recovery code from the school office (valid 15 minutes) and enter it below.',
    });
  });

  app.post('/api/auth/forgot-password/verify-reset', (req: Request, res: Response) => {
    const role = cleanString(req.body?.role, 20) as UserRole;
    const contact = cleanString(req.body?.contact, 120);
    const otp = cleanString(req.body?.otp, 12);
    const newPassword = String(req.body?.newPassword ?? '');

    if (role === 'teacher') {
      res.status(400).json({
        error:
          'Teacher accounts use the permanent school-assigned password format (first 4 letters of name in CAPITAL letters + @2026) and do not require password resets.',
      });
      return;
    }

    if (!['student', 'teacher', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    const minLen = role === 'admin' ? 8 : 6;
    if (newPassword.length < minLen || newPassword.length > 100) {
      res.status(400).json({ error: `New password must be at least ${minLen} characters long.` });
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: 'Please enter the valid 6-digit recovery OTP code.' });
      return;
    }

    const matched = findAccountForRecovery(role, contact);
    if (!matched) {
      res.status(400).json({ error: 'Account verification failed. Please check your contact details.' });
      return;
    }

    const record = db
      .prepare(
        `SELECT * FROM password_reset_otps
         WHERE role = ? AND user_id = ? AND used = 0 AND status IN ('Approved', 'OTP Sent')
         ORDER BY id DESC LIMIT 1`
      )
      .get(role, matched.id) as
      | {
          id: number;
          otp_hash: string;
          attempts: number;
          max_attempts: number;
          expires_at: string;
        }
      | undefined;

    if (!record) {
      res.status(400).json({
        error:
          'No active recovery code found. Please submit a recovery request and obtain a 6-digit code from the School Administrator.',
      });
      return;
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      db.prepare(`UPDATE password_reset_otps SET status = 'Expired', used = 1 WHERE id = ?`).run(
        record.id
      );
      res.status(400).json({
        error: 'This recovery code has expired. Please request a fresh recovery code.',
      });
      return;
    }

    if (record.attempts >= record.max_attempts) {
      db.prepare(`UPDATE password_reset_otps SET status = 'Locked', used = 1 WHERE id = ?`).run(
        record.id
      );
      res.status(429).json({
        error: 'Maximum OTP verification attempts reached. Please request a new recovery code.',
      });
      return;
    }

    const providedHash = hashToken(otp);
    if (!record.otp_hash || !timingSafeStringCompare(providedHash, record.otp_hash)) {
      const nextAttempts = record.attempts + 1;
      const locked = nextAttempts >= record.max_attempts;
      db.prepare(
        `UPDATE password_reset_otps SET attempts = ?, status = ?, used = ? WHERE id = ?`
      ).run(nextAttempts, locked ? 'Locked' : 'Approved', locked ? 1 : 0, record.id);

      const remaining = Math.max(0, record.max_attempts - nextAttempts);
      res.status(400).json({
        error: locked
          ? 'Too many incorrect OTP attempts. This code has been locked.'
          : `Incorrect recovery code. ${remaining} attempt(s) remaining.`,
      });
      return;
    }

    // Valid OTP — update password hash securely and revoke all existing sessions
    const nextHash = hashPassword(newPassword);
    const applyReset = db.transaction(() => {
      if (role === 'student') {
        db.prepare(`UPDATE students SET password_hash = ? WHERE id = ?`).run(nextHash, matched.id);
      } else {
        db.prepare(`UPDATE administrators SET password_hash = ? WHERE id = ?`).run(
          nextHash,
          matched.id
        );
      }
      db.prepare(`DELETE FROM sessions WHERE role = ? AND user_id = ?`).run(role, matched.id);
      db.prepare(
        `UPDATE password_reset_otps SET used = 1, status = 'Completed' WHERE id = ?`
      ).run(record.id);
    });
    applyReset();
    bumpDataRevision();

    res.json({
      success: true,
      message: 'Your password has been reset securely. You can now sign in with your new password.',
    });
  });

  // ==========================================================================
  // 2. ADMIN ACCOUNT, PASSWORD, RECOVERY & AUDIT LOG MANAGEMENT
  // ==========================================================================
  app.get('/api/admin/accounts', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const roleFilter = cleanString(req.query.role, 20);
    const search = cleanString(req.query.search, 80).toLowerCase();

    const accounts: Array<{
      id: number;
      role: UserRole;
      code: string;
      full_name: string;
      subtitle: string;
      mobile: string;
      guardian_phone?: string;
      email: string;
      status: string;
      must_change_password?: boolean;
    }> = [];

    if (!roleFilter || roleFilter === 'all' || roleFilter === 'student') {
      const students = db
        .prepare(
          `SELECT s.id, s.student_code, s.full_name, s.student_mobile, s.guardian_phone,
                  s.email, s.status, c.name AS class_name, c.section
           FROM students s
           LEFT JOIN classes c ON c.id = s.class_id
           ORDER BY c.sort_order ASC, s.roll_number ASC, s.full_name ASC`
        )
        .all() as Array<{
        id: number;
        student_code: string;
        full_name: string;
        student_mobile: string;
        guardian_phone: string;
        email: string;
        status: string;
        class_name: string;
        section: string;
      }>;
      for (const s of students) {
        accounts.push({
          id: s.id,
          role: 'student',
          code: s.student_code,
          full_name: s.full_name,
          subtitle: s.class_name ? `${s.class_name} - ${s.section}` : 'Student',
          mobile: s.student_mobile || '',
          guardian_phone: s.guardian_phone || '',
          email: s.email || '',
          status: s.status || 'Active',
        });
      }
    }

    if (!roleFilter || roleFilter === 'all' || roleFilter === 'teacher') {
      const teachers = db
        .prepare(
          `SELECT id, teacher_code, full_name, designation, phone, email, status,
                  COALESCE(must_change_password, 0) AS must_change_password
           FROM teachers ORDER BY full_name ASC`
        )
        .all() as Array<{
        id: number;
        teacher_code: string;
        full_name: string;
        designation: string;
        phone: string;
        email: string;
        status: string;
        must_change_password: number;
      }>;
      for (const t of teachers) {
        accounts.push({
          id: t.id,
          role: 'teacher',
          code: t.teacher_code,
          full_name: t.full_name,
          subtitle: t.designation || 'Teacher',
          mobile: t.phone || '',
          email: t.email || '',
          status: t.status || 'Active',
          must_change_password: false,
        });
      }
    }

    if (!roleFilter || roleFilter === 'all' || roleFilter === 'admin') {
      const admins = db
        .prepare(`SELECT id, admin_code, full_name, designation, phone, email FROM administrators`)
        .all() as Array<{
        id: number;
        admin_code: string;
        full_name: string;
        designation: string;
        phone: string;
        email: string;
      }>;
      for (const a of admins) {
        accounts.push({
          id: a.id,
          role: 'admin',
          code: a.admin_code,
          full_name: a.full_name,
          subtitle: a.designation || 'Administrator',
          mobile: a.phone || '',
          email: a.email || '',
          status: 'Active',
        });
      }
    }

    const filtered = search
      ? accounts.filter(
          (a) =>
            a.full_name.toLowerCase().includes(search) ||
            a.code.toLowerCase().includes(search) ||
            a.mobile.toLowerCase().includes(search) ||
            (a.guardian_phone || '').toLowerCase().includes(search) ||
            a.email.toLowerCase().includes(search)
        )
      : accounts;

    res.json({ accounts: filtered });
  });

  app.put(
    '/api/admin/accounts/contact',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const role = cleanString(req.body?.role, 20) as UserRole;
      const userId = Number(req.body?.user_id);
      const mobile = cleanString(req.body?.mobile, 25);
      const guardianPhone = cleanString(req.body?.guardian_phone, 25);
      const email = cleanString(req.body?.email, 120);
      const status = cleanString(req.body?.status, 20) || 'Active';

      if (!['student', 'teacher', 'admin'].includes(role) || !Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'Valid role and account ID are required.' });
        return;
      }
      if (!isValidMobile(mobile) || !isValidMobile(guardianPhone)) {
        res.status(400).json({ error: 'Please enter valid 10-digit mobile numbers.' });
        return;
      }
      if (!isValidEmail(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      if (role === 'student') {
        const result = db
          .prepare(
            `UPDATE students SET student_mobile = ?, guardian_phone = ?, email = ?, status = ? WHERE id = ?`
          )
          .run(mobile, guardianPhone, email, status, userId);
        if (result.changes === 0) {
          res.status(404).json({ error: 'Student account not found.' });
          return;
        }
      } else if (role === 'teacher') {
        const result = db
          .prepare(`UPDATE teachers SET phone = ?, email = ?, status = ? WHERE id = ?`)
          .run(mobile, email, status, userId);
        if (result.changes === 0) {
          res.status(404).json({ error: 'Teacher account not found.' });
          return;
        }
      } else {
        const result = db
          .prepare(`UPDATE administrators SET phone = ?, email = ? WHERE id = ?`)
          .run(mobile, email, userId);
        if (result.changes === 0) {
          res.status(404).json({ error: 'Administrator account not found.' });
          return;
        }
      }

      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_CONTACT',
        role,
        userId,
        `Updated contact & status for ${role} #${userId}`
      );
      res.json({ success: true });
    }
  );

  app.post(
    '/api/admin/accounts/reset-password',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const role = cleanString(req.body?.role, 20) as UserRole;
      const userId = Number(req.body?.user_id);
      let newPassword = String(req.body?.newPassword ?? '');

      if (!['student', 'teacher', 'admin'].includes(role) || !Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'Valid role and user ID are required.' });
        return;
      }

      if (role === 'teacher') {
        const teacherRow = db
          .prepare(`SELECT teacher_code, full_name FROM teachers WHERE id = ?`)
          .get(userId) as { teacher_code: string; full_name: string } | undefined;
        if (!teacherRow) {
          res.status(404).json({ error: 'Teacher account not found.' });
          return;
        }
        newPassword = generateTeacherPermanentPassword(
          teacherRow.full_name,
          teacherRow.teacher_code
        );
      }

      const minLen = role === 'admin' ? 8 : 6;
      if (newPassword.length < minLen || newPassword.length > 100) {
        res.status(400).json({ error: `Password must be at least ${minLen} characters.` });
        return;
      }

      const nextHash = hashPassword(newPassword);
      let changes = 0;
      if (role === 'student') {
        changes = db.prepare(`UPDATE students SET password_hash = ? WHERE id = ?`).run(nextHash, userId).changes;
      } else if (role === 'teacher') {
        changes = db
          .prepare(`UPDATE teachers SET password_hash = ?, must_change_password = 0 WHERE id = ?`)
          .run(nextHash, userId).changes;
      } else {
        changes = db
          .prepare(`UPDATE administrators SET password_hash = ? WHERE id = ?`)
          .run(nextHash, userId).changes;
      }

      if (changes === 0) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      db.prepare(`DELETE FROM sessions WHERE role = ? AND user_id = ?`).run(role, userId);
      db.prepare(
        `UPDATE password_reset_otps SET used = 1, status = 'Completed' WHERE role = ? AND user_id = ? AND used = 0`
      ).run(role, userId);

      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'RESET_PASSWORD',
        role,
        userId,
        role === 'teacher'
          ? `Administrator synced teacher account #${userId} to permanent password format (FIRST4@2026)`
          : `Administrator reset password for ${role} account #${userId}`
      );
      bumpDataRevision();

      res.json({
        success: true,
        message:
          role === 'teacher'
            ? 'Teacher password synced to the permanent school format (first 4 letters in CAPITAL + @2026). No password change is required on login.'
            : 'Password updated securely and previous sessions signed out.',
      });
    }
  );

  app.get(
    '/api/admin/accounts/recovery-requests',
    requireAuth(['admin']),
    (_req: AuthedRequest, res: Response) => {
      const requests = db
        .prepare(
          `SELECT id, role, user_id, user_code, user_name, contact_type, contact_value,
                  status, attempts, max_attempts, expires_at, used, created_at
           FROM password_reset_otps
           ORDER BY id DESC LIMIT 50`
        )
        .all();
      res.json({ requests });
    }
  );

  app.post(
    '/api/admin/accounts/approve-recovery/:id',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid recovery request ID.' });
        return;
      }
      const row = db
        .prepare(`SELECT id, role, user_id, user_code, user_name, used FROM password_reset_otps WHERE id = ?`)
        .get(id) as
        | { id: number; role: string; user_id: number; user_code: string; user_name: string; used: number }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Recovery request not found.' });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 999999));
      const otpHash = hashToken(otpCode);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      db.prepare(
        `UPDATE password_reset_otps
         SET otp_hash = ?, status = 'Approved', attempts = 0, used = 0, expires_at = ?
         WHERE id = ?`
      ).run(otpHash, expiresAt, id);

      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'ISSUE_RECOVERY_OTP',
        row.role,
        row.user_id,
        `Issued 15-minute one-time recovery code for ${row.user_name} (${row.user_code})`
      );

      res.json({
        success: true,
        otpCode,
        expiresAt,
        userCode: row.user_code,
        userName: row.user_name,
      });
    }
  );

  app.get('/api/admin/audit-logs', requireAuth(['admin']), (_req: AuthedRequest, res: Response) => {
    const logs = db
      .prepare(
        `SELECT id, admin_code, admin_name, action, entity_type, entity_id, summary, created_at
         FROM admin_audit_logs
         ORDER BY id DESC LIMIT 100`
      )
      .all();
    res.json({ logs });
  });

  // ==========================================================================
  // 3. WHATSAPP COMMUNICATION MODULE (ADMIN ONLY)
  // ==========================================================================
  app.get(
    '/api/whatsapp/recipients',
    requireAuth(['admin']),
    (_req: AuthedRequest, res: Response) => {
      const students = db
        .prepare(
          `SELECT s.id, s.student_code, s.full_name, s.father_name, s.class_id,
                  s.student_mobile, s.guardian_phone, s.status,
                  c.name AS class_name, c.section
           FROM students s
           LEFT JOIN classes c ON c.id = s.class_id
           WHERE s.status != 'Inactive'
           ORDER BY c.sort_order ASC, s.roll_number ASC, s.full_name ASC`
        )
        .all();

      const teachers = db
        .prepare(
          `SELECT id, teacher_code, full_name, designation, department, phone, email, status
           FROM teachers
           WHERE status != 'Inactive'
           ORDER BY full_name ASC`
        )
        .all();

      const classes = db
        .prepare(`SELECT id, name, section FROM classes ORDER BY sort_order ASC, name ASC, section ASC`)
        .all();

      res.json({ students, teachers, classes });
    }
  );

  app.get('/api/whatsapp/logs', requireAuth(['admin']), (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(`SELECT * FROM whatsapp_logs ORDER BY id DESC LIMIT 100`)
      .all() as Array<Record<string, unknown>>;

    const logs = rows.map((row) => ({
      ...row,
      recipients: (() => {
        try {
          return JSON.parse(String(row.recipients_json || '[]'));
        } catch {
          return [];
        }
      })(),
    }));
    res.json({ logs });
  });

  app.post('/api/whatsapp/logs', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const title = cleanString(req.body?.title, 160);
    const message = cleanString(req.body?.message, 2500);
    const recipientGroup = cleanString(req.body?.recipient_group, 80);
    const className = cleanString(req.body?.class_name, 80);
    const status = cleanString(req.body?.status, 40) || 'Prepared';
    const rawRecipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];

    if (!title || !message || !recipientGroup) {
      res.status(400).json({ error: 'Message title, content, and recipient group are required.' });
      return;
    }

    const allowedStatuses = ['Prepared', 'Opened in WhatsApp', 'Confirmed Sent'];
    const safeStatus = allowedStatuses.includes(status) ? status : 'Prepared';

    const sanitizedRecipients = rawRecipients.slice(0, 500).map((r: Record<string, unknown>) => ({
      name: cleanString(r?.name, 100),
      role: cleanString(r?.role, 30),
      phone: cleanString(r?.phone, 25),
      class_name: cleanString(r?.class_name, 40),
    }));

    const info = db
      .prepare(
        `INSERT INTO whatsapp_logs (
           title, message, recipient_group, class_name, recipients_json,
           recipient_count, status, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        title,
        message,
        recipientGroup,
        className,
        JSON.stringify(sanitizedRecipients),
        sanitizedRecipients.length,
        safeStatus,
        req.user!.name
      );

    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'WHATSAPP_LOG',
      'whatsapp',
      Number(info.lastInsertRowid),
      `${safeStatus} WhatsApp message "${title}" for ${recipientGroup} (${sanitizedRecipients.length} recipients)`
    );

    res.status(201).json({ id: Number(info.lastInsertRowid), status: safeStatus });
  });

  app.put(
    '/api/whatsapp/logs/:id/status',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      const status = cleanString(req.body?.status, 40);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid log ID.' });
        return;
      }
      if (!['Prepared', 'Opened in WhatsApp', 'Confirmed Sent'].includes(status)) {
        res.status(400).json({ error: 'Invalid status value.' });
        return;
      }

      const result = db
        .prepare(`UPDATE whatsapp_logs SET status = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(status, id);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Message log not found.' });
        return;
      }
      res.json({ success: true, status });
    }
  );

  app.delete('/api/whatsapp/logs/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid log ID.' });
      return;
    }
    db.prepare(`DELETE FROM whatsapp_logs WHERE id = ?`).run(id);
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'DELETE_WHATSAPP_LOG',
      'whatsapp',
      id,
      `Deleted WhatsApp communication log #${id}`
    );
    res.json({ success: true });
  });

  // ==========================================================================
  // 4. FEE MANAGEMENT MODULE (ADMIN FULL CRUD, STUDENT READ OWN)
  // ==========================================================================
  app.get('/api/fees', requireAuth(['admin', 'student']), (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const classId = Number(req.query.class_id);
    const statusFilter = cleanString(req.query.status, 20);
    const search = cleanString(req.query.search, 80);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (user.role === 'student') {
      conditions.push('f.student_id = ?');
      params.push(user.id);
    } else {
      if (Number.isInteger(classId) && classId > 0) {
        conditions.push('s.class_id = ?');
        params.push(classId);
      }
      if (statusFilter && ['Paid', 'Partial', 'Pending'].includes(statusFilter)) {
        conditions.push('f.status = ?');
        params.push(statusFilter);
      }
      if (search) {
        conditions.push('(s.full_name LIKE ? OR s.student_code LIKE ? OR f.receipt_no LIKE ?)');
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const fees = db
      .prepare(
        `SELECT f.*, s.student_code, s.full_name AS student_name, s.roll_number,
                s.guardian_phone, c.name AS class_name, c.section
         FROM fee_records f
         JOIN students s ON s.id = f.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         ${whereClause}
         ORDER BY f.id DESC`
      )
      .all(...params);

    res.json({ fees });
  });

  app.post('/api/fees', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const studentId = Number(req.body?.student_id);
    const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
    const feeType = cleanString(req.body?.fee_type, 80) || 'Tuition Fee';
    const amountDue = Number(req.body?.amount_due ?? 0);
    const amountPaid = Number(req.body?.amount_paid ?? 0);
    const dueDate = cleanString(req.body?.due_date, 20);
    const paymentDate = cleanString(req.body?.payment_date, 20);
    const receiptNo = cleanString(req.body?.receipt_no, 40);
    const remarks = cleanString(req.body?.remarks, 300);

    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: 'Please select a valid student.' });
      return;
    }
    if (!Number.isFinite(amountDue) || amountDue < 0 || !Number.isFinite(amountPaid) || amountPaid < 0) {
      res.status(400).json({ error: 'Amounts must be valid non-negative numbers.' });
      return;
    }

    const computedStatus =
      amountPaid >= amountDue && amountDue > 0
        ? 'Paid'
        : amountPaid > 0
        ? 'Partial'
        : 'Pending';

    const info = db
      .prepare(
        `INSERT INTO fee_records (
           student_id, academic_year, fee_type, amount_due, amount_paid,
           due_date, status, payment_date, receipt_no, remarks, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        studentId,
        academicYear,
        feeType,
        amountDue,
        amountPaid,
        dueDate,
        computedStatus,
        paymentDate,
        receiptNo,
        remarks,
        req.user!.name
      );

    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'CREATE_FEE',
      'fee',
      Number(info.lastInsertRowid),
      `Added ${feeType} record (₹${amountDue}, Paid ₹${amountPaid}) for student #${studentId}`
    );

    res.status(201).json({ id: Number(info.lastInsertRowid), status: computedStatus });
  });

  app.put('/api/fees/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid fee record ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM fee_records WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Fee record not found.' });
      return;
    }

    const feeType = cleanString(req.body?.fee_type, 80) || String(existing.fee_type);
    const academicYear = cleanString(req.body?.academic_year, 20) || String(existing.academic_year);
    const amountDue = Number(req.body?.amount_due ?? existing.amount_due);
    const amountPaid = Number(req.body?.amount_paid ?? existing.amount_paid);
    const dueDate =
      req.body?.due_date !== undefined ? cleanString(req.body.due_date, 20) : String(existing.due_date || '');
    const paymentDate =
      req.body?.payment_date !== undefined
        ? cleanString(req.body.payment_date, 20)
        : String(existing.payment_date || '');
    const receiptNo =
      req.body?.receipt_no !== undefined
        ? cleanString(req.body.receipt_no, 40)
        : String(existing.receipt_no || '');
    const remarks =
      req.body?.remarks !== undefined ? cleanString(req.body.remarks, 300) : String(existing.remarks || '');

    if (!Number.isFinite(amountDue) || amountDue < 0 || !Number.isFinite(amountPaid) || amountPaid < 0) {
      res.status(400).json({ error: 'Amounts must be valid non-negative numbers.' });
      return;
    }

    const computedStatus =
      amountPaid >= amountDue && amountDue > 0
        ? 'Paid'
        : amountPaid > 0
        ? 'Partial'
        : 'Pending';

    db.prepare(
      `UPDATE fee_records
       SET academic_year = ?, fee_type = ?, amount_due = ?, amount_paid = ?,
           due_date = ?, status = ?, payment_date = ?, receipt_no = ?, remarks = ?,
           updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      academicYear,
      feeType,
      amountDue,
      amountPaid,
      dueDate,
      computedStatus,
      paymentDate,
      receiptNo,
      remarks,
      req.user!.name,
      id
    );

    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'UPDATE_FEE',
      'fee',
      id,
      `Updated fee record #${id} (${computedStatus}, Paid ₹${amountPaid}/₹${amountDue})`
    );

    res.json({ success: true, status: computedStatus });
  });

  app.delete('/api/fees/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid fee record ID.' });
      return;
    }
    db.prepare(`DELETE FROM fee_records WHERE id = ?`).run(id);
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'DELETE_FEE',
      'fee',
      id,
      `Deleted fee record #${id}`
    );
    res.json({ success: true });
  });
}
