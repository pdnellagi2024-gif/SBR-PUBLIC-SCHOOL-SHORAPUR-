import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { computeResultGrade, generateTeacherPermanentPassword, hashPassword } from './security.ts';
import { writeAcademicPdf } from './pdfGenerator.ts';
import { UPLOADED_PDF_STUDENTS } from './importedStudentsData.ts';
import { UPLOADED_PDF_STAFF } from './importedStaffData.ts';
import {
  APP_PDF_CLASS_9_AND_10_STUDENTS,
  APP_PDF_NON_TEACHING_STAFF,
} from './importedAppPdfData.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');
export const UPLOAD_HOMEWORK_DIR = path.join(UPLOAD_ROOT, 'homework');
export const UPLOAD_MATERIALS_DIR = path.join(UPLOAD_ROOT, 'materials');
export const UPLOAD_GALLERY_DIR = path.join(UPLOAD_ROOT, 'gallery');
export const UPLOAD_PHOTOS_DIR = path.join(UPLOAD_ROOT, 'photos');
export const UPLOAD_LEAVE_DOCS_DIR = path.join(UPLOAD_ROOT, 'leave_docs');
export const UPLOAD_SIGNATURES_DIR = path.join(UPLOAD_ROOT, 'signatures');

for (const dir of [
  DATA_DIR,
  UPLOAD_ROOT,
  UPLOAD_HOMEWORK_DIR,
  UPLOAD_MATERIALS_DIR,
  UPLOAD_GALLERY_DIR,
  UPLOAD_PHOTOS_DIR,
  UPLOAD_LEAVE_DOCS_DIR,
  UPLOAD_SIGNATURES_DIR,
]) {
  fs.mkdirSync(dir, { recursive: true });
}

const dbPath = path.join(DATA_DIR, 'sbr_school.db');
export let db = new Database(dbPath);

function configureDatabasePragmas(instance: Database.Database): void {
  instance.pragma('journal_mode = WAL');
  instance.pragma('synchronous = FULL');
  instance.pragma('busy_timeout = 15000');
  instance.pragma('foreign_keys = ON');
}

configureDatabasePragmas(db);

export function flushDatabaseToDisk(): void {
  try {
    if (db && db.open) {
      db.pragma('wal_checkpoint(PASSIVE)');
    }
  } catch (err) {
    console.error('WAL checkpoint warning:', err);
  }
}

export function createDatabaseBackup(label = 'auto'): string | null {
  try {
    flushDatabaseToDisk();
    const backupDir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    const dest = path.join(backupDir, `sbr_school_${safeLabel}_${ts}.db`);
    fs.copyFileSync(dbPath, dest);
    return dest;
  } catch (err) {
    console.error('Database backup warning:', err);
    return null;
  }
}

export function ensureDatabaseConnection(): boolean {
  try {
    if (!db.open) {
      db = new Database(dbPath);
      configureDatabasePragmas(db);
    }
    db.prepare('SELECT 1').get();
    return true;
  } catch {
    try {
      db = new Database(dbPath);
      configureDatabasePragmas(db);
      db.prepare('SELECT 1').get();
      return true;
    } catch {
      return false;
    }
  }
}

export function checkDatabaseHealth(): {
  ok: boolean;
  students: number;
  teachers: number;
  classes: number;
  error?: string;
} {
  try {
    if (!ensureDatabaseConnection()) {
      return { ok: false, students: 0, teachers: 0, classes: 0, error: 'Database connection unavailable' };
    }
    const students = (db.prepare('SELECT COUNT(*) AS c FROM students').get() as { c: number }).c;
    const teachers = (db.prepare('SELECT COUNT(*) AS c FROM teachers').get() as { c: number }).c;
    const classes = (db.prepare('SELECT COUNT(*) AS c FROM classes').get() as { c: number }).c;
    return { ok: true, students, teachers, classes };
  } catch (err) {
    return {
      ok: false,
      students: 0,
      teachers: 0,
      classes: 0,
      error: err instanceof Error ? err.message : 'Database health check failed',
    };
  }
}

export function checkpointAndCloseDatabase(): void {
  try {
    if (db && db.open) {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
    }
  } catch (err) {
    console.error('Database shutdown checkpoint warning:', err);
  }
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      section TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      class_teacher_id INTEGER,
      room_no TEXT NOT NULL DEFAULT '',
      UNIQUE(name, section)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      roll_number INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      dob TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL DEFAULT 'Not Specified',
      guardian_name TEXT NOT NULL DEFAULT '',
      guardian_phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      blood_group TEXT NOT NULL DEFAULT '',
      admission_date TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      subject_specialization TEXT NOT NULL,
      qualification TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      assigned_class_ids TEXT NOT NULL DEFAULT '[]',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS administrators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      designation TEXT NOT NULL DEFAULT 'School Administrator',
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Absent', 'Leave')),
      remarks TEXT NOT NULL DEFAULT '',
      marked_by_id INTEGER NOT NULL DEFAULT 0,
      marked_by_role TEXT NOT NULL DEFAULT 'teacher',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, date),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      assigned_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      attachment_filename TEXT,
      attachment_original_name TEXT,
      teacher_id INTEGER,
      teacher_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('School Announcement', 'Examination', 'Holiday', 'Meeting', 'Admission', 'Important Info')),
      target_audience TEXT NOT NULL DEFAULT 'All' CHECK(target_audience IN ('All', 'Students', 'Teachers', 'Class')),
      class_id INTEGER,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      published_by_name TEXT NOT NULL,
      published_by_role TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS timetables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      day_of_week TEXT NOT NULL CHECK(day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday')),
      period_number INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      teacher_name TEXT NOT NULL DEFAULT '',
      is_break INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS examinations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_name TEXT NOT NULL,
      class_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      max_marks INTEGER NOT NULL DEFAULT 100,
      room_no TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      exam_name TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      subjects_json TEXT NOT NULL,
      total_max INTEGER NOT NULL,
      total_obtained INTEGER NOT NULL,
      percentage REAL NOT NULL,
      grade TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Pass', 'Fail')),
      remarks TEXT NOT NULL DEFAULT '',
      published_by TEXT NOT NULL DEFAULT 'Examination Cell',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, exam_name, academic_year),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS study_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER,
      subject TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      file_filename TEXT NOT NULL,
      file_original_name TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      uploaded_by_name TEXT NOT NULL,
      uploaded_by_role TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gallery (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN (
        'School Functions',
        'Annual Day',
        'Independence Day',
        'Republic Day',
        'Sports Activities',
        'Cultural Programmes',
        'Classroom Activities',
        'Educational Trips'
      )),
      description TEXT NOT NULL,
      event_date TEXT NOT NULL,
      image_url TEXT NOT NULL,
      uploaded_by TEXT NOT NULL DEFAULT 'School Administration',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS school_info (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      school_name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      location TEXT NOT NULL,
      established_year TEXT NOT NULL,
      affiliation TEXT NOT NULL,
      about TEXT NOT NULL,
      vision TEXT NOT NULL,
      mission TEXT NOT NULL,
      principal_name TEXT NOT NULL,
      principal_qualification TEXT NOT NULL,
      principal_message TEXT NOT NULL,
      facilities_json TEXT NOT NULL,
      academic_activities_json TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      website TEXT NOT NULL,
      address TEXT NOT NULL,
      office_hours TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      user_code TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'teacher', 'admin')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS revoked_sessions (
      token_hash TEXT PRIMARY KEY,
      revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS designations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT 'Teaching',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teacher_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Absent', 'Half Day', 'Leave')),
      remarks TEXT NOT NULL DEFAULT '',
      marked_by_id INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(teacher_id, date),
      FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS non_teaching_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      designation TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT '',
      dob TEXT NOT NULL DEFAULT '',
      contact_number TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      date_of_joining TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      employment_status TEXT NOT NULL DEFAULT 'Active' CHECK(employment_status IN ('Active', 'On Leave', 'Inactive', 'Resigned')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS non_teaching_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Present', 'Absent', 'Half Day', 'Leave')),
      remarks TEXT NOT NULL DEFAULT '',
      marked_by_id INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(staff_id, date),
      FOREIGN KEY (staff_id) REFERENCES non_teaching_staff(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS work_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      work_assigned TEXT NOT NULL,
      date_assigned TEXT NOT NULL,
      deadline TEXT NOT NULL DEFAULT '',
      assigned_by TEXT NOT NULL DEFAULT '',
      work_status TEXT NOT NULL DEFAULT 'Pending' CHECK(work_status IN ('Pending', 'In Progress', 'Completed')),
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (staff_id) REFERENCES non_teaching_staff(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS staff_leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_type TEXT NOT NULL CHECK(staff_type IN ('teaching', 'non_teaching')),
      staff_id INTEGER NOT NULL,
      staff_code TEXT NOT NULL,
      staff_name TEXT NOT NULL,
      designation TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      leave_type TEXT NOT NULL,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      total_days INTEGER NOT NULL,
      reason TEXT NOT NULL,
      application_date TEXT NOT NULL,
      supporting_doc_filename TEXT NOT NULL DEFAULT '',
      supporting_doc_original_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Approved', 'Rejected', 'Cancelled')),
      approved_by TEXT NOT NULL DEFAULT '',
      approval_date TEXT NOT NULL DEFAULT '',
      approval_remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_leave_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      leave_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      previous_status TEXT NOT NULL DEFAULT '',
      new_status TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (leave_id) REFERENCES staff_leaves(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS leave_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      leave_type TEXT NOT NULL UNIQUE,
      max_days_per_year INTEGER,
      requires_document INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hall_ticket_exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_name TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      exam_type TEXT NOT NULL DEFAULT 'Mid-Term Examination',
      class_id INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      issue_date TEXT NOT NULL DEFAULT '',
      exam_center TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      timetable_version INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS hall_ticket_timetable (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ht_exam_id INTEGER NOT NULL,
      subject_name TEXT NOT NULL,
      subject_code TEXT NOT NULL DEFAULT '',
      exam_date TEXT NOT NULL,
      exam_day TEXT NOT NULL DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      max_marks INTEGER NOT NULL DEFAULT 100,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (ht_exam_id) REFERENCES hall_ticket_exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hall_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ht_exam_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      hall_ticket_number TEXT NOT NULL UNIQUE,
      roll_number_snapshot INTEGER NOT NULL DEFAULT 0,
      timetable_version_snapshot INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Generated' CHECK(status IN ('Generated', 'Revoked')),
      issue_date TEXT NOT NULL DEFAULT '',
      generated_by TEXT NOT NULL DEFAULT '',
      generated_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(ht_exam_id, student_id),
      FOREIGN KEY (ht_exam_id) REFERENCES hall_ticket_exams(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL CHECK(role IN ('student', 'teacher', 'admin')),
      user_id INTEGER NOT NULL,
      user_code TEXT NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      contact_type TEXT NOT NULL DEFAULT 'mobile',
      contact_value TEXT NOT NULL DEFAULT '',
      otp_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending Admin Approval' CHECK(status IN ('OTP Sent', 'Pending Admin Approval', 'Approved', 'Completed', 'Expired', 'Locked')),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      recipient_group TEXT NOT NULL,
      class_name TEXT NOT NULL DEFAULT '',
      recipients_json TEXT NOT NULL DEFAULT '[]',
      recipient_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Prepared' CHECK(status IN ('Prepared', 'Opened in WhatsApp', 'Confirmed Sent')),
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      fee_type TEXT NOT NULL DEFAULT 'Tuition Fee',
      amount_due REAL NOT NULL DEFAULT 0,
      amount_paid REAL NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Paid', 'Partial', 'Pending')),
      payment_date TEXT NOT NULL DEFAULT '',
      receipt_no TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_code TEXT NOT NULL DEFAULT '',
      admin_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      total_annual_fee REAL NOT NULL DEFAULT 0 CHECK(total_annual_fee >= 0),
      total_paid REAL NOT NULL DEFAULT 0 CHECK(total_paid >= 0),
      pending_balance REAL NOT NULL DEFAULT 0 CHECK(pending_balance >= 0),
      fee_status TEXT NOT NULL DEFAULT 'Unassigned' CHECK(fee_status IN ('Paid', 'Partial', 'Pending', 'Unassigned')),
      due_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, academic_year),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fee_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_uid TEXT NOT NULL UNIQUE,
      receipt_no TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      student_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      fee_category TEXT NOT NULL DEFAULT 'Tuition Fee',
      amount REAL NOT NULL CHECK(amount > 0),
      payment_date TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'Cash' CHECK(payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card')),
      reference_no TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      collected_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sync_metadata (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT NOT NULL DEFAULT '',
      last_synced_by TEXT NOT NULL DEFAULT '',
      hydrated_from_cloud INTEGER NOT NULL DEFAULT 0,
      container_instance_id TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT OR IGNORE INTO sync_metadata (id, revision, hydrated_from_cloud) VALUES (1, 0, 0);

    CREATE TABLE IF NOT EXISTS star_of_the_week_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      submission_deadline TEXT NOT NULL DEFAULT '15:15',
      is_submission_open INTEGER NOT NULL DEFAULT 1,
      enforce_deadline INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT OR IGNORE INTO star_of_the_week_settings (id, submission_deadline, is_submission_open, enforce_deadline)
    VALUES (1, '15:15', 1, 1);

    CREATE TABLE IF NOT EXISTS star_of_the_week (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      class_id INTEGER NOT NULL,
      week_start TEXT NOT NULL,
      week_end TEXT NOT NULL,
      week_label TEXT NOT NULL DEFAULT '',
      criteria_classwork TEXT NOT NULL DEFAULT '',
      criteria_test_scores TEXT NOT NULL DEFAULT '',
      criteria_improvement TEXT NOT NULL DEFAULT '',
      criteria_participation TEXT NOT NULL DEFAULT '',
      achievements TEXT NOT NULL DEFAULT '',
      appreciation_message TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      photo_data_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Approved', 'Rejected', 'Published')),
      nominated_by_role TEXT NOT NULL DEFAULT 'teacher',
      nominated_by_id INTEGER NOT NULL DEFAULT 0,
      nominated_by_name TEXT NOT NULL DEFAULT '',
      approved_by_name TEXT NOT NULL DEFAULT '',
      published_at TEXT NOT NULL DEFAULT '',
      notification_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transport_buses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bus_number TEXT NOT NULL UNIQUE,
      registration_number TEXT NOT NULL UNIQUE,
      bus_name TEXT NOT NULL DEFAULT '',
      route_name TEXT NOT NULL DEFAULT '',
      driver_name TEXT NOT NULL DEFAULT '',
      driver_mobile TEXT NOT NULL DEFAULT '',
      conductor_name TEXT NOT NULL DEFAULT '',
      conductor_mobile TEXT NOT NULL DEFAULT '',
      seating_capacity INTEGER NOT NULL DEFAULT 0 CHECK(seating_capacity >= 0),
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive', 'Under Maintenance')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transport_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      route_number TEXT NOT NULL UNIQUE,
      route_name TEXT NOT NULL,
      starting_point TEXT NOT NULL,
      destination TEXT NOT NULL DEFAULT 'SBR Public School, Shorapur',
      stops_json TEXT NOT NULL DEFAULT '[]',
      distance_km REAL NOT NULL DEFAULT 0 CHECK(distance_km >= 0),
      bus_id INTEGER,
      monthly_fee REAL NOT NULL DEFAULT 0 CHECK(monthly_fee >= 0),
      annual_fee REAL NOT NULL DEFAULT 0 CHECK(annual_fee >= 0),
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (bus_id) REFERENCES transport_buses(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS student_transport (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL UNIQUE,
      bus_id INTEGER,
      route_id INTEGER,
      boarding_point TEXT NOT NULL DEFAULT '',
      distance_km REAL NOT NULL DEFAULT 0 CHECK(distance_km >= 0),
      parent_name TEXT NOT NULL DEFAULT '',
      parent_mobile TEXT NOT NULL DEFAULT '',
      alt_contact_number TEXT NOT NULL DEFAULT '',
      monthly_fee REAL NOT NULL DEFAULT 0 CHECK(monthly_fee >= 0),
      annual_fee REAL NOT NULL DEFAULT 0 CHECK(annual_fee >= 0),
      transport_status TEXT NOT NULL DEFAULT 'Using Bus' CHECK(transport_status IN ('Using Bus', 'Not Using Bus')),
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      remarks TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (bus_id) REFERENCES transport_buses(id) ON DELETE SET NULL,
      FOREIGN KEY (route_id) REFERENCES transport_routes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transport_fee_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      total_transport_fee REAL NOT NULL DEFAULT 0 CHECK(total_transport_fee >= 0),
      total_paid REAL NOT NULL DEFAULT 0 CHECK(total_paid >= 0),
      pending_amount REAL NOT NULL DEFAULT 0 CHECK(pending_amount >= 0),
      fee_status TEXT NOT NULL DEFAULT 'Unassigned' CHECK(fee_status IN ('Paid', 'Partial', 'Pending', 'Unassigned')),
      notes TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, academic_year),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transport_fee_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL,
      bus_id INTEGER,
      route_id INTEGER,
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      amount_paid REAL NOT NULL CHECK(amount_paid > 0),
      payment_date TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'Cash' CHECK(payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card')),
      reference_no TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      collected_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      FOREIGN KEY (bus_id) REFERENCES transport_buses(id) ON DELETE SET NULL,
      FOREIGN KEY (route_id) REFERENCES transport_routes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transport_fuel_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bus_id INTEGER NOT NULL,
      filling_date TEXT NOT NULL,
      fuel_type TEXT NOT NULL DEFAULT 'Diesel' CHECK(fuel_type IN ('Diesel', 'Petrol', 'CNG', 'Electric')),
      quantity_litres REAL NOT NULL CHECK(quantity_litres > 0),
      rate_per_litre REAL NOT NULL CHECK(rate_per_litre >= 0),
      total_amount REAL NOT NULL CHECK(total_amount >= 0),
      odometer_km REAL NOT NULL DEFAULT 0 CHECK(odometer_km >= 0),
      fuel_station TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (bus_id) REFERENCES transport_buses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transport_maintenance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bus_id INTEGER NOT NULL,
      service_date TEXT NOT NULL,
      odometer_km REAL NOT NULL DEFAULT 0 CHECK(odometer_km >= 0),
      service_type TEXT NOT NULL DEFAULT 'Regular Service',
      description TEXT NOT NULL DEFAULT '',
      spare_parts TEXT NOT NULL DEFAULT '',
      service_centre TEXT NOT NULL DEFAULT '',
      service_cost REAL NOT NULL DEFAULT 0 CHECK(service_cost >= 0),
      next_service_due_date TEXT NOT NULL DEFAULT '',
      next_service_due_km REAL NOT NULL DEFAULT 0 CHECK(next_service_due_km >= 0),
      remarks TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (bus_id) REFERENCES transport_buses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS digital_signatures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_role TEXT NOT NULL CHECK(owner_role IN ('teacher', 'admin')),
      owner_id INTEGER NOT NULL,
      owner_code TEXT NOT NULL DEFAULT '',
      owner_name TEXT NOT NULL DEFAULT '',
      signature_slot TEXT NOT NULL CHECK(signature_slot IN ('teacher', 'coordinator', 'headmaster')),
      designation TEXT NOT NULL DEFAULT '',
      file_url TEXT NOT NULL DEFAULT '',
      firebase_storage_url TEXT NOT NULL DEFAULT '',
      firebase_storage_path TEXT NOT NULL DEFAULT '',
      signature_data_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(owner_role, owner_id, signature_slot)
    );

    CREATE TABLE IF NOT EXISTS app_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_digital_sig_owner ON digital_signatures(owner_role, owner_id, signature_slot);
    CREATE INDEX IF NOT EXISTS idx_digital_sig_slot ON digital_signatures(signature_slot);

    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON attendance(class_id, date);
    CREATE INDEX IF NOT EXISTS idx_attendance_student_date ON attendance(student_id, date);
    CREATE INDEX IF NOT EXISTS idx_homework_class ON homework(class_id);
    CREATE INDEX IF NOT EXISTS idx_timetable_class_day ON timetables(class_id, day_of_week);
    CREATE INDEX IF NOT EXISTS idx_results_student ON results(student_id);
    CREATE INDEX IF NOT EXISTS idx_teacher_att_date ON teacher_attendance(date);
    CREATE INDEX IF NOT EXISTS idx_nt_att_date ON non_teaching_attendance(date);
    CREATE INDEX IF NOT EXISTS idx_work_staff ON work_assignments(staff_id);
    CREATE INDEX IF NOT EXISTS idx_staff_leaves_staff ON staff_leaves(staff_type, staff_id);
    CREATE INDEX IF NOT EXISTS idx_staff_leaves_dates ON staff_leaves(from_date, to_date);
    CREATE INDEX IF NOT EXISTS idx_staff_leaves_status ON staff_leaves(status);
    CREATE INDEX IF NOT EXISTS idx_ht_exams_class ON hall_ticket_exams(class_id);
    CREATE INDEX IF NOT EXISTS idx_ht_tt_exam ON hall_ticket_timetable(ht_exam_id, exam_date);
    CREATE INDEX IF NOT EXISTS idx_ht_tickets_exam ON hall_tickets(ht_exam_id);
    CREATE INDEX IF NOT EXISTS idx_ht_tickets_student ON hall_tickets(student_id);
    CREATE INDEX IF NOT EXISTS idx_pwd_reset_user ON password_reset_otps(role, user_id, used);
    CREATE INDEX IF NOT EXISTS idx_fee_student ON fee_records(student_id);
    CREATE INDEX IF NOT EXISTS idx_sotw_week ON star_of_the_week(week_start, status);
    CREATE INDEX IF NOT EXISTS idx_sotw_class ON star_of_the_week(class_id, week_start);
    CREATE INDEX IF NOT EXISTS idx_sotw_student ON star_of_the_week(student_id);
    CREATE INDEX IF NOT EXISTS idx_fee_accounts_student_year ON fee_accounts(student_id, academic_year);
    CREATE INDEX IF NOT EXISTS idx_fee_payments_student_year ON fee_payments(student_id, academic_year);
    CREATE INDEX IF NOT EXISTS idx_fee_payments_date ON fee_payments(payment_date DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transport_routes_bus ON transport_routes(bus_id);
    CREATE INDEX IF NOT EXISTS idx_student_transport_bus ON student_transport(bus_id);
    CREATE INDEX IF NOT EXISTS idx_student_transport_route ON student_transport(route_id);
    CREATE INDEX IF NOT EXISTS idx_student_transport_status ON student_transport(transport_status);
    CREATE INDEX IF NOT EXISTS idx_transport_fee_acc_student_year ON transport_fee_accounts(student_id, academic_year);
    CREATE INDEX IF NOT EXISTS idx_transport_fee_pay_student_year ON transport_fee_payments(student_id, academic_year);
    CREATE INDEX IF NOT EXISTS idx_transport_fee_pay_date ON transport_fee_payments(payment_date DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_transport_fuel_bus_date ON transport_fuel_logs(bus_id, filling_date DESC);
    CREATE INDEX IF NOT EXISTS idx_transport_maint_bus_date ON transport_maintenance(bus_id, service_date DESC);
  `);

  runAdditiveMigrations();
  ensureSyncMetadataColumns();
  seedInitialDataIfEmpty();
  syncVerifiedOfficialSchoolInfo();
  ensureStandardDesignations();
  ensureStandardSchoolClasses();
  importUploadedPdfStudents();
  importUploadedPdfStaff();
  cleanupDummyRecordsAndImportAppPdf();
  migrateLegacyFeeRecordsIfNeeded();
  runTeacherPermanentPasswordMigration2026();
}

function ensureSyncMetadataColumns(): void {
  try {
    const cols = (
      db.prepare(`PRAGMA table_info(sync_metadata)`).all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (!cols.includes('container_instance_id')) {
      db.exec(`ALTER TABLE sync_metadata ADD COLUMN container_instance_id TEXT NOT NULL DEFAULT ''`);
    }
    db.prepare(`INSERT OR IGNORE INTO sync_metadata (id, revision, hydrated_from_cloud) VALUES (1, 0, 0)`).run();
    const row = db
      .prepare(`SELECT container_instance_id FROM sync_metadata WHERE id = 1`)
      .get() as { container_instance_id?: string } | undefined;
    if (!row?.container_instance_id) {
      const generatedId = `sbr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      db.prepare(`UPDATE sync_metadata SET container_instance_id = ? WHERE id = 1`).run(generatedId);
    }
    const sotwCols = (
      db.prepare(`PRAGMA table_info(star_of_the_week)`).all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (sotwCols.length > 0 && !sotwCols.includes('photo_data_url')) {
      db.exec(`ALTER TABLE star_of_the_week ADD COLUMN photo_data_url TEXT NOT NULL DEFAULT ''`);
    }
  } catch (err) {
    console.error('ensureSyncMetadataColumns warning:', err);
  }
}

export function getSyncMetadata(): {
  revision: number;
  last_synced_at: string;
  last_synced_by: string;
  hydrated_from_cloud: number;
  container_instance_id: string;
  updated_at: string;
} {
  ensureSyncMetadataColumns();
  return db.prepare(`SELECT * FROM sync_metadata WHERE id = 1`).get() as {
    revision: number;
    last_synced_at: string;
    last_synced_by: string;
    hydrated_from_cloud: number;
    container_instance_id: string;
    updated_at: string;
  };
}

export function bumpDataRevision(): number {
  try {
    ensureSyncMetadataColumns();
    db.prepare(`UPDATE sync_metadata SET revision = revision + 1, updated_at = datetime('now') WHERE id = 1`).run();
    flushDatabaseToDisk();
    const row = db.prepare(`SELECT revision FROM sync_metadata WHERE id = 1`).get() as { revision: number };
    return row?.revision ?? 1;
  } catch (err) {
    console.error('bumpDataRevision warning:', err);
    return 0;
  }
}

function migrateLegacyFeeRecordsIfNeeded(): void {
  try {
    const legacyCount = (db.prepare(`SELECT COUNT(*) AS c FROM fee_records`).get() as { c: number }).c;
    const newAccountCount = (db.prepare(`SELECT COUNT(*) AS c FROM fee_accounts`).get() as { c: number }).c;
    const newPaymentCount = (db.prepare(`SELECT COUNT(*) AS c FROM fee_payments`).get() as { c: number }).c;
    if (legacyCount === 0 || newAccountCount > 0 || newPaymentCount > 0) return;

    const legacyRows = db
      .prepare(
        `SELECT f.*, s.class_id FROM fee_records f
         JOIN students s ON s.id = f.student_id
         ORDER BY f.id ASC`
      )
      .all() as Array<{
      id: number;
      student_id: number;
      class_id: number;
      academic_year: string;
      fee_type: string;
      amount_due: number;
      amount_paid: number;
      due_date: string;
      payment_date: string;
      receipt_no: string;
      remarks: string;
      updated_by: string;
    }>;

    const tx = db.transaction(() => {
      const dueMap = new Map<string, { studentId: number; academicYear: string; totalDue: number; dueDate: string }>();
      let seq = 1;
      for (const row of legacyRows) {
        const year = row.academic_year || '2026-2027';
        const key = `${row.student_id}:${year}`;
        const prev = dueMap.get(key) || {
          studentId: row.student_id,
          academicYear: year,
          totalDue: 0,
          dueDate: row.due_date || '',
        };
        prev.totalDue += Number(row.amount_due || 0);
        if (!prev.dueDate && row.due_date) prev.dueDate = row.due_date;
        dueMap.set(key, prev);

        if (Number(row.amount_paid || 0) > 0) {
          const txnUid = `TXN-LEGACY-${row.id}`;
          const rcpNo = row.receipt_no?.trim() || `SBR-RCP-LEGACY-${String(seq++).padStart(4, '0')}`;
          db.prepare(
            `INSERT OR IGNORE INTO fee_payments (
               transaction_uid, receipt_no, idempotency_key, student_id, class_id,
               academic_year, fee_category, amount, payment_date, payment_mode,
               reference_no, remarks, collected_by
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Cash', '', ?, ?)`
          ).run(
            txnUid,
            rcpNo,
            txnUid,
            row.student_id,
            row.class_id,
            year,
            row.fee_type || 'Tuition Fee',
            Number(row.amount_paid),
            row.payment_date || new Date().toISOString().slice(0, 10),
            row.remarks || '',
            row.updated_by || 'School Administration'
          );
        }
      }

      for (const item of dueMap.values()) {
        const paidRow = db
          .prepare(
            `SELECT COALESCE(SUM(amount), 0) AS total_paid FROM fee_payments WHERE student_id = ? AND academic_year = ?`
          )
          .get(item.studentId, item.academicYear) as { total_paid: number };
        const totalPaid = Number(paidRow?.total_paid || 0);
        const pending = Math.max(0, item.totalDue - totalPaid);
        const status =
          item.totalDue <= 0 && totalPaid <= 0
            ? 'Unassigned'
            : totalPaid >= item.totalDue && item.totalDue > 0
            ? 'Paid'
            : totalPaid > 0
            ? 'Partial'
            : 'Pending';

        db.prepare(
          `INSERT OR REPLACE INTO fee_accounts (
             student_id, academic_year, total_annual_fee, total_paid, pending_balance,
             fee_status, due_date, updated_by, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Migration', datetime('now'))`
        ).run(item.studentId, item.academicYear, item.totalDue, totalPaid, pending, status, item.dueDate);
      }
    });
    tx();
  } catch (err) {
    console.error('Legacy fee migration warning:', err);
  }
}

export function logAdminAudit(
  adminCode: string,
  adminName: string,
  action: string,
  entityType: string,
  entityId: string | number,
  summary: string
): void {
  try {
    db.prepare(
      `INSERT INTO admin_audit_logs (admin_code, admin_name, action, entity_type, entity_id, summary)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(adminCode, adminName, action, entityType, String(entityId ?? ''), summary);
  } catch (err) {
    console.error('Audit log warning:', err);
  }
}

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function runAdditiveMigrations(): void {
  // Expand notifications category CHECK constraint to include 'Admission' while preserving all existing notices
  const notifSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications'")
    .get() as { sql?: string } | undefined;
  if (notifSchema?.sql && !notifSchema.sql.includes("'Admission'")) {
    const migrateNotifications = db.transaction(() => {
      db.exec(`
        CREATE TABLE notifications_migrated (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          category TEXT NOT NULL CHECK(category IN ('School Announcement', 'Examination', 'Holiday', 'Meeting', 'Admission', 'Important Info')),
          target_audience TEXT NOT NULL DEFAULT 'All' CHECK(target_audience IN ('All', 'Students', 'Teachers', 'Class')),
          class_id INTEGER,
          is_pinned INTEGER NOT NULL DEFAULT 0,
          published_by_name TEXT NOT NULL,
          published_by_role TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO notifications_migrated (id, title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role, created_at)
        SELECT id, title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role, created_at FROM notifications;
        DROP TABLE notifications;
        ALTER TABLE notifications_migrated RENAME TO notifications;
      `);
    });
    migrateNotifications();
  }

  // Expand students table safely while preserving all existing rows
  ensureColumn('students', 'admission_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'father_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'mother_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'religion', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'caste', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'previous_school', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'previous_class', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'photo_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'additional_info', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'status', "TEXT NOT NULL DEFAULT 'Active'");
  ensureColumn('students', 'student_mobile', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'email', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('students', 'academic_year', "TEXT NOT NULL DEFAULT '2026-2027'");

  // Backfill admission_number and father_name on pre-existing rows without overwriting user data
  db.exec(`
    UPDATE students SET admission_number = student_code WHERE TRIM(admission_number) = '';
    UPDATE students SET father_name = guardian_name WHERE TRIM(father_name) = '' AND TRIM(guardian_name) != '';
    UPDATE students SET status = 'Active' WHERE TRIM(status) = '';
    UPDATE students SET academic_year = '2026-2027' WHERE TRIM(academic_year) = '';
  `);

  // Expand teachers table safely
  ensureColumn('teachers', 'designation', "TEXT NOT NULL DEFAULT 'Assistant Teacher'");
  ensureColumn('teachers', 'department', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('teachers', 'address', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('teachers', 'date_of_joining', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('teachers', 'photo_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('teachers', 'status', "TEXT NOT NULL DEFAULT 'Active'");
  ensureColumn('teachers', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');

  // Expand star_of_the_week table safely with Month, Week, and Academic Year
  ensureColumn('star_of_the_week', 'selected_month', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('star_of_the_week', 'week_of_month', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('star_of_the_week', 'academic_year', "TEXT NOT NULL DEFAULT '2026-2027'");

  // Migrate digital_signatures table so only Class Teacher ('teacher'), Coordinator ('coordinator'),
  // and Headmaster ('headmaster') slots exist — removing Administrator signatures while preserving
  // all saved signatures belonging to other authorized roles (mapping legacy 'principal' -> 'headmaster').
  const sigSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'digital_signatures'")
    .get() as { sql?: string } | undefined;
  if (sigSchema?.sql && (sigSchema.sql.includes("'administrator'") || !sigSchema.sql.includes("'coordinator'"))) {
    const migrateSignatures = db.transaction(() => {
      db.exec(`
        CREATE TABLE digital_signatures_migrated (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          owner_role TEXT NOT NULL CHECK(owner_role IN ('teacher', 'admin')),
          owner_id INTEGER NOT NULL,
          owner_code TEXT NOT NULL DEFAULT '',
          owner_name TEXT NOT NULL DEFAULT '',
          signature_slot TEXT NOT NULL CHECK(signature_slot IN ('teacher', 'coordinator', 'headmaster')),
          designation TEXT NOT NULL DEFAULT '',
          file_url TEXT NOT NULL DEFAULT '',
          firebase_storage_url TEXT NOT NULL DEFAULT '',
          firebase_storage_path TEXT NOT NULL DEFAULT '',
          signature_data_url TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(owner_role, owner_id, signature_slot)
        );
        INSERT OR IGNORE INTO digital_signatures_migrated (
          id, owner_role, owner_id, owner_code, owner_name, signature_slot,
          designation, file_url, firebase_storage_url, firebase_storage_path,
          signature_data_url, created_at, updated_at
        )
        SELECT
          id, owner_role, owner_id, owner_code, owner_name,
          CASE WHEN signature_slot = 'principal' THEN 'headmaster' ELSE signature_slot END,
          CASE WHEN signature_slot = 'principal' THEN 'Headmaster' ELSE designation END,
          file_url, firebase_storage_url, firebase_storage_path,
          signature_data_url, created_at, updated_at
        FROM digital_signatures
        WHERE signature_slot IN ('teacher', 'principal', 'coordinator', 'headmaster');
        DROP TABLE digital_signatures;
        ALTER TABLE digital_signatures_migrated RENAME TO digital_signatures;
        CREATE INDEX IF NOT EXISTS idx_digital_sig_owner ON digital_signatures(owner_role, owner_id, signature_slot);
        CREATE INDEX IF NOT EXISTS idx_digital_sig_slot ON digital_signatures(signature_slot);
      `);
    });
    migrateSignatures();
  }

  // Expand non_teaching_staff table safely
  ensureColumn('non_teaching_staff', 'department', "TEXT NOT NULL DEFAULT 'School'");
  ensureColumn('non_teaching_staff', 'email', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('non_teaching_staff', 'notes', "TEXT NOT NULL DEFAULT ''");

  // Expand administrators table with phone for password recovery
  ensureColumn('administrators', 'phone', "TEXT NOT NULL DEFAULT '7795315210'");

  // Expand classes table with sort_order for Montessori..Class 10 ordering
  ensureColumn('classes', 'sort_order', 'INTEGER NOT NULL DEFAULT 100');

  // Expand school_info table with verified official fields & media customization
  ensureColumn('school_info', 'motto', "TEXT NOT NULL DEFAULT 'Quality Education, Strong Values, Bright Futures.'");
  ensureColumn('school_info', 'whatsapp', "TEXT NOT NULL DEFAULT '7795315210'");
  ensureColumn('school_info', 'weekly_holiday', "TEXT NOT NULL DEFAULT 'Monday'");
  ensureColumn('school_info', 'official_info_synced', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('school_info', 'poster_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('school_info', 'logo_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('school_info', 'achievements_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('school_info', 'dummy_cleaned', 'INTEGER NOT NULL DEFAULT 0');
}

/**
 * One-time idempotent migration that sets every existing teacher's permanent password
 * to FIRST FOUR LETTERS OF NAME IN CAPITAL LETTERS + "@2026" (hashed via scrypt)
 * and sets must_change_password = 0 so teachers log in directly without any password change screen.
 * Never touches students or administrators, and never creates duplicate accounts.
 */
export function runTeacherPermanentPasswordMigration2026(): void {
  const MIGRATION_KEY = 'teacher_permanent_passwords_2026_v2';
  try {
    const alreadyApplied = db
      .prepare(`SELECT key FROM app_migrations WHERE key = ?`)
      .get(MIGRATION_KEY) as { key: string } | undefined;
    if (alreadyApplied) {
      // Ensure must_change_password never lingers as 1 for any teacher
      db.prepare(`UPDATE teachers SET must_change_password = 0 WHERE must_change_password != 0`).run();
      return;
    }

    const teachers = db
      .prepare(`SELECT id, teacher_code, full_name FROM teachers ORDER BY id ASC`)
      .all() as Array<{ id: number; teacher_code: string; full_name: string }>;

    const tx = db.transaction(() => {
      const updateStmt = db.prepare(
        `UPDATE teachers SET password_hash = ?, must_change_password = 0 WHERE id = ?`
      );
      for (const t of teachers) {
        const permanentPassword = generateTeacherPermanentPassword(t.full_name, t.teacher_code);
        updateStmt.run(hashPassword(permanentPassword), t.id);
      }
      // Invalidate stale teacher sessions once so teachers re-authenticate cleanly with permanent format
      db.prepare(`DELETE FROM sessions WHERE role = 'teacher'`).run();
      db.prepare(`INSERT OR IGNORE INTO app_migrations (key) VALUES (?)`).run(MIGRATION_KEY);
    });

    tx();
    bumpDataRevision();
    flushDatabaseToDisk();
  } catch (err) {
    console.error('runTeacherPermanentPasswordMigration2026 warning:', err);
  }
}

function cleanupDummyRecordsAndImportAppPdf(): void {
  const info = db
    .prepare('SELECT id, dummy_cleaned, achievements_json FROM school_info WHERE id = 1')
    .get() as { id: number; dummy_cleaned: number; achievements_json: string } | undefined;

  if (!info || info.dummy_cleaned === 1) return;

  const runMigration = db.transaction(() => {
    // 1. Identify and remove ONLY the 12 initial demo/dummy students (SBR-STU-1001..SBR-STU-1012)
    // and their fake academic records (results, attendance, hall_tickets, sessions).
    const dummyCodes = [
      'SBR-STU-1001',
      'SBR-STU-1002',
      'SBR-STU-1003',
      'SBR-STU-1004',
      'SBR-STU-1005',
      'SBR-STU-1006',
      'SBR-STU-1007',
      'SBR-STU-1008',
      'SBR-STU-1009',
      'SBR-STU-1010',
      'SBR-STU-1011',
      'SBR-STU-1012',
    ];
    const dummyStudentRows = db
      .prepare(
        `SELECT id FROM students WHERE student_code IN (${dummyCodes.map(() => '?').join(',')})`
      )
      .all(...dummyCodes) as Array<{ id: number }>;

    for (const row of dummyStudentRows) {
      db.prepare("DELETE FROM sessions WHERE role = 'student' AND user_id = ?").run(row.id);
      db.prepare('DELETE FROM results WHERE student_id = ?').run(row.id);
      db.prepare('DELETE FROM attendance WHERE student_id = ?').run(row.id);
      db.prepare('DELETE FROM hall_tickets WHERE student_id = ?').run(row.id);
      db.prepare('DELETE FROM students WHERE id = ?').run(row.id);
    }

    // 2. Identify and remove ONLY the initial demo/dummy teachers (SBR-TCH-102, 103, 104, and SBR-TCH-101 if unedited)
    // Preserves SBR-TCH-01 (Shri Prakash) and all genuine imported SBR-PT-* and SBR-HS-* staff!
    const dummyTeacherCodes = ['SBR-TCH-101', 'SBR-TCH-102', 'SBR-TCH-103', 'SBR-TCH-104'];
    const dummyTeacherRows = db
      .prepare(
        `SELECT id FROM teachers WHERE teacher_code IN (${dummyTeacherCodes.map(() => '?').join(',')})`
      )
      .all(...dummyTeacherCodes) as Array<{ id: number }>;

    for (const t of dummyTeacherRows) {
      db.prepare('UPDATE classes SET class_teacher_id = NULL WHERE class_teacher_id = ?').run(t.id);
      db.prepare("DELETE FROM sessions WHERE role = 'teacher' AND user_id = ?").run(t.id);
      db.prepare('DELETE FROM teacher_attendance WHERE teacher_id = ?').run(t.id);
      db.prepare("DELETE FROM staff_leaves WHERE staff_type = 'teaching' AND staff_id = ?").run(t.id);
      db.prepare('DELETE FROM teachers WHERE id = ?').run(t.id);
    }

    // Clear invented demo teacher names from seeded timetables / materials
    const fakeTeacherNames = [
      'Prof. Rajeshwari Deshmukh',
      'Prof. Raghavendra Deshmukh',
      'Mr. Mallikarjun Biradar',
      'Mrs. Sunita Kulkarni',
      'Mr. Sharanappa Gowda',
    ];
    db.prepare(
      `UPDATE timetables SET teacher_name = 'Assigned Subject Teacher'
       WHERE teacher_name IN (${fakeTeacherNames.map(() => '?').join(',')})`
    ).run(...fakeTeacherNames);
    db.prepare(
      `UPDATE study_materials SET uploaded_by_name = 'School Faculty'
       WHERE uploaded_by_name IN (${fakeTeacherNames.map(() => '?').join(',')})`
    ).run(...fakeTeacherNames);

    // 3. Import verified 9th Standard (64 students) & 10th Standard (53 students) from APP.pdf
    const classMap = new Map<string, number>();
    const classRows = db
      .prepare("SELECT id, name FROM classes WHERE section = 'A'")
      .all() as Array<{ id: number; name: string }>;
    for (const c of classRows) {
      classMap.set(c.name, c.id);
    }

    const defaultStudentHash = hashPassword('student123');
    const checkDupStudent = db.prepare(
      `SELECT id FROM students WHERE class_id = ? AND LOWER(TRIM(full_name)) = LOWER(TRIM(?)) AND LOWER(TRIM(father_name)) = LOWER(TRIM(?))`
    );
    const checkCodeExists = db.prepare('SELECT id FROM students WHERE student_code = ?');
    const insertStudent = db.prepare(`
      INSERT INTO students (
        student_code, admission_number, full_name, father_name, mother_name,
        roll_number, class_id, dob, gender, guardian_name, guardian_phone,
        student_mobile, email, address, blood_group, admission_date, academic_year,
        status, password_hash
      ) VALUES (?, ?, ?, ?, '', ?, ?, '', 'Not Specified', ?, '', '', '', '', '', '', '2026-2027', 'Active', ?)
    `);

    for (const st of APP_PDF_CLASS_9_AND_10_STUDENTS) {
      const classId = classMap.get(st.class_name);
      if (!classId) continue;
      if (checkDupStudent.get(classId, st.full_name, st.father_name)) continue;

      const prefix = st.class_name === 'Class 9' ? 'SBR-C9' : 'SBR-C10';
      let code = `${prefix}-${String(st.roll_number).padStart(2, '0')}`;
      let suffix = 1;
      while (checkCodeExists.get(code)) {
        code = `${prefix}-${String(st.roll_number).padStart(2, '0')}-${suffix++}`;
      }

      insertStudent.run(
        code,
        code,
        st.full_name,
        st.father_name,
        st.roll_number,
        classId,
        st.father_name,
        defaultStudentHash
      );
    }

    // 4. Import verified 17 Non-Teaching Staff from APP.pdf
    const checkNtExists = db.prepare(
      `SELECT id FROM non_teaching_staff WHERE staff_code = ? OR LOWER(TRIM(full_name)) = LOWER(TRIM(?))`
    );
    const insertNt = db.prepare(`
      INSERT INTO non_teaching_staff (
        staff_code, full_name, designation, department, gender, dob,
        contact_number, email, address, date_of_joining, photo_url,
        employment_status, notes
      ) VALUES (?, ?, ?, ?, '', '', '', '', '', '', '', 'Active', '')
    `);

    for (const nt of APP_PDF_NON_TEACHING_STAFF) {
      if (checkNtExists.get(nt.staff_code, nt.full_name)) continue;
      insertNt.run(nt.staff_code, nt.full_name, nt.designation, nt.department);
    }

    // 5. Seed default official school achievements list if empty
    if (!info.achievements_json || info.achievements_json === '[]') {
      const defaultAchievements = [
        'Over a century of educational and philanthropic heritage under Sharnbasveshwar Vidya Vardhak Sangha (Est. 1903)',
        'Consistent academic results across Primary and High School classes (1st to 10th Standard)',
        'Active student participation in taluk and district-level sports, athletics, and cultural competitions',
        'Strong focus on English communication skills, discipline, and value-based residential education',
      ];
      db.prepare('UPDATE school_info SET achievements_json = ? WHERE id = 1').run(
        JSON.stringify(defaultAchievements)
      );
    }

    db.prepare('UPDATE school_info SET dummy_cleaned = 1 WHERE id = 1').run();
  });

  runMigration();
}

function syncVerifiedOfficialSchoolInfo(): void {
  const row = db
    .prepare('SELECT id, official_info_synced FROM school_info WHERE id = 1')
    .get() as { id: number; official_info_synced: number } | undefined;
  if (!row || row.official_info_synced === 1) return;

  db.prepare(`
    UPDATE school_info SET
      school_name = ?,
      full_name = ?,
      location = ?,
      established_year = ?,
      affiliation = ?,
      motto = ?,
      about = ?,
      vision = ?,
      mission = ?,
      facilities_json = ?,
      academic_activities_json = ?,
      phone = ?,
      whatsapp = ?,
      email = ?,
      website = ?,
      address = ?,
      office_hours = ?,
      weekly_holiday = ?,
      official_info_synced = 1,
      updated_at = datetime('now')
    WHERE id = 1
  `).run(
    'SBR PUBLIC SCHOOL',
    'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR',
    'Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India',
    '1903',
    'Sharnbasveshwar Vidya Vardhak Sangha, Kalaburagi',
    'Quality Education, Strong Values, Bright Futures.',
    'Sharnbasva Residential Public School, Shorapur (Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka) carries forward the distinguished educational and philanthropic heritage of the Sharnbasveshwar Vidya Vardhak Sangha, established in 1903. Drawing spiritual and philosophical inspiration from Mahadasohi Sri Sharnbasveshwar, a revered mystic saint and humanitarian, the institution upholds compassion, social harmony, equality, selfless service, and value-based education. Serving learners from Montessori and LKG–UKG through 1st to 10th Standard, the school combines academic excellence, individual attention, and holistic character formation in a safe and supportive residential and day-scholar environment.',
    'To nurture compassionate, disciplined, and confident learners grounded in strong ethical values, social harmony, and academic excellence—empowering every child to build a bright future and contribute meaningfully to society.',
    'To deliver quality, student-centred education through experienced and dedicated faculty, foster holistic growth across academics, sports, English communication, and personality development, and provide a safe, caring residential campus where every student receives personal guidance and individual attention.',
    JSON.stringify([
      'Safe Residential Campus with Personal Guidance & Nutritious Food',
      'Experienced and Dedicated Faculty for Montessori to 10th Standard',
      'Student-Centred Classrooms Encouraging Curiosity & Critical Thinking',
      'Individual Attention & Caring, Supportive Learning Environment',
      'Sports Grounds & Extracurricular Activity Spaces',
      'English Communication & Personality Development Mentoring',
    ]),
    JSON.stringify([
      'Montessori Play, Creativity, Exploration & Discovery Learning',
      'LKG & UKG Strong Foundations in Language, Numeracy & Social Skills',
      '1st to 5th Standard Academic Excellence, Curiosity & Good Values',
      '6th to 10th Standard Critical Thinking, Leadership & Life Skills',
      'Sports, Cultural Programmes, Dance Performances & Leadership Activities',
      'English Communication Skills & Holistic Personality Development',
    ]),
    '7795315210',
    '7795315210',
    'sbrpublicschoolshorapur@gmail.com',
    'https://sites.google.com/view/sbrschoolshorapur/home',
    'Sharnbasva Residential Public School, Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India',
    'Tuesday to Sunday: 10:00 AM – 5:00 PM (Weekly Holiday: Monday)',
    'Monday'
  );
}

function ensureStandardDesignations(): void {
  const presets = [
    'Principal',
    'Vice Principal',
    'Headmaster',
    'Assistant Teacher',
    'Primary Teacher',
    'High School Teacher',
    'Physical Education Teacher',
    'Drawing Teacher',
    'Music Teacher',
    'Computer Teacher',
    'Office Staff',
    'Other',
  ];
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO designations (name, category) VALUES (?, 'Teaching')`
  );
  for (const name of presets) {
    stmt.run(name);
  }
}

export function computeClassSortOrder(name: string): number {
  const n = name.trim().toLowerCase();
  if (n.includes('montessori')) return 1;
  if (n === 'lkg' || n.includes('lower kg')) return 2;
  if (n === 'ukg' || n.includes('upper kg')) return 3;
  const match = n.match(/(\d+)/);
  if (match) return 10 + Number(match[1]);
  if (n.includes('first')) return 11;
  if (n.includes('second')) return 12;
  if (n.includes('third')) return 13;
  if (n.includes('fourth')) return 14;
  if (n.includes('fifth')) return 15;
  if (n.includes('sixth')) return 16;
  if (n.includes('seventh')) return 17;
  if (n.includes('eighth')) return 18;
  if (n.includes('ninth')) return 19;
  if (n.includes('tenth')) return 20;
  return 100;
}

function ensureStandardSchoolClasses(): void {
  const standardLevels: Array<{ name: string; section: string; room: string; order: number }> = [
    { name: 'Montessori', section: 'A', room: 'Pre-Primary Wing - 01', order: 1 },
    { name: 'LKG', section: 'A', room: 'Pre-Primary Wing - 02', order: 2 },
    { name: 'UKG', section: 'A', room: 'Pre-Primary Wing - 03', order: 3 },
    { name: 'Class 1', section: 'A', room: 'Primary Block - 101', order: 11 },
    { name: 'Class 2', section: 'A', room: 'Primary Block - 102', order: 12 },
    { name: 'Class 3', section: 'A', room: 'Primary Block - 103', order: 13 },
    { name: 'Class 4', section: 'A', room: 'Primary Block - 104', order: 14 },
    { name: 'Class 5', section: 'A', room: 'Primary Block - 105', order: 15 },
    { name: 'Class 6', section: 'A', room: 'Middle Block - 201', order: 16 },
    { name: 'Class 7', section: 'A', room: 'Middle Block - 202', order: 17 },
    { name: 'Class 8', section: 'A', room: 'Block B - 204', order: 18 },
    { name: 'Class 9', section: 'A', room: 'Block B - 201', order: 19 },
    { name: 'Class 10', section: 'A', room: 'Block A - 101', order: 20 },
  ];

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO classes (name, section, academic_year, room_no, sort_order)
     VALUES (?, ?, '2026-2027', ?, ?)`
  );
  for (const lvl of standardLevels) {
    insertStmt.run(lvl.name, lvl.section, lvl.room, lvl.order);
  }

  // Ensure every existing class has an accurate sort_order
  const allClasses = db.prepare(`SELECT id, name FROM classes`).all() as Array<{
    id: number;
    name: string;
  }>;
  const updateSort = db.prepare(`UPDATE classes SET sort_order = ? WHERE id = ?`);
  for (const c of allClasses) {
    updateSort.run(computeClassSortOrder(c.name), c.id);
  }
}

function importUploadedPdfStudents(): void {
  // Idempotent import of the 208 verbatim students from the uploaded 6-page PDF (Classes 1 to 8).
  // Preserves all existing students, avoids duplicates on (class_id, full_name, father_name),
  // and leaves unavailable columns blank as instructed.
  const defaultPasswordHash = hashPassword('student123');
  const findClass = db.prepare(
    `SELECT id FROM classes WHERE LOWER(TRIM(name)) = ? ORDER BY section ASC LIMIT 1`
  );
  const checkDuplicate = db.prepare(
    `SELECT id FROM students
     WHERE class_id = ?
       AND LOWER(TRIM(full_name)) = LOWER(TRIM(?))
       AND LOWER(TRIM(COALESCE(NULLIF(father_name, ''), guardian_name, ''))) = LOWER(TRIM(?))
     LIMIT 1`
  );
  const checkCodeExists = db.prepare(
    `SELECT id FROM students WHERE UPPER(student_code) = UPPER(?) OR UPPER(admission_number) = UPPER(?) LIMIT 1`
  );
  const getMaxRoll = db.prepare(
    `SELECT COALESCE(MAX(roll_number), 0) AS max_roll FROM students WHERE class_id = ?`
  );
  const checkRollUsed = db.prepare(
    `SELECT id FROM students WHERE class_id = ? AND roll_number = ? LIMIT 1`
  );
  const insertStudent = db.prepare(`
    INSERT INTO students (
      student_code, admission_number, full_name, father_name, mother_name,
      roll_number, class_id, dob, gender, religion, caste,
      guardian_name, guardian_phone, address, blood_group,
      previous_school, previous_class, admission_date, photo_url, additional_info, status, password_hash
    ) VALUES (?, ?, ?, ?, '', ?, ?, '', '', '', '', ?, '', '', '', '', '', '', '', '', 'Active', ?)
  `);

  const tx = db.transaction(() => {
    const classIdCache = new Map<number, number>();
    for (const row of UPLOADED_PDF_STUDENTS) {
      let classId = classIdCache.get(row.classNum);
      if (!classId) {
        const found = findClass.get(`class ${row.classNum}`) as { id: number } | undefined;
        if (!found) continue;
        classId = found.id;
        classIdCache.set(row.classNum, classId);
      }

      const dup = checkDuplicate.get(classId, row.studentName, row.fatherName);
      if (dup) continue;

      let code = `SBR-C${row.classNum}-${String(row.srNo).padStart(2, '0')}`;
      let suffix = 1;
      while (checkCodeExists.get(code, code)) {
        code = `SBR-C${row.classNum}-${String(row.srNo).padStart(2, '0')}-${suffix}`;
        suffix++;
      }

      let rollNumber = row.srNo;
      if (checkRollUsed.get(classId, rollNumber)) {
        const maxRow = getMaxRoll.get(classId) as { max_roll: number };
        rollNumber = maxRow.max_roll + 1;
      }

      insertStudent.run(
        code,
        code,
        row.studentName,
        row.fatherName,
        rollNumber,
        classId,
        row.fatherName,
        defaultPasswordHash
      );
    }
  });

  tx();
}

function normalizeStaffKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(shri|sri|smt|miss|mrs|mr|dr|prof)\.?\s*/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function importUploadedPdfStaff(): void {
  // Idempotent import of all 24 verbatim teaching staff from the uploaded 1-page PDF
  // (17 Primary Teachers + 7 High School Teachers).
  // Preserves all existing staff records, matches existing "Shri Prakash" to avoid duplicates,
  // updates incomplete department/designation fields where missing, and leaves unavailable fields blank.
  const existingTeachers = db
    .prepare(`SELECT id, teacher_code, full_name, designation, department FROM teachers`)
    .all() as Array<{
    id: number;
    teacher_code: string;
    full_name: string;
    designation: string;
    department: string;
  }>;

  const checkCode = db.prepare(
    `SELECT id FROM teachers WHERE UPPER(teacher_code) = UPPER(?) LIMIT 1`
  );
  const updateIncomplete = db.prepare(
    `UPDATE teachers SET
       designation = CASE WHEN TRIM(designation) = '' THEN ? ELSE designation END,
       department = CASE WHEN TRIM(department) = '' THEN ? ELSE department END
     WHERE id = ?`
  );
  const insertTeacher = db.prepare(`
    INSERT INTO teachers (
      teacher_code, full_name, designation, department, subject_specialization,
      qualification, email, phone, address, date_of_joining,
      assigned_class_ids, photo_url, status, password_hash
    ) VALUES (?, ?, ?, ?, '', '', '', '', '', '', '[]', '', 'Active', ?)
  `);

  const tx = db.transaction(() => {
    const knownExact = new Map<string, { id: number }>();
    const knownLoose = new Map<string, { id: number; full_name: string }>();

    for (const t of existingTeachers) {
      knownExact.set(t.full_name.trim().toLowerCase(), { id: t.id });
      const loose = normalizeStaffKey(t.full_name);
      if (loose && !knownLoose.has(loose)) {
        knownLoose.set(loose, { id: t.id, full_name: t.full_name });
      }
    }

    for (const row of UPLOADED_PDF_STAFF) {
      const exactKey = row.fullName.trim().toLowerCase();
      const exactMatch = knownExact.get(exactKey);
      if (exactMatch) {
        updateIncomplete.run(row.designation, row.department, exactMatch.id);
        continue;
      }

      // Check loose match ONLY for pre-existing records (e.g. "Shri Prakash" vs "Sri Prakash")
      // while still allowing distinct PDF entries like "Sri Mounesh" and "Sri Mounesh (New)".
      const looseKey = normalizeStaffKey(row.fullName);
      const looseMatch = knownLoose.get(looseKey);
      if (looseMatch) {
        updateIncomplete.run(row.designation, row.department, looseMatch.id);
        continue;
      }

      const prefix = row.department === 'Primary School' ? 'SBR-PT' : 'SBR-HS';
      let seq = row.srNo;
      let code = `${prefix}-${String(seq).padStart(2, '0')}`;
      while (checkCode.get(code)) {
        seq++;
        code = `${prefix}-${String(seq).padStart(2, '0')}`;
      }

      const teacherHash = hashPassword(generateTeacherPermanentPassword(row.fullName, code));
      const res = insertTeacher.run(
        code,
        row.fullName,
        row.designation,
        row.department,
        teacherHash
      );
      const newId = Number(res.lastInsertRowid);
      knownExact.set(exactKey, { id: newId });
    }
  });

  tx();
}

function seedInitialDataIfEmpty(): void {
  // 1. School Info
  const infoExists = db.prepare('SELECT id FROM school_info WHERE id = 1').get();
  if (!infoExists) {
    db.prepare(`
      INSERT INTO school_info (
        id, school_name, full_name, location, established_year, affiliation,
        about, vision, mission, principal_name, principal_qualification, principal_message,
        facilities_json, academic_activities_json, phone, email, website, address, office_hours
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'SBR PUBLIC SCHOOL',
      'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR',
      'Shorapur, Yadgir District, Karnataka, India',
      '2004',
      'Karnataka State & CBSE Pattern Residential Institution',
      'SBR Public School (Sharnbasva Residential Public School, Shorapur) is a premier residential and day-scholar educational institution dedicated to academic excellence, disciplined character formation, and holistic student development in the Kalyana Karnataka region. Rooted in the noble educational ideals of Sharnbasveshwar Vidya Vardhak Sangha, the school combines strong foundational academics in Science, Mathematics, Languages, and Social Studies with values-based residential mentoring.',
      'To nurture knowledgeable, compassionate, and self-reliant young citizens who uphold moral integrity, scientific curiosity, and community service across Karnataka and the nation.',
      'To deliver structured, student-centric classroom instruction, foster analytical thinking through modern laboratories and digital resources, and ensure a safe, inclusive residential environment where every learner discovers their fullest potential.',
      'Dr. Basavaraj Patil',
      'M.Sc., M.Ed., Ph.D. (Education)',
      'Welcome to Sharnbasva Residential Public School, Shorapur. Education is not merely the accumulation of marks, but the cultivation of discipline, curiosity, and service to society. Through our dedicated faculty, structured residential routine, and transparent parent-teacher communication portal, we strive to guide every student toward academic distinction and lifelong confidence.',
      JSON.stringify([
        'Smart Interactive Classrooms with Digital Projection',
        'Physics, Chemistry & Biology Composite Science Laboratories',
        'Modern Computer Science & Robotics Learning Lab',
        'Central Library with 12,000+ Academic & Reference Volumes',
        'Separate Boys & Girls Residential Hostels with Nutritious Dining',
        'Spacious Athletics Ground, Volleyball & Kho-Kho Courts',
        '24/7 Campus Security, Clean RO Drinking Water & First-Aid Clinic',
        'Dedicated School Transport Fleet Covering Shorapur Taluk'
      ]),
      JSON.stringify([
        'Weekly Concept Assessments & Remedial Mentoring Clinics',
        'Annual Science Exhibition & Mathematics Olympiad Coaching',
        'Kannada, English & Hindi Elocution and Literary Clubs',
        'Inter-House Quiz, Debate & General Knowledge Competitions',
        'Morning Yoga, Physical Education & NCC / Scouts Discipline',
        'Guided Educational Heritage & Botanical Field Excursions'
      ]),
      '+91 8443-256140 / +91 94481-62410',
      'office@sbrpublicshorapur.edu.in',
      'www.sbrpublicshorapur.edu.in',
      'Sharnbasva Residential Public School Campus, Rangampet Road, Shorapur - 585224, Yadgir District, Karnataka, India',
      'Monday to Saturday: 8:30 AM – 4:30 PM (Closed on Sundays & Gazetted Holidays)'
    );
  }

  // 2. Seed academic structure if classes table is empty
  const classCount = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;
  if (classCount > 0) return;

  const insertClass = db.prepare(
    'INSERT INTO classes (name, section, academic_year, room_no) VALUES (?, ?, ?, ?)'
  );
  const c10A = Number(insertClass.run('Class 10', 'A', '2026-2027', 'Block A - 101').lastInsertRowid);
  const c10B = Number(insertClass.run('Class 10', 'B', '2026-2027', 'Block A - 102').lastInsertRowid);
  const c9A = Number(insertClass.run('Class 9', 'A', '2026-2027', 'Block B - 201').lastInsertRowid);
  const c8A = Number(insertClass.run('Class 8', 'A', '2026-2027', 'Block B - 204').lastInsertRowid);

  // 3. Seed Teachers (sample password: "teacher123" hashed via scrypt)
  const sampleTeacherHash = hashPassword('teacher123');
  const insertTeacher = db.prepare(`
    INSERT INTO teachers (teacher_code, full_name, subject_specialization, qualification, email, phone, assigned_class_ids, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const t1 = Number(
    insertTeacher.run(
      'SBR-TCH-101',
      'Prof. Rajeshwari Deshmukh',
      'Mathematics',
      'M.Sc. Mathematics, B.Ed.',
      'rajeshwari.d@sbrpublicshorapur.edu.in',
      '+91 98451 11201',
      JSON.stringify([c10A, c10B]),
      sampleTeacherHash
    ).lastInsertRowid
  );
  const t2 = Number(
    insertTeacher.run(
      'SBR-TCH-102',
      'Mr. Mallikarjun Biradar',
      'Science',
      'M.Sc. Physics, B.Ed.',
      'mallikarjun.b@sbrpublicshorapur.edu.in',
      '+91 98451 11202',
      JSON.stringify([c10A, c9A]),
      sampleTeacherHash
    ).lastInsertRowid
  );
  const t3 = Number(
    insertTeacher.run(
      'SBR-TCH-103',
      'Mrs. Sunita Kulkarni',
      'English Grammar',
      'M.A. English, B.Ed.',
      'sunita.k@sbrpublicshorapur.edu.in',
      '+91 98451 11203',
      JSON.stringify([c9A, c8A]),
      sampleTeacherHash
    ).lastInsertRowid
  );
  const t4 = Number(
    insertTeacher.run(
      'SBR-TCH-104',
      'Mr. Sharanappa Gowda',
      'Social Science',
      'M.A. History, B.Ed.',
      'sharanappa.g@sbrpublicshorapur.edu.in',
      '+91 98451 11204',
      JSON.stringify([c10B, c8A]),
      sampleTeacherHash
    ).lastInsertRowid
  );

  // Assign class teachers
  db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(t1, c10A);
  db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(t4, c10B);
  db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(t2, c9A);
  db.prepare('UPDATE classes SET class_teacher_id = ? WHERE id = ?').run(t3, c8A);

  // 4. Seed Students (sample password: "student123" hashed via scrypt)
  const sampleStudentHash = hashPassword('student123');
  const insertStudent = db.prepare(`
    INSERT INTO students (
      student_code, full_name, roll_number, class_id, dob, gender,
      guardian_name, guardian_phone, address, blood_group, admission_date, password_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const studentSeeds: Array<[string, string, number, number, string, string, string, string, string, string]> = [
    ['SBR-STU-1001', 'Aarav Sharanappa Patil', 1, c10A, '2011-04-14', 'Male', 'Sharanappa Patil', '+91 94482 30101', 'Rangampet, Shorapur', 'B+'],
    ['SBR-STU-1002', 'Ananya Basavaraj Reddy', 2, c10A, '2011-07-22', 'Female', 'Basavaraj Reddy', '+91 94482 30102', 'Kembhavi Road, Shorapur', 'O+'],
    ['SBR-STU-1003', 'Darshan Mallappa Angadi', 3, c10A, '2011-02-09', 'Male', 'Mallappa Angadi', '+91 94482 30103', 'Hasanapur, Shorapur', 'A+'],
    ['SBR-STU-1004', 'Kavya Siddappa Desai', 4, c10A, '2011-09-18', 'Female', 'Siddappa Desai', '+91 94482 30104', 'Bazar Street, Shorapur', 'AB+'],
    ['SBR-STU-1005', 'Pranav Ramesh Kulkarni', 1, c10B, '2011-05-11', 'Male', 'Ramesh Kulkarni', '+91 94482 30105', 'Kakkera Cross, Shorapur', 'O+'],
    ['SBR-STU-1006', 'Sneha Veeresh Hugar', 2, c10B, '2011-11-03', 'Female', 'Veeresh Hugar', '+91 94482 30106', 'Hunasagi Road, Shorapur', 'B+'],
    ['SBR-STU-1007', 'Rohan Ningappa Nayak', 3, c10B, '2011-01-27', 'Male', 'Ningappa Nayak', '+91 94482 30107', 'Kodekal, Shorapur', 'A+'],
    ['SBR-STU-1008', 'Divya Gururaj Nadagouda', 1, c9A, '2012-03-19', 'Female', 'Gururaj Nadagouda', '+91 94482 30108', 'Timmapur, Shorapur', 'O-'],
    ['SBR-STU-1009', 'Karthik Hanamantappa Jadhav', 2, c9A, '2012-06-08', 'Male', 'Hanamantappa Jadhav', '+91 94482 30109', 'Devapur, Shorapur', 'B+'],
    ['SBR-STU-1010', 'Meghana Shivakumar Math', 3, c9A, '2012-08-25', 'Female', 'Shivakumar Math', '+91 94482 30110', 'Shorapur Town', 'A+'],
    ['SBR-STU-1011', 'Nikhil Prakash Gouda', 1, c8A, '2013-02-15', 'Male', 'Prakash Gouda', '+91 94482 30111', 'Yadgir Main Road, Shorapur', 'O+'],
    ['SBR-STU-1012', 'Spoorthi Nagappa Sajjan', 2, c8A, '2013-10-04', 'Female', 'Nagappa Sajjan', '+91 94482 30112', 'Naryanpur Road, Shorapur', 'AB+'],
  ];

  const studentIds: Array<{ id: number; classId: number; roll: number; code: string }> = [];
  for (const s of studentSeeds) {
    const id = Number(
      insertStudent.run(s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], '2024-06-01', sampleStudentHash)
        .lastInsertRowid
    );
    studentIds.push({ id, classId: s[3], roll: s[2], code: s[0] });
  }

  // 5. Seed Attendance (last 10 school days excluding Sundays)
  const insertAtt = db.prepare(`
    INSERT OR IGNORE INTO attendance (student_id, class_id, date, status, remarks, marked_by_id, marked_by_role)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const today = new Date();
  const schoolDates: string[] = [];
  for (let offset = 0; schoolDates.length < 10; offset++) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    if (d.getDay() !== 0) {
      schoolDates.push(d.toISOString().slice(0, 10));
    }
  }

  for (let dIdx = 0; dIdx < schoolDates.length; dIdx++) {
    const dateStr = schoolDates[dIdx];
    for (let sIdx = 0; sIdx < studentIds.length; sIdx++) {
      const st = studentIds[sIdx];
      let status: 'Present' | 'Absent' | 'Leave' = 'Present';
      let remarks = '';
      if ((sIdx + dIdx) % 11 === 4) {
        status = 'Absent';
        remarks = 'Parent informed';
      } else if ((sIdx + dIdx) % 13 === 7) {
        status = 'Leave';
        remarks = 'Medical leave approved';
      }
      insertAtt.run(st.id, st.classId, dateStr, status, remarks, t1, 'teacher');
    }
  }

  // 6. Seed Sample PDFs for Homework & Study Materials
  const hwPdf1 = 'hw_class10a_quadratic_equations.pdf';
  writeAcademicPdf(path.join(UPLOAD_HOMEWORK_DIR, hwPdf1), {
    documentType: 'Daily Homework Assignment',
    title: 'Quadratic Equations & Factorization Practice Sheet',
    subject: 'Mathematics',
    className: 'Class 10 - A',
    author: 'Prof. Rajeshwari Deshmukh',
    date: schoolDates[0],
    sections: [
      {
        heading: 'Instructions',
        body: [
          'Solve all questions neatly in your Mathematics Homework Notebook and submit on the due date during Period 1.',
          'Show all algebraic steps clearly, including discriminant checks where applicable.'
        ]
      },
      {
        heading: 'Section A: Solve by Factorization',
        body: [
          '1. Find the roots of x^2 - 7x + 12 = 0.',
          '2. Solve 2x^2 + x - 6 = 0 and verify the sum and product of roots.',
          '3. Solve 3x^2 - 11x - 4 = 0.'
        ]
      },
      {
        heading: 'Section B: Word Problems',
        body: [
          '4. The altitude of a right-angled triangle is 7 cm less than its base. If the hypotenuse is 13 cm, find the other two sides.',
          '5. Find two consecutive positive integers whose sum of squares is 365.'
        ]
      }
    ]
  });

  const hwPdf2 = 'hw_class10a_light_reflection.pdf';
  writeAcademicPdf(path.join(UPLOAD_HOMEWORK_DIR, hwPdf2), {
    documentType: 'Daily Homework Assignment',
    title: 'Light: Reflection & Spherical Mirrors Worksheet',
    subject: 'Science',
    className: 'Class 10 - A',
    author: 'Mr. Mallikarjun Biradar',
    date: schoolDates[1] || schoolDates[0],
    sections: [
      {
        heading: 'Assignment Overview',
        body: [
          'Draw neat labeled ray diagrams using a sharp pencil and ruler in your Physics record book.'
        ]
      },
      {
        heading: 'Questions',
        body: [
          '1. State the two laws of reflection of light.',
          '2. Draw ray diagrams for image formation by a concave mirror when the object is placed (a) beyond C, and (b) between F and P.',
          '3. An object 4 cm high is placed at a distance of 25 cm in front of a concave mirror of focal length 15 cm. Find the position and size of the image.'
        ]
      }
    ]
  });

  const dueDatePlus3 = new Date(today.getTime() + 3 * 86400000).toISOString().slice(0, 10);
  const dueDatePlus5 = new Date(today.getTime() + 5 * 86400000).toISOString().slice(0, 10);

  const insertHw = db.prepare(`
    INSERT INTO homework (class_id, subject, title, description, assigned_date, due_date, attachment_filename, attachment_original_name, teacher_id, teacher_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertHw.run(
    c10A,
    'Mathematics',
    'Quadratic Equations Exercise 4.2 & Practice Sheet',
    'Complete Exercise 4.2 Q1 to Q6 from the textbook along with all 5 problems in the attached worksheet PDF.',
    schoolDates[0],
    dueDatePlus3,
    hwPdf1,
    'Class10A_Quadratic_Equations_Worksheet.pdf',
    t1,
    'Prof. Rajeshwari Deshmukh'
  );
  insertHw.run(
    c10A,
    'Science',
    'Ray Diagrams for Spherical Mirrors',
    'Complete the 3 numericals and ray diagrams from the attached Physics worksheet in your Science journal.',
    schoolDates[1] || schoolDates[0],
    dueDatePlus5,
    hwPdf2,
    'Class10A_Light_Reflection_Worksheet.pdf',
    t2,
    'Mr. Mallikarjun Biradar'
  );
  insertHw.run(
    c10B,
    'Social Science',
    'Karnataka Unification Movement — Summary Notes',
    'Write a structured 2-page note on the key leaders and milestones of the Karnataka Ekikarana Movement with important dates.',
    schoolDates[0],
    dueDatePlus3,
    null,
    null,
    t4,
    'Mr. Sharanappa Gowda'
  );
  insertHw.run(
    c9A,
    'English Grammar',
    'Active and Passive Voice Transformation Exercises',
    'Rewrite the 15 sentences from Chapter 6 (Active & Passive Voice) in your English grammar workbook and highlight tense changes.',
    schoolDates[0],
    dueDatePlus3,
    null,
    null,
    t3,
    'Mrs. Sunita Kulkarni'
  );
  insertHw.run(
    c8A,
    'English Grammar',
    'Formal Letter Writing & Tenses Revision',
    'Draft a formal letter to the Principal requesting permission for a Science Club exhibition, and complete Tense Drill B.',
    schoolDates[0],
    dueDatePlus5,
    null,
    null,
    t3,
    'Mrs. Sunita Kulkarni'
  );

  // 7. Seed Study Materials (All 5 required categories with real downloadable PDFs)
  const materialSeeds: Array<{
    classId: number | null;
    classLabel: string;
    subject: string;
    title: string;
    description: string;
    filename: string;
    originalName: string;
    uploader: string;
    role: string;
    sections: Array<{ heading: string; body: string[] }>;
  }> = [
    {
      classId: c10A,
      classLabel: 'Class 10 - A',
      subject: 'English Grammar',
      title: 'Complete English Tenses, Voice & Reported Speech Handbook',
      description:
        'Structured grammar rules, tense conversion tables, active/passive voice patterns, and board exam practice examples.',
      filename: 'mat_english_grammar_handbook.pdf',
      originalName: 'SBR_English_Grammar_Handbook.pdf',
      uploader: 'Mrs. Sunita Kulkarni',
      role: 'teacher',
      sections: [
        {
          heading: '1. Overview of the 12 Tenses',
          body: [
            'Present Simple (V1/V1+s), Present Continuous (am/is/are + V-ing), Present Perfect (has/have + V3), Present Perfect Continuous (has/have been + V-ing).',
            'Past Simple (V2), Past Continuous (was/were + V-ing), Past Perfect (had + V3), Past Perfect Continuous (had been + V-ing).',
            'Future Simple (will + V1), Future Continuous (will be + V-ing), Future Perfect (will have + V3), Future Perfect Continuous (will have been + V-ing).'
          ]
        },
        {
          heading: '2. Active to Passive Voice Rules',
          body: [
            'The object of the active sentence becomes the subject of the passive sentence. Always use the past participle (V3) form of the main verb preceded by the appropriate form of "be".',
            'Example: "The students completed the experiment." -> "The experiment was completed by the students."'
          ]
        },
        {
          heading: '3. Direct & Indirect Speech Quick Guide',
          body: [
            'When the reporting verb is in the past tense, shift present tenses to corresponding past tenses and adjust time expressions (today -> that day, tomorrow -> the next day).'
          ]
        }
      ]
    },
    {
      classId: c10A,
      classLabel: 'Class 10 - A',
      subject: 'Science',
      title: 'Chemical Reactions, Acids, Bases & Electricity Revision Notes',
      description:
        'Concise chapter summaries with balanced chemical equations, Ohm’s Law derivations, and important diagrams for board preparation.',
      filename: 'mat_science_revision_notes.pdf',
      originalName: 'SBR_Class10_Science_Notes.pdf',
      uploader: 'Mr. Mallikarjun Biradar',
      role: 'teacher',
      sections: [
        {
          heading: '1. Types of Chemical Reactions',
          body: [
            'Combination Reaction: Two or more reactants combine to form a single product (e.g., CaO + H2O -> Ca(OH)2).',
            'Decomposition Reaction: A single compound breaks down into simpler substances under heat, light, or electricity.',
            'Displacement & Double Displacement: More reactive elements displace less reactive elements from salt solutions.'
          ]
        },
        {
          heading: '2. Electricity & Ohm’s Law',
          body: [
            'Ohm’s Law states that at constant temperature, the current (I) flowing through a metallic conductor is directly proportional to the potential difference (V) across its ends: V = I * R.',
            'Resistors in Series: R_total = R1 + R2 + R3. Resistors in Parallel: 1/R_total = 1/R1 + 1/R2 + 1/R3.'
          ]
        }
      ]
    },
    {
      classId: c10A,
      classLabel: 'Class 10 - A',
      subject: 'Mathematics',
      title: 'Trigonometry, Arithmetic Progressions & Coordinate Geometry Formulae',
      description:
        'Essential theorem proofs, trigonometric identity table, and solved board-level problems for quick daily revision.',
      filename: 'mat_mathematics_formulae.pdf',
      originalName: 'SBR_Class10_Mathematics_Formulae.pdf',
      uploader: 'Prof. Rajeshwari Deshmukh',
      role: 'teacher',
      sections: [
        {
          heading: '1. Arithmetic Progressions (AP)',
          body: [
            'nth term of an AP: a_n = a + (n - 1)d, where a is the first term and d is the common difference.',
            'Sum of first n terms: S_n = (n/2) * [2a + (n - 1)d] = (n/2) * (a + l).'
          ]
        },
        {
          heading: '2. Core Trigonometric Identities',
          body: [
            'sin^2(theta) + cos^2(theta) = 1',
            '1 + tan^2(theta) = sec^2(theta)',
            '1 + cot^2(theta) = cosec^2(theta)'
          ]
        },
        {
          heading: '3. Coordinate Geometry',
          body: [
            'Distance between (x1, y1) and (x2, y2): sqrt((x2 - x1)^2 + (y2 - y1)^2).',
            'Midpoint Formula: ((x1 + x2)/2, (y1 + y2)/2).'
          ]
        }
      ]
    },
    {
      classId: c10B,
      classLabel: 'Class 10 - B',
      subject: 'Social Science',
      title: 'Indian Freedom Struggle & Karnataka Geography Study Guide',
      description:
        'Timeline of the Indian National Movement, river basins of Karnataka, and constitutional civics key points.',
      filename: 'mat_social_science_guide.pdf',
      originalName: 'SBR_Social_Science_Study_Guide.pdf',
      uploader: 'Mr. Sharanappa Gowda',
      role: 'teacher',
      sections: [
        {
          heading: '1. Major Milestones of the Freedom Struggle',
          body: [
            '1857: First War of Indian Independence. 1885: Founding of the Indian National Congress.',
            '1920: Non-Cooperation Movement. 1930: Dandi March & Civil Disobedience Movement.',
            '1942: Quit India Movement. 15 August 1947: Indian Independence; 26 January 1950: Republic Day.'
          ]
        },
        {
          heading: '2. Geography of Karnataka & Kalyana Karnataka',
          body: [
            'Major East-flowing rivers: Krishna, Kaveri, Tungabhadra, and Bhima. The Krishna river basin nourishes Yadgir and Shorapur taluks via the Narayanpur Dam (Basavasagar Reservoir).'
          ]
        }
      ]
    },
    {
      classId: null,
      classLabel: 'All Classes',
      subject: 'General Knowledge',
      title: 'Indian Constitution, Space Science (ISRO) & Karnataka Heritage Digest',
      description:
        'Curated general knowledge compendium covering Indian states, ISRO milestones, national awards, and quiz bank.',
      filename: 'mat_general_knowledge_digest.pdf',
      originalName: 'SBR_General_Knowledge_Digest.pdf',
      uploader: 'School Administration',
      role: 'admin',
      sections: [
        {
          heading: '1. Indian Space Programme (ISRO) Milestones',
          body: [
            'Chandrayaan-3 achieved India’s historic soft landing near the Lunar South Pole on 23 August 2023 (celebrated as National Space Day).',
            'Aditya-L1 is India’s first solar observatory mission stationed at the Sun-Earth Lagrange Point L1.'
          ]
        },
        {
          heading: '2. Heritage of Karnataka',
          body: [
            'UNESCO World Heritage Sites in Karnataka include Hampi (Vijayanagara), Pattadakal, and the Sacred Ensembles of the Hoysalas (Belur, Halebidu, Somanathapura).',
            'Shorapur is historically renowned for the valor of Raja Venkatappa Nayaka in the 1857 uprising.'
          ]
        }
      ]
    }
  ];

  const insertMat = db.prepare(`
    INSERT INTO study_materials (class_id, subject, title, description, file_filename, file_original_name, file_size, uploaded_by_name, uploaded_by_role)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const m of materialSeeds) {
    const size = writeAcademicPdf(path.join(UPLOAD_MATERIALS_DIR, m.filename), {
      documentType: 'Digital Study Material',
      title: m.title,
      subject: m.subject,
      className: m.classLabel,
      author: m.uploader,
      date: schoolDates[0],
      sections: m.sections
    });
    insertMat.run(
      m.classId,
      m.subject,
      m.title,
      m.description,
      m.filename,
      m.originalName,
      size,
      m.uploader,
      m.role
    );
  }

  // 8. Seed Notifications
  const insertNotif = db.prepare(`
    INSERT INTO notifications (title, message, category, target_audience, class_id, is_pinned, published_by_name, published_by_role)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertNotif.run(
    'Mid-Term Examination Timetable Published for Classes 8 to 10',
    'The official Mid-Term Examination schedule for the 2026-27 academic session has been released. Students must report to their examination halls 20 minutes prior to the start time in full school uniform with their School ID card.',
    'Examination',
    'All',
    null,
    1,
    'Dr. Basavaraj Patil (Principal)',
    'admin'
  );
  insertNotif.run(
    'Parent-Teacher Interaction & Progress Review Meeting',
    'A Parent-Teacher Meeting will be conducted on Saturday from 9:30 AM to 1:00 PM in the respective classrooms to review Mid-Term performance and attendance records.',
    'Meeting',
    'All',
    null,
    1,
    'School Administration',
    'admin'
  );
  insertNotif.run(
    'Annual Science & Innovation Exhibition Registration Open',
    'Students of Classes 8, 9, and 10 are invited to submit working science model proposals to Mr. Mallikarjun Biradar before Friday afternoon.',
    'School Announcement',
    'All',
    null,
    0,
    'Mr. Mallikarjun Biradar',
    'teacher'
  );
  insertNotif.run(
    'Kanakadasa Jayanti — School Holiday Notice',
    'The school and residential office will observe a gazetted holiday on account of Kanakadasa Jayanti. Regular classes and residential study hours will resume the following morning.',
    'Holiday',
    'All',
    null,
    0,
    'School Administration',
    'admin'
  );
  insertNotif.run(
    'Class 10-A Special Mathematics Revision Clinic',
    'An extra problem-solving clinic on Quadratic Equations and Trigonometry will be held in Room 101 from 4:00 PM to 5:00 PM on Thursday.',
    'Important Info',
    'Class',
    c10A,
    0,
    'Prof. Rajeshwari Deshmukh',
    'teacher'
  );

  // 9. Seed Class-wise Timetables (Monday to Saturday with breaks)
  const insertTt = db.prepare(`
    INSERT INTO timetables (class_id, day_of_week, period_number, start_time, end_time, subject, teacher_name, is_break)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
  const periodSlots = [
    { p: 1, start: '09:00', end: '09:45', isBreak: 0 },
    { p: 2, start: '09:45', end: '10:30', isBreak: 0 },
    { p: 3, start: '10:30', end: '10:45', isBreak: 1, label: 'Morning Short Break' },
    { p: 4, start: '10:45', end: '11:30', isBreak: 0 },
    { p: 5, start: '11:30', end: '12:15', isBreak: 0 },
    { p: 6, start: '12:15', end: '13:00', isBreak: 1, label: 'Lunch Break' },
    { p: 7, start: '13:00', end: '13:45', isBreak: 0 },
    { p: 8, start: '13:45', end: '14:30', isBreak: 0 },
  ];

  const subjectRoster: Array<[string, string]> = [
    ['Mathematics', 'Prof. Rajeshwari Deshmukh'],
    ['Science', 'Mr. Mallikarjun Biradar'],
    ['English Grammar', 'Mrs. Sunita Kulkarni'],
    ['Social Science', 'Mr. Sharanappa Gowda'],
    ['Kannada', 'Mr. Veeranna Pattar'],
    ['Hindi', 'Mrs. Lakshmi Joshi'],
    ['Computer Science', 'Mr. Praveen Kumar'],
    ['General Knowledge & PT', 'Mr. Ramesh Naik'],
  ];

  const allClassIds = [c10A, c10B, c9A, c8A];
  for (let cIdx = 0; cIdx < allClassIds.length; cIdx++) {
    const cid = allClassIds[cIdx];
    for (let dIdx = 0; dIdx < days.length; dIdx++) {
      const day = days[dIdx];
      // Saturday is half-day (up to period 5)
      const slotsForDay = day === 'Saturday' ? periodSlots.slice(0, 5) : periodSlots;
      let subjCursor = (cIdx * 2 + dIdx) % subjectRoster.length;
      for (const slot of slotsForDay) {
        if (slot.isBreak) {
          insertTt.run(cid, day, slot.p, slot.start, slot.end, slot.label || 'Break', '', 1);
        } else {
          const [subj, tName] = subjectRoster[subjCursor % subjectRoster.length];
          subjCursor++;
          insertTt.run(cid, day, slot.p, slot.start, slot.end, subj, tName, 0);
        }
      }
    }
  }

  // 10. Seed Examinations
  const insertExam = db.prepare(`
    INSERT INTO examinations (exam_name, class_id, subject, exam_date, start_time, end_time, max_marks, room_no, instructions)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const examBase = new Date(today.getTime() + 10 * 86400000);
  const examSubjects = ['Mathematics', 'Science', 'English', 'Social Science', 'Kannada'];
  for (const cid of [c10A, c10B, c9A, c8A]) {
    const room = cid === c10A ? 'Hall A - 101' : cid === c10B ? 'Hall A - 102' : cid === c9A ? 'Hall B - 201' : 'Hall B - 204';
    examSubjects.forEach((subj, idx) => {
      const ed = new Date(examBase.getTime() + idx * 2 * 86400000).toISOString().slice(0, 10);
      insertExam.run(
        'Mid-Term Examination 2026',
        cid,
        subj,
        ed,
        '09:30',
        '12:30',
        100,
        room,
        'Bring your own blue/black ballpoint pen and geometry box. Electronic devices and calculators are strictly prohibited inside the examination hall.'
      );
    });
  }

  // 11. Seed Results (First Unit Test 2026)
  const insertResult = db.prepare(`
    INSERT INTO results (
      student_id, class_id, exam_name, academic_year, subjects_json,
      total_max, total_obtained, percentage, grade, status, remarks, published_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleMarksByIndex: Array<Array<[string, number]>> = [
    [['Mathematics', 94], ['Science', 91], ['English', 88], ['Social Science', 90], ['Kannada', 93]],
    [['Mathematics', 89], ['Science', 95], ['English', 92], ['Social Science', 87], ['Kannada', 90]],
    [['Mathematics', 76], ['Science', 81], ['English', 74], ['Social Science', 79], ['Kannada', 84]],
    [['Mathematics', 85], ['Science', 88], ['English', 91], ['Social Science', 86], ['Kannada', 89]],
    [['Mathematics', 72], ['Science', 78], ['English', 80], ['Social Science', 83], ['Kannada', 79]],
    [['Mathematics', 91], ['Science', 86], ['English', 89], ['Social Science', 92], ['Kannada', 88]],
    [['Mathematics', 64], ['Science', 68], ['English', 70], ['Social Science', 73], ['Kannada', 75]],
    [['Mathematics', 88], ['Science', 90], ['English', 94], ['Social Science', 85], ['Kannada', 91]],
    [['Mathematics', 74], ['Science', 77], ['English', 72], ['Social Science', 80], ['Kannada', 78]],
    [['Mathematics', 83], ['Science', 85], ['English', 87], ['Social Science', 84], ['Kannada', 86]],
    [['Mathematics', 79], ['Science', 82], ['English', 85], ['Social Science', 81], ['Kannada', 84]],
    [['Mathematics', 92], ['Science', 89], ['English', 90], ['Social Science', 88], ['Kannada', 93]],
  ];

  studentIds.forEach((st, idx) => {
    const marksArr = (sampleMarksByIndex[idx] || sampleMarksByIndex[0]).map(([subject, obtainedMarks]) => ({
      subject,
      maxMarks: 100,
      obtainedMarks,
    }));
    const computed = computeResultGrade(marksArr);
    const remarks =
      computed.percentage >= 85
        ? 'Outstanding academic performance. Keep up the exemplary effort.'
        : computed.percentage >= 70
        ? 'Very good progress across core subjects. Consistent effort appreciated.'
        : 'Good effort. Regular revision in Mathematics and Science is encouraged.';

    insertResult.run(
      st.id,
      st.classId,
      'First Term Assessment 2026',
      '2026-2027',
      JSON.stringify(marksArr),
      computed.total_max,
      computed.total_obtained,
      computed.percentage,
      computed.grade,
      computed.status,
      remarks,
      'Examination Cell, SBR Public School'
    );
  });

  // 12. Seed Gallery across all 8 required categories (using local curated SVG artwork keys)
  const insertGallery = db.prepare(`
    INSERT INTO gallery (title, category, description, event_date, image_url, uploaded_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const gallerySeeds: Array<[string, string, string, string, string, string]> = [
    [
      'Annual Day Classical Dance & Awards Night',
      'Annual Day',
      'Students showcasing Karnataka folk heritage and classical Bharatanatyam at the SBR Public School auditorium.',
      '2026-02-14',
      'scene:annual-day',
      'School Administration'
    ],
    [
      '79th Independence Day Flag Hoisting & Parade',
      'Independence Day',
      'Disciplined march-past and tricolour salute by all four school houses on the main campus ground.',
      '2026-08-15',
      'scene:independence-day',
      'School Administration'
    ],
    [
      'Republic Day Patriotic Ensemble & Speech',
      'Republic Day',
      'Constitutional pledge, student band display, and patriotic choir performance on 26th January.',
      '2026-01-26',
      'scene:republic-day',
      'School Administration'
    ],
    [
      'Inter-House Annual Athletics & Track Meet',
      'Sports Activities',
      '100m sprint finals, relay races, and kho-kho championships held on our residential sports ground.',
      '2026-10-18',
      'scene:sports',
      'School Administration'
    ],
    [
      'Composite Science Lab Practical Demonstration',
      'Classroom Activities',
      'Class 10 students conducting optics and titration experiments under faculty guidance.',
      '2026-09-12',
      'scene:classroom',
      'School Administration'
    ],
    [
      'Heritage Study Excursion to Hampi & Basavasagar',
      'Educational Trips',
      'Guided historical and ecological study tour for Classes 9 and 10 students.',
      '2026-11-05',
      'scene:trip',
      'School Administration'
    ],
    [
      'Karnataka Rajyotsava Cultural Programme',
      'Cultural Programmes',
      'Literary recitals, traditional drama, and music celebrating Kannada language and culture.',
      '2026-11-01',
      'scene:cultural',
      'School Administration'
    ],
    [
      'Investiture Ceremony & Student Council Oath',
      'School Functions',
      'Newly elected Head Boy, Head Girl, and House Captains receiving their ceremonial badges.',
      '2026-07-08',
      'scene:function',
      'School Administration'
    ]
  ];

  for (const g of gallerySeeds) {
    insertGallery.run(g[0], g[1], g[2], g[3], g[4], g[5]);
  }
}
