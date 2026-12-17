import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  bumpDataRevision,
  db,
  flushDatabaseToDisk,
  logAdminAudit,
} from './database.ts';
import { cleanString, isIsoDate } from './security.ts';
import {
  drawInstitutionalPageBorder,
  generateTablePdf,
  type TableColumn,
} from './reportPdfGenerator.ts';
import { drawSignatureAboveLine, resolveSignatureBufferForLabel } from './signatureHelpers.ts';
import type { AuthUser, UserRole } from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
}

type RequireAuthMiddleware = (
  allowedRoles?: UserRole[]
) => (req: AuthedRequest, res: Response, next: NextFunction) => void;

const ALLOWED_BUS_STATUSES = ['Active', 'Inactive', 'Under Maintenance'] as const;
const ALLOWED_ROUTE_STATUSES = ['Active', 'Inactive'] as const;
const ALLOWED_STUDENT_TRANSPORT_STATUSES = ['Using Bus', 'Not Using Bus'] as const;
const ALLOWED_PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card'] as const;
const ALLOWED_FUEL_TYPES = ['Diesel', 'Petrol', 'CNG', 'Electric'] as const;

const OFFICIAL_LOGO_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/sharana1_f13a014e.jpg'
);

function parseNonNegNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n * 100) / 100;
}

function parsePositiveNumber(val: unknown): number | null {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

function parseOptionalId(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || val === '0' || val === 0) return null;
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

function parseStopsArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((s) => cleanString(s, 120))
      .filter((s) => s.length > 0)
      .slice(0, 60);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed
            .map((s) => cleanString(s, 120))
            .filter((s) => s.length > 0)
            .slice(0, 60);
        }
      } catch {
        // fall through to delimiter split
      }
    }
    return trimmed
      .split(/[\n,]+/)
      .map((s) => cleanString(s, 120))
      .filter((s) => s.length > 0)
      .slice(0, 60);
  }
  return [];
}

function formatInr(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function computeTransportFeeStatus(
  totalFee: number,
  totalPaid: number
): 'Paid' | 'Partial' | 'Pending' | 'Unassigned' {
  if (totalFee <= 0 && totalPaid <= 0) return 'Unassigned';
  if (totalFee > 0 && totalPaid >= totalFee) return 'Paid';
  if (totalPaid > 0) return 'Partial';
  return 'Pending';
}

function generateUniqueTransportReceiptNo(): string {
  const year = new Date().getFullYear();
  const maxRow = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM transport_fee_payments`)
    .get() as { max_id: number };
  let seq = Number(maxRow?.max_id || 0) + 1;
  while (true) {
    const candidate = `SBR-TRP-${year}-${String(seq).padStart(4, '0')}`;
    const exists = db
      .prepare(`SELECT id FROM transport_fee_payments WHERE receipt_no = ?`)
      .get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

function recalculateTransportFeeAccount(
  studentId: number,
  academicYear: string,
  updatedBy: string,
  overrideTotalFee?: number,
  overrideNotes?: string
) {
  const existing = db
    .prepare(`SELECT * FROM transport_fee_accounts WHERE student_id = ? AND academic_year = ?`)
    .get(studentId, academicYear) as
    | {
        id: number;
        total_transport_fee: number;
        notes: string;
      }
    | undefined;

  const stTransport = db
    .prepare(`SELECT annual_fee FROM student_transport WHERE student_id = ?`)
    .get(studentId) as { annual_fee: number } | undefined;

  const paidRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paid), 0) AS total_paid
       FROM transport_fee_payments
       WHERE student_id = ? AND academic_year = ?`
    )
    .get(studentId, academicYear) as { total_paid: number };

  const totalTransportFee =
    overrideTotalFee !== undefined
      ? Math.max(0, Math.round(Number(overrideTotalFee) * 100) / 100)
      : existing
      ? Number(existing.total_transport_fee || 0)
      : Number(stTransport?.annual_fee || 0);

  const totalPaid = Math.round(Number(paidRow?.total_paid || 0) * 100) / 100;
  const pendingAmount = Math.max(0, Math.round((totalTransportFee - totalPaid) * 100) / 100);
  const feeStatus = computeTransportFeeStatus(totalTransportFee, totalPaid);
  const notes = overrideNotes !== undefined ? overrideNotes : String(existing?.notes || '');

  if (existing) {
    db.prepare(
      `UPDATE transport_fee_accounts
       SET total_transport_fee = ?, total_paid = ?, pending_amount = ?, fee_status = ?,
           notes = ?, updated_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(totalTransportFee, totalPaid, pendingAmount, feeStatus, notes, updatedBy, existing.id);
  } else {
    db.prepare(
      `INSERT INTO transport_fee_accounts (
         student_id, academic_year, total_transport_fee, total_paid, pending_amount,
         fee_status, notes, updated_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(studentId, academicYear, totalTransportFee, totalPaid, pendingAmount, feeStatus, notes, updatedBy);
  }

  return db
    .prepare(`SELECT * FROM transport_fee_accounts WHERE student_id = ? AND academic_year = ?`)
    .get(studentId, academicYear) as Record<string, unknown>;
}

function getLatestBusOdometers(): Map<number, number> {
  const map = new Map<number, number>();
  const fuelMax = db
    .prepare(`SELECT bus_id, MAX(odometer_km) AS max_km FROM transport_fuel_logs GROUP BY bus_id`)
    .all() as Array<{ bus_id: number; max_km: number }>;
  for (const r of fuelMax) {
    map.set(r.bus_id, Math.max(map.get(r.bus_id) || 0, Number(r.max_km || 0)));
  }
  const maintMax = db
    .prepare(`SELECT bus_id, MAX(odometer_km) AS max_km FROM transport_maintenance GROUP BY bus_id`)
    .all() as Array<{ bus_id: number; max_km: number }>;
  for (const r of maintMax) {
    map.set(r.bus_id, Math.max(map.get(r.bus_id) || 0, Number(r.max_km || 0)));
  }
  return map;
}

interface MaintenanceAlert {
  maintenance_id: number;
  bus_id: number;
  bus_number: string;
  registration_number: string;
  service_type: string;
  last_service_date: string;
  next_service_due_date: string;
  next_service_due_km: number;
  current_odometer_km: number;
  severity: 'overdue' | 'upcoming';
  reason: string;
  days_remaining: number | null;
  km_remaining: number | null;
}

function computeMaintenanceAlerts(): MaintenanceAlert[] {
  const odometers = getLatestBusOdometers();
  const rows = db
    .prepare(
      `SELECT m.*, b.bus_number, b.registration_number
       FROM transport_maintenance m
       JOIN transport_buses b ON b.id = m.bus_id
       WHERE m.id IN (
         SELECT MAX(id) FROM transport_maintenance GROUP BY bus_id, service_type
       )
       ORDER BY m.next_service_due_date ASC, m.id DESC`
    )
    .all() as Array<{
    id: number;
    bus_id: number;
    bus_number: string;
    registration_number: string;
    service_type: string;
    service_date: string;
    odometer_km: number;
    next_service_due_date: string;
    next_service_due_km: number;
  }>;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const alerts: MaintenanceAlert[] = [];

  for (const row of rows) {
    const latestKm = Math.max(Number(row.odometer_km || 0), odometers.get(row.bus_id) || 0);
    let daysRemaining: number | null = null;
    if (row.next_service_due_date && isIsoDate(row.next_service_due_date)) {
      const due = new Date(`${row.next_service_due_date}T00:00:00`);
      daysRemaining = Math.ceil((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    }
    const kmRemaining =
      row.next_service_due_km > 0 ? Math.round((row.next_service_due_km - latestKm) * 10) / 10 : null;

    const isDateOverdue = daysRemaining !== null && daysRemaining < 0;
    const isKmOverdue = kmRemaining !== null && kmRemaining <= 0;
    const isDateUpcoming = daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 30;
    const isKmUpcoming = kmRemaining !== null && kmRemaining > 0 && kmRemaining <= 500;

    if (isDateOverdue || isKmOverdue) {
      const reasons: string[] = [];
      if (isDateOverdue && daysRemaining !== null) {
        reasons.push(`Overdue by ${Math.abs(daysRemaining)} day${Math.abs(daysRemaining) === 1 ? '' : 's'}`);
      }
      if (isKmOverdue && kmRemaining !== null) {
        reasons.push(`Exceeded due KM by ${Math.abs(kmRemaining)} km`);
      }
      alerts.push({
        maintenance_id: row.id,
        bus_id: row.bus_id,
        bus_number: row.bus_number,
        registration_number: row.registration_number,
        service_type: row.service_type,
        last_service_date: row.service_date,
        next_service_due_date: row.next_service_due_date,
        next_service_due_km: row.next_service_due_km,
        current_odometer_km: latestKm,
        severity: 'overdue',
        reason: reasons.join(' · '),
        days_remaining: daysRemaining,
        km_remaining: kmRemaining,
      });
    } else if (isDateUpcoming || isKmUpcoming) {
      const reasons: string[] = [];
      if (isDateUpcoming && daysRemaining !== null) {
        reasons.push(
          daysRemaining === 0
            ? 'Due today'
            : `Due in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`
        );
      }
      if (isKmUpcoming && kmRemaining !== null) {
        reasons.push(`${kmRemaining} km remaining`);
      }
      alerts.push({
        maintenance_id: row.id,
        bus_id: row.bus_id,
        bus_number: row.bus_number,
        registration_number: row.registration_number,
        service_type: row.service_type,
        last_service_date: row.service_date,
        next_service_due_date: row.next_service_due_date,
        next_service_due_km: row.next_service_due_km,
        current_odometer_km: latestKm,
        severity: 'upcoming',
        reason: reasons.join(' · '),
        days_remaining: daysRemaining,
        km_remaining: kmRemaining,
      });
    }
  }

  alerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'overdue' ? -1 : 1;
    return (a.days_remaining ?? 9999) - (b.days_remaining ?? 9999);
  });

  return alerts;
}

interface TransportReportSpec {
  type: string;
  title: string;
  subtitle: string;
  summaryLine: string;
  landscape: boolean;
  columns: TableColumn[];
  rows: Array<Record<string, string | number>>;
  filenameSlug: string;
}

const VALID_REPORT_TYPES = [
  'bus-wise-students',
  'route-wise-students',
  'class-wise-students',
  'parent-contacts',
  'fee-collection',
  'pending-fees',
  'fuel-expenses',
  'maintenance-expenses',
  'monthly-expenses',
  'annual-expenses',
] as const;

type TransportReportType = (typeof VALID_REPORT_TYPES)[number];

function buildTransportReportData(
  reportType: TransportReportType,
  query: Record<string, unknown>
): TransportReportSpec {
  const academicYear = cleanString(query.academic_year, 20) || '2026-2027';
  const busId = parseOptionalId(query.bus_id);
  const routeId = parseOptionalId(query.route_id);
  const classId = parseOptionalId(query.class_id);
  const fromDate = cleanString(query.from_date, 20);
  const toDate = cleanString(query.to_date, 20);
  const yearFilter = cleanString(query.year, 10) || String(new Date().getFullYear());

  if (
    reportType === 'bus-wise-students' ||
    reportType === 'route-wise-students' ||
    reportType === 'class-wise-students' ||
    reportType === 'parent-contacts'
  ) {
    const conditions: string[] = [`s.status != 'Inactive'`, `st.transport_status = 'Using Bus'`];
    const params: unknown[] = [];
    if (busId) {
      conditions.push(`st.bus_id = ?`);
      params.push(busId);
    }
    if (routeId) {
      conditions.push(`st.route_id = ?`);
      params.push(routeId);
    }
    if (classId) {
      conditions.push(`s.class_id = ?`);
      params.push(classId);
    }

    const orderSql =
      reportType === 'bus-wise-students'
        ? `ORDER BY COALESCE(b.bus_number, 'ZZZ') ASC, c.sort_order ASC, s.full_name ASC`
        : reportType === 'route-wise-students'
        ? `ORDER BY COALESCE(r.route_number, 'ZZZ') ASC, st.boarding_point ASC, s.full_name ASC`
        : `ORDER BY c.sort_order ASC, c.name ASC, c.section ASC, s.full_name ASC`;

    const records = db
      .prepare(
        `SELECT
           s.id AS student_id,
           COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
           s.full_name AS student_name,
           COALESCE(c.name, 'Unassigned') AS class_name,
           COALESCE(c.section, 'A') AS section,
           COALESCE(b.bus_number, 'Unassigned') AS bus_number,
           COALESCE(b.registration_number, '') AS registration_number,
           COALESCE(b.driver_name, '') AS driver_name,
           COALESCE(r.route_number, 'Unassigned') AS route_number,
           COALESCE(r.route_name, '') AS route_name,
           st.boarding_point,
           st.distance_km,
           COALESCE(NULLIF(st.parent_name, ''), NULLIF(s.father_name, ''), s.guardian_name, '') AS parent_name,
           COALESCE(NULLIF(st.parent_mobile, ''), s.guardian_phone, '') AS parent_mobile,
           st.alt_contact_number,
           st.monthly_fee,
           st.annual_fee
         FROM student_transport st
         JOIN students s ON s.id = st.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN transport_buses b ON b.id = st.bus_id
         LEFT JOIN transport_routes r ON r.id = st.route_id
         WHERE ${conditions.join(' AND ')}
         ${orderSql}`
      )
      .all(...params) as Array<Record<string, unknown>>;

    if (reportType === 'parent-contacts') {
      return {
        type: reportType,
        title: 'Transport Parent Contact List',
        subtitle: `Academic Year ${academicYear} · Authorised Transport Directory`,
        summaryLine: `Total Students Using Bus: ${records.length}`,
        landscape: true,
        filenameSlug: `Transport_Parent_Contact_List_${academicYear}`,
        columns: [
          { header: '#', key: 'sl', width: 5, align: 'center' },
          { header: 'Adm. No', key: 'adm', width: 12 },
          { header: 'Student Name', key: 'student', width: 18 },
          { header: 'Class', key: 'cls', width: 10 },
          { header: 'Bus No', key: 'bus', width: 10 },
          { header: 'Route / Stop', key: 'stop', width: 18 },
          { header: 'Parent / Guardian', key: 'parent', width: 16 },
          { header: 'Parent Mobile', key: 'mobile', width: 13 },
          { header: 'Alt. Contact', key: 'alt', width: 13 },
        ],
        rows: records.map((r, i) => ({
          sl: i + 1,
          adm: String(r.admission_number || ''),
          student: String(r.student_name || ''),
          cls: `${r.class_name} - ${r.section}`,
          bus: String(r.bus_number || '—'),
          stop: [r.route_number, r.boarding_point].filter(Boolean).join(' · ') || '—',
          parent: String(r.parent_name || '—'),
          mobile: String(r.parent_mobile || '—'),
          alt: String(r.alt_contact_number || '—'),
        })),
      };
    }

    const titleMap: Record<string, string> = {
      'bus-wise-students': 'Bus-Wise Transport Student List',
      'route-wise-students': 'Route-Wise Transport Student List',
      'class-wise-students': 'Class-Wise Transport Student List',
    };

    const totalAnnual = records.reduce((s, r) => s + Number(r.annual_fee || 0), 0);

    return {
      type: reportType,
      title: titleMap[reportType],
      subtitle: `Academic Year ${academicYear} · School Transport Roster`,
      summaryLine: `Total Students: ${records.length} · Total Annual Transport Fee: ${formatInr(totalAnnual)}`,
      landscape: true,
      filenameSlug: `${titleMap[reportType].replace(/\s+/g, '_')}_${academicYear}`,
      columns: [
        { header: '#', key: 'sl', width: 5, align: 'center' },
        { header: 'Adm. No', key: 'adm', width: 11 },
        { header: 'Student Name', key: 'student', width: 17 },
        { header: 'Class', key: 'cls', width: 10 },
        { header: 'Bus No', key: 'bus', width: 10 },
        { header: 'Route', key: 'route', width: 14 },
        { header: 'Boarding Stop', key: 'stop', width: 14 },
        { header: 'KM', key: 'km', width: 6, align: 'right' },
        { header: 'Parent Mobile', key: 'mobile', width: 12 },
        { header: 'Annual Fee', key: 'fee', width: 11, align: 'right' },
      ],
      rows: records.map((r, i) => ({
        sl: i + 1,
        adm: String(r.admission_number || ''),
        student: String(r.student_name || ''),
        cls: `${r.class_name} - ${r.section}`,
        bus: String(r.bus_number || '—'),
        route: [r.route_number, r.route_name].filter(Boolean).join(' - ') || '—',
        stop: String(r.boarding_point || '—'),
        km: Number(r.distance_km || 0),
        mobile: String(r.parent_mobile || '—'),
        fee: formatInr(Number(r.annual_fee || 0)),
      })),
    };
  }

  if (reportType === 'fee-collection') {
    const conditions: string[] = [`p.academic_year = ?`];
    const params: unknown[] = [academicYear];
    if (busId) {
      conditions.push(`COALESCE(p.bus_id, st.bus_id) = ?`);
      params.push(busId);
    }
    if (routeId) {
      conditions.push(`COALESCE(p.route_id, st.route_id) = ?`);
      params.push(routeId);
    }
    if (classId) {
      conditions.push(`s.class_id = ?`);
      params.push(classId);
    }
    if (fromDate && isIsoDate(fromDate)) {
      conditions.push(`p.payment_date >= ?`);
      params.push(fromDate);
    }
    if (toDate && isIsoDate(toDate)) {
      conditions.push(`p.payment_date <= ?`);
      params.push(toDate);
    }

    const payments = db
      .prepare(
        `SELECT
           p.receipt_no,
           p.payment_date,
           p.amount_paid,
           p.payment_mode,
           p.reference_no,
           p.collected_by,
           COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
           s.full_name AS student_name,
           COALESCE(c.name, 'Unassigned') AS class_name,
           COALESCE(c.section, 'A') AS section,
           COALESCE(b.bus_number, '—') AS bus_number,
           COALESCE(r.route_number, '—') AS route_number
         FROM transport_fee_payments p
         JOIN students s ON s.id = p.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN student_transport st ON st.student_id = s.id
         LEFT JOIN transport_buses b ON b.id = COALESCE(p.bus_id, st.bus_id)
         LEFT JOIN transport_routes r ON r.id = COALESCE(p.route_id, st.route_id)
         WHERE ${conditions.join(' AND ')}
         ORDER BY p.payment_date DESC, p.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const totalCollected = payments.reduce((sum, r) => sum + Number(r.amount_paid || 0), 0);

    return {
      type: reportType,
      title: 'Transport Fee Collection Report',
      subtitle: `Academic Year ${academicYear}${fromDate || toDate ? ` · ${fromDate || 'Start'} to ${toDate || 'Present'}` : ''}`,
      summaryLine: `Total Receipts: ${payments.length} · Total Collected: ${formatInr(totalCollected)}`,
      landscape: true,
      filenameSlug: `Transport_Fee_Collection_${academicYear}`,
      columns: [
        { header: '#', key: 'sl', width: 5, align: 'center' },
        { header: 'Receipt No', key: 'receipt', width: 15 },
        { header: 'Date', key: 'date', width: 11 },
        { header: 'Student Name', key: 'student', width: 18 },
        { header: 'Class', key: 'cls', width: 10 },
        { header: 'Bus / Route', key: 'busRoute', width: 14 },
        { header: 'Mode', key: 'mode', width: 10 },
        { header: 'Amount Paid', key: 'amount', width: 13, align: 'right' },
        { header: 'Collected By', key: 'collector', width: 13 },
      ],
      rows: payments.map((p, i) => ({
        sl: i + 1,
        receipt: String(p.receipt_no || ''),
        date: String(p.payment_date || ''),
        student: `${p.student_name} (${p.admission_number})`,
        cls: `${p.class_name} - ${p.section}`,
        busRoute: `${p.bus_number} / ${p.route_number}`,
        mode: String(p.payment_mode || ''),
        amount: formatInr(Number(p.amount_paid || 0)),
        collector: String(p.collected_by || 'Admin'),
      })),
    };
  }

  if (reportType === 'pending-fees') {
    const conditions: string[] = [
      `s.status != 'Inactive'`,
      `(st.transport_status = 'Using Bus' OR tfa.total_transport_fee > 0)`,
    ];
    const params: unknown[] = [academicYear, academicYear];
    if (busId) {
      conditions.push(`st.bus_id = ?`);
      params.push(busId);
    }
    if (routeId) {
      conditions.push(`st.route_id = ?`);
      params.push(routeId);
    }
    if (classId) {
      conditions.push(`s.class_id = ?`);
      params.push(classId);
    }

    const raw = db
      .prepare(
        `SELECT
           s.id AS student_id,
           COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
           s.full_name AS student_name,
           COALESCE(c.name, 'Unassigned') AS class_name,
           COALESCE(c.section, 'A') AS section,
           COALESCE(b.bus_number, '—') AS bus_number,
           COALESCE(r.route_number, '—') AS route_number,
           COALESCE(NULLIF(st.parent_mobile, ''), s.guardian_phone, '') AS parent_mobile,
           COALESCE(tfa.total_transport_fee, st.annual_fee, 0) AS total_fee,
           COALESCE((SELECT SUM(amount_paid) FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?), 0) AS total_paid
         FROM students s
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN student_transport st ON st.student_id = s.id
         LEFT JOIN transport_buses b ON b.id = st.bus_id
         LEFT JOIN transport_routes r ON r.id = st.route_id
         LEFT JOIN transport_fee_accounts tfa ON tfa.student_id = s.id AND tfa.academic_year = ?
         WHERE ${conditions.join(' AND ')}
         ORDER BY c.sort_order ASC, s.full_name ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const pendingRows = raw
      .map((r) => {
        const totalFee = Number(r.total_fee || 0);
        const totalPaid = Number(r.total_paid || 0);
        const pending = Math.max(0, Math.round((totalFee - totalPaid) * 100) / 100);
        return {
          admission_number: String(r.admission_number || ''),
          student_name: String(r.student_name || ''),
          class_name: String(r.class_name || ''),
          section: String(r.section || ''),
          bus_number: String(r.bus_number || '—'),
          route_number: String(r.route_number || '—'),
          parent_mobile: String(r.parent_mobile || '—'),
          totalFee,
          totalPaid,
          pending,
        };
      })
      .filter((r) => r.pending > 0);

    const totalPending = pendingRows.reduce((sum, r) => sum + r.pending, 0);

    return {
      type: reportType,
      title: 'Pending Transport Fee Report',
      subtitle: `Academic Year ${academicYear} · Outstanding Dues`,
      summaryLine: `Students With Pending Dues: ${pendingRows.length} · Total Pending Amount: ${formatInr(totalPending)}`,
      landscape: true,
      filenameSlug: `Pending_Transport_Fee_Report_${academicYear}`,
      columns: [
        { header: '#', key: 'sl', width: 5, align: 'center' },
        { header: 'Adm. No', key: 'adm', width: 11 },
        { header: 'Student Name', key: 'student', width: 18 },
        { header: 'Class', key: 'cls', width: 10 },
        { header: 'Bus / Route', key: 'busRoute', width: 13 },
        { header: 'Parent Mobile', key: 'mobile', width: 12 },
        { header: 'Total Fee', key: 'total', width: 12, align: 'right' },
        { header: 'Paid', key: 'paid', width: 12, align: 'right' },
        { header: 'Pending Due', key: 'pending', width: 12, align: 'right' },
      ],
      rows: pendingRows.map((r, i) => ({
        sl: i + 1,
        adm: String(r.admission_number || ''),
        student: String(r.student_name || ''),
        cls: `${r.class_name} - ${r.section}`,
        busRoute: `${r.bus_number} / ${r.route_number}`,
        mobile: String(r.parent_mobile || '—'),
        total: formatInr(r.totalFee),
        paid: formatInr(r.totalPaid),
        pending: formatInr(r.pending),
      })),
    };
  }

  if (reportType === 'fuel-expenses') {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (busId) {
      conditions.push(`f.bus_id = ?`);
      params.push(busId);
    }
    if (fromDate && isIsoDate(fromDate)) {
      conditions.push(`f.filling_date >= ?`);
      params.push(fromDate);
    }
    if (toDate && isIsoDate(toDate)) {
      conditions.push(`f.filling_date <= ?`);
      params.push(toDate);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const logs = db
      .prepare(
        `SELECT f.*, b.bus_number, b.registration_number
         FROM transport_fuel_logs f
         JOIN transport_buses b ON b.id = f.bus_id
         ${whereSql}
         ORDER BY b.bus_number ASC, f.filling_date DESC, f.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const totalLitres = logs.reduce((s, r) => s + Number(r.quantity_litres || 0), 0);
    const totalCost = logs.reduce((s, r) => s + Number(r.total_amount || 0), 0);

    return {
      type: reportType,
      title: 'Bus-Wise Fuel Expense Report',
      subtitle: `${fromDate || 'All Dates'} to ${toDate || 'Present'}`,
      summaryLine: `Entries: ${logs.length} · Total Fuel: ${totalLitres.toFixed(2)} L · Total Expense: ${formatInr(totalCost)}`,
      landscape: true,
      filenameSlug: `Bus_Wise_Fuel_Expense_Report`,
      columns: [
        { header: '#', key: 'sl', width: 5, align: 'center' },
        { header: 'Bus No', key: 'bus', width: 11 },
        { header: 'Date', key: 'date', width: 11 },
        { header: 'Fuel Type', key: 'fuel', width: 9 },
        { header: 'Qty (L)', key: 'qty', width: 9, align: 'right' },
        { header: 'Rate/L', key: 'rate', width: 10, align: 'right' },
        { header: 'Total Amount', key: 'total', width: 13, align: 'right' },
        { header: 'Odometer KM', key: 'odo', width: 11, align: 'right' },
        { header: 'Fuel Station', key: 'station', width: 16 },
        { header: 'Remarks', key: 'remarks', width: 14 },
      ],
      rows: logs.map((r, i) => ({
        sl: i + 1,
        bus: `${r.bus_number}`,
        date: String(r.filling_date || ''),
        fuel: String(r.fuel_type || ''),
        qty: Number(r.quantity_litres || 0).toFixed(2),
        rate: formatInr(Number(r.rate_per_litre || 0)),
        total: formatInr(Number(r.total_amount || 0)),
        odo: Number(r.odometer_km || 0),
        station: String(r.fuel_station || '—'),
        remarks: String(r.remarks || '—'),
      })),
    };
  }

  if (reportType === 'maintenance-expenses') {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (busId) {
      conditions.push(`m.bus_id = ?`);
      params.push(busId);
    }
    if (fromDate && isIsoDate(fromDate)) {
      conditions.push(`m.service_date >= ?`);
      params.push(fromDate);
    }
    if (toDate && isIsoDate(toDate)) {
      conditions.push(`m.service_date <= ?`);
      params.push(toDate);
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const logs = db
      .prepare(
        `SELECT m.*, b.bus_number, b.registration_number
         FROM transport_maintenance m
         JOIN transport_buses b ON b.id = m.bus_id
         ${whereSql}
         ORDER BY b.bus_number ASC, m.service_date DESC, m.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const totalCost = logs.reduce((s, r) => s + Number(r.service_cost || 0), 0);

    return {
      type: reportType,
      title: 'Bus-Wise Maintenance & Service Expense Report',
      subtitle: `${fromDate || 'All Dates'} to ${toDate || 'Present'}`,
      summaryLine: `Service Records: ${logs.length} · Total Maintenance Expense: ${formatInr(totalCost)}`,
      landscape: true,
      filenameSlug: `Bus_Wise_Maintenance_Expense_Report`,
      columns: [
        { header: '#', key: 'sl', width: 5, align: 'center' },
        { header: 'Bus No', key: 'bus', width: 10 },
        { header: 'Reg. No', key: 'reg', width: 12 },
        { header: 'Service Date', key: 'date', width: 11 },
        { header: 'Service Type', key: 'type', width: 13 },
        { header: 'Description / Parts', key: 'desc', width: 20 },
        { header: 'Service Centre', key: 'centre', width: 14 },
        { header: 'Cost', key: 'cost', width: 11, align: 'right' },
        { header: 'Next Due', key: 'nextDue', width: 12 },
      ],
      rows: logs.map((r, i) => ({
        sl: i + 1,
        bus: String(r.bus_number || ''),
        reg: String(r.registration_number || ''),
        date: String(r.service_date || ''),
        type: String(r.service_type || ''),
        desc: [r.description, r.spare_parts ? `Parts: ${r.spare_parts}` : ''].filter(Boolean).join(' · ') || '—',
        centre: String(r.service_centre || '—'),
        cost: formatInr(Number(r.service_cost || 0)),
        nextDue:
          [
            r.next_service_due_date ? String(r.next_service_due_date) : '',
            Number(r.next_service_due_km || 0) > 0 ? `${r.next_service_due_km} km` : '',
          ]
            .filter(Boolean)
            .join(' / ') || '—',
      })),
    };
  }

  if (reportType === 'monthly-expenses') {
    const busClauseFuel = busId ? `AND bus_id = ?` : '';
    const busClauseMaint = busId ? `AND bus_id = ?` : '';
    const fuelParams = busId ? [`${yearFilter}-%`, busId] : [`${yearFilter}-%`];
    const maintParams = busId ? [`${yearFilter}-%`, busId] : [`${yearFilter}-%`];

    const fuelByMonth = db
      .prepare(
        `SELECT substr(filling_date, 1, 7) AS ym, COALESCE(SUM(quantity_litres), 0) AS litres, COALESCE(SUM(total_amount), 0) AS cost
         FROM transport_fuel_logs
         WHERE filling_date LIKE ? ${busClauseFuel}
         GROUP BY ym`
      )
      .all(...fuelParams) as Array<{ ym: string; litres: number; cost: number }>;

    const maintByMonth = db
      .prepare(
        `SELECT substr(service_date, 1, 7) AS ym, COUNT(*) AS services, COALESCE(SUM(service_cost), 0) AS cost
         FROM transport_maintenance
         WHERE service_date LIKE ? ${busClauseMaint}
         GROUP BY ym`
      )
      .all(...maintParams) as Array<{ ym: string; services: number; cost: number }>;

    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const fuelMap = new Map(fuelByMonth.map((r) => [r.ym, r]));
    const maintMap = new Map(maintByMonth.map((r) => [r.ym, r]));

    let grandFuel = 0;
    let grandMaint = 0;
    const rows: Array<Record<string, string | number>> = [];

    for (let m = 1; m <= 12; m++) {
      const ym = `${yearFilter}-${String(m).padStart(2, '0')}`;
      const f = fuelMap.get(ym);
      const mt = maintMap.get(ym);
      const fCost = Number(f?.cost || 0);
      const mCost = Number(mt?.cost || 0);
      const total = Math.round((fCost + mCost) * 100) / 100;
      grandFuel += fCost;
      grandMaint += mCost;
      rows.push({
        month: `${monthNames[m - 1]} ${yearFilter}`,
        litres: Number(f?.litres || 0).toFixed(2),
        fuelCost: formatInr(fCost),
        services: Number(mt?.services || 0),
        maintCost: formatInr(mCost),
        total: formatInr(total),
      });
    }

    return {
      type: reportType,
      title: `Total Monthly Transport Expenses (${yearFilter})`,
      subtitle: 'Combined Fuel & Maintenance Expense Breakdown',
      summaryLine: `Annual Fuel: ${formatInr(grandFuel)} · Annual Maintenance: ${formatInr(grandMaint)} · Combined Total: ${formatInr(grandFuel + grandMaint)}`,
      landscape: false,
      filenameSlug: `Monthly_Transport_Expenses_${yearFilter}`,
      columns: [
        { header: 'Month', key: 'month', width: 22 },
        { header: 'Fuel (L)', key: 'litres', width: 12, align: 'right' },
        { header: 'Fuel Expense', key: 'fuelCost', width: 18, align: 'right' },
        { header: 'Services', key: 'services', width: 10, align: 'center' },
        { header: 'Maintenance Cost', key: 'maintCost', width: 18, align: 'right' },
        { header: 'Total Expense', key: 'total', width: 20, align: 'right' },
      ],
      rows,
    };
  }

  // annual-expenses (Bus-wise annual breakdown)
  const buses = db
    .prepare(`SELECT id, bus_number, registration_number, bus_name, status FROM transport_buses ORDER BY bus_number ASC`)
    .all() as Array<{
    id: number;
    bus_number: string;
    registration_number: string;
    bus_name: string;
    status: string;
  }>;

  let grandFuel = 0;
  let grandMaint = 0;
  let grandFeeCollected = 0;

  const annualRows = buses.map((b, i) => {
    const fuelRow = db
      .prepare(
        `SELECT COALESCE(SUM(quantity_litres), 0) AS litres, COALESCE(SUM(total_amount), 0) AS cost
         FROM transport_fuel_logs
         WHERE bus_id = ? AND filling_date LIKE ?`
      )
      .get(b.id, `${yearFilter}-%`) as { litres: number; cost: number };

    const maintRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(service_cost), 0) AS cost
         FROM transport_maintenance
         WHERE bus_id = ? AND service_date LIKE ?`
      )
      .get(b.id, `${yearFilter}-%`) as { cnt: number; cost: number };

    const feeRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount_paid), 0) AS collected
         FROM transport_fee_payments
         WHERE bus_id = ? AND academic_year = ?`
      )
      .get(b.id, academicYear) as { collected: number };

    const fCost = Number(fuelRow?.cost || 0);
    const mCost = Number(maintRow?.cost || 0);
    const collected = Number(feeRow?.collected || 0);
    const totalExp = Math.round((fCost + mCost) * 100) / 100;
    grandFuel += fCost;
    grandMaint += mCost;
    grandFeeCollected += collected;

    return {
      sl: i + 1,
      bus: b.bus_number,
      reg: b.registration_number,
      litres: Number(fuelRow?.litres || 0).toFixed(2),
      fuelCost: formatInr(fCost),
      maintCost: formatInr(mCost),
      totalExp: formatInr(totalExp),
      feeCollected: formatInr(collected),
    };
  });

  return {
    type: 'annual-expenses',
    title: `Total Annual Transport Expenses (${yearFilter})`,
    subtitle: `Bus-Wise Fuel, Maintenance & Fee Summary (Academic Year ${academicYear})`,
    summaryLine: `Fuel: ${formatInr(grandFuel)} · Maintenance: ${formatInr(grandMaint)} · Total Expenses: ${formatInr(grandFuel + grandMaint)} · Fee Collected: ${formatInr(grandFeeCollected)}`,
    landscape: true,
    filenameSlug: `Annual_Transport_Expenses_${yearFilter}`,
    columns: [
      { header: '#', key: 'sl', width: 5, align: 'center' },
      { header: 'Bus No', key: 'bus', width: 12 },
      { header: 'Registration No', key: 'reg', width: 15 },
      { header: 'Fuel (L)', key: 'litres', width: 10, align: 'right' },
      { header: 'Annual Fuel Cost', key: 'fuelCost', width: 15, align: 'right' },
      { header: 'Annual Maintenance', key: 'maintCost', width: 15, align: 'right' },
      { header: 'Total Expense', key: 'totalExp', width: 14, align: 'right' },
      { header: 'Transport Fee Collected', key: 'feeCollected', width: 16, align: 'right' },
    ],
    rows: annualRows,
  };
}

export function registerTransportRoutes(
  app: Express,
  requireAuth: RequireAuthMiddleware
): void {
  // ==========================================================================
  // 1. TRANSPORT DASHBOARD SUMMARY (ADMIN ONLY)
  // ==========================================================================
  app.get(
    '/api/transport/summary',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const academicYear = cleanString(req.query.academic_year, 20) || '2026-2027';
      const now = new Date();
      const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}%`;
      const currentYearPrefix = `${now.getFullYear()}-%`;

      const busStats = db
        .prepare(
          `SELECT
             COUNT(*) AS total_buses,
             SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active_buses,
             SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END) AS inactive_buses,
             SUM(CASE WHEN status = 'Under Maintenance' THEN 1 ELSE 0 END) AS maintenance_buses,
             COALESCE(SUM(seating_capacity), 0) AS total_capacity
           FROM transport_buses`
        )
        .get() as Record<string, number>;

      const routeStats = db
        .prepare(
          `SELECT
             COUNT(*) AS total_routes,
             SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active_routes
           FROM transport_routes`
        )
        .get() as Record<string, number>;

      const studentUsingBusCount = (
        db
          .prepare(
            `SELECT COUNT(*) AS c
             FROM student_transport st
             JOIN students s ON s.id = st.student_id
             WHERE s.status != 'Inactive' AND st.transport_status = 'Using Bus'`
          )
          .get() as { c: number }
      ).c;

      const feeRows = db
        .prepare(
          `SELECT
             COALESCE(tfa.total_transport_fee, st.annual_fee, 0) AS total_fee,
             COALESCE((SELECT SUM(amount_paid) FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?), 0) AS total_paid
           FROM students s
           LEFT JOIN student_transport st ON st.student_id = s.id
           LEFT JOIN transport_fee_accounts tfa ON tfa.student_id = s.id AND tfa.academic_year = ?
           WHERE s.status != 'Inactive' AND (st.transport_status = 'Using Bus' OR tfa.total_transport_fee > 0)`
        )
        .all(academicYear, academicYear) as Array<{ total_fee: number; total_paid: number }>;

      let totalTransportFee = 0;
      let totalFeeCollected = 0;
      let totalFeePending = 0;
      for (const r of feeRows) {
        const tf = Number(r.total_fee || 0);
        const tp = Number(r.total_paid || 0);
        totalTransportFee += tf;
        totalFeeCollected += tp;
        totalFeePending += Math.max(0, tf - tp);
      }

      const monthFuel = (
        db
          .prepare(`SELECT COALESCE(SUM(total_amount), 0) AS c FROM transport_fuel_logs WHERE filling_date LIKE ?`)
          .get(currentMonthPrefix) as { c: number }
      ).c;

      const yearFuel = (
        db
          .prepare(`SELECT COALESCE(SUM(total_amount), 0) AS c FROM transport_fuel_logs WHERE filling_date LIKE ?`)
          .get(currentYearPrefix) as { c: number }
      ).c;

      const monthMaint = (
        db
          .prepare(`SELECT COALESCE(SUM(service_cost), 0) AS c FROM transport_maintenance WHERE service_date LIKE ?`)
          .get(currentMonthPrefix) as { c: number }
      ).c;

      const yearMaint = (
        db
          .prepare(`SELECT COALESCE(SUM(service_cost), 0) AS c FROM transport_maintenance WHERE service_date LIKE ?`)
          .get(currentYearPrefix) as { c: number }
      ).c;

      const alerts = computeMaintenanceAlerts();

      res.json({
        academicYear,
        summary: {
          totalBuses: Number(busStats?.total_buses || 0),
          activeBuses: Number(busStats?.active_buses || 0),
          inactiveBuses: Number(busStats?.inactive_buses || 0),
          maintenanceBuses: Number(busStats?.maintenance_buses || 0),
          totalCapacity: Number(busStats?.total_capacity || 0),
          totalRoutes: Number(routeStats?.total_routes || 0),
          activeRoutes: Number(routeStats?.active_routes || 0),
          studentsUsingBus: studentUsingBusCount,
          totalTransportFee: Math.round(totalTransportFee * 100) / 100,
          totalFeeCollected: Math.round(totalFeeCollected * 100) / 100,
          totalFeePending: Math.round(totalFeePending * 100) / 100,
          monthlyFuelExpense: Math.round(Number(monthFuel || 0) * 100) / 100,
          monthlyMaintenanceExpense: Math.round(Number(monthMaint || 0) * 100) / 100,
          monthlyTotalExpense: Math.round((Number(monthFuel || 0) + Number(monthMaint || 0)) * 100) / 100,
          annualFuelExpense: Math.round(Number(yearFuel || 0) * 100) / 100,
          annualMaintenanceExpense: Math.round(Number(yearMaint || 0) * 100) / 100,
          annualTotalExpense: Math.round((Number(yearFuel || 0) + Number(yearMaint || 0)) * 100) / 100,
          overdueAlertsCount: alerts.filter((a) => a.severity === 'overdue').length,
          upcomingAlertsCount: alerts.filter((a) => a.severity === 'upcoming').length,
        },
        alerts,
      });
    }
  );

  // ==========================================================================
  // 2. BUS MANAGEMENT CRUD (ADMIN ONLY)
  // ==========================================================================
  app.get('/api/transport/buses', requireAuth(['admin']), (_req: AuthedRequest, res: Response) => {
    const odometers = getLatestBusOdometers();
    const buses = db
      .prepare(
        `SELECT b.*,
                (SELECT COUNT(*) FROM student_transport st JOIN students s ON s.id = st.student_id
                 WHERE st.bus_id = b.id AND st.transport_status = 'Using Bus' AND s.status != 'Inactive') AS assigned_students,
                (SELECT COUNT(*) FROM transport_routes r WHERE r.bus_id = b.id) AS assigned_routes_count,
                (SELECT COALESCE(SUM(total_amount), 0) FROM transport_fuel_logs f WHERE f.bus_id = b.id) AS total_fuel_expense,
                (SELECT COALESCE(SUM(service_cost), 0) FROM transport_maintenance m WHERE m.bus_id = b.id) AS total_maintenance_expense
         FROM transport_buses b
         ORDER BY b.bus_number ASC, b.id ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const enriched = buses.map((b) => ({
      ...b,
      latest_odometer_km: odometers.get(Number(b.id)) || 0,
    }));

    res.json({ buses: enriched });
  });

  app.post('/api/transport/buses', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const busNumber = cleanString(req.body?.bus_number, 40);
    const registrationNumber = cleanString(req.body?.registration_number, 40).toUpperCase();
    const busName = cleanString(req.body?.bus_name, 120);
    const routeName = cleanString(req.body?.route_name, 160);
    const driverName = cleanString(req.body?.driver_name, 120);
    const driverMobile = cleanString(req.body?.driver_mobile, 25);
    const conductorName = cleanString(req.body?.conductor_name, 120);
    const conductorMobile = cleanString(req.body?.conductor_mobile, 25);
    const seatingCapacity = Math.floor(parseNonNegNumber(req.body?.seating_capacity, 0));
    const statusRaw = cleanString(req.body?.status, 30) || 'Active';
    const notes = cleanString(req.body?.notes, 500);

    if (!busNumber || !registrationNumber) {
      res.status(400).json({ error: 'Bus Number and Vehicle Registration Number are required.' });
      return;
    }
    if (!(ALLOWED_BUS_STATUSES as readonly string[]).includes(statusRaw)) {
      res.status(400).json({ error: 'Invalid bus status selected.' });
      return;
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO transport_buses (
             bus_number, registration_number, bus_name, route_name,
             driver_name, driver_mobile, conductor_name, conductor_mobile,
             seating_capacity, status, notes
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          busNumber,
          registrationNumber,
          busName,
          routeName,
          driverName,
          driverMobile,
          conductorName,
          conductorMobile,
          seatingCapacity,
          statusRaw,
          notes
        );

      const newId = Number(result.lastInsertRowid);
      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'CREATE_TRANSPORT_BUS',
        'transport_buses',
        String(newId),
        `Added bus ${busNumber} (${registrationNumber})`
      );

      const created = db.prepare(`SELECT * FROM transport_buses WHERE id = ?`).get(newId);
      res.status(201).json({ bus: created });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({
          error: 'A bus with this Bus Number or Vehicle Registration Number already exists.',
        });
        return;
      }
      console.error('Create bus error:', err);
      res.status(500).json({ error: 'Unable to save bus record.' });
    }
  });

  app.put('/api/transport/buses/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bus ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM transport_buses WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Bus record not found.' });
      return;
    }

    const busNumber = cleanString(req.body?.bus_number, 40) || String(existing.bus_number);
    const registrationNumber =
      cleanString(req.body?.registration_number, 40).toUpperCase() ||
      String(existing.registration_number);
    const busName =
      req.body?.bus_name !== undefined ? cleanString(req.body.bus_name, 120) : String(existing.bus_name || '');
    const routeName =
      req.body?.route_name !== undefined ? cleanString(req.body.route_name, 160) : String(existing.route_name || '');
    const driverName =
      req.body?.driver_name !== undefined ? cleanString(req.body.driver_name, 120) : String(existing.driver_name || '');
    const driverMobile =
      req.body?.driver_mobile !== undefined ? cleanString(req.body.driver_mobile, 25) : String(existing.driver_mobile || '');
    const conductorName =
      req.body?.conductor_name !== undefined
        ? cleanString(req.body.conductor_name, 120)
        : String(existing.conductor_name || '');
    const conductorMobile =
      req.body?.conductor_mobile !== undefined
        ? cleanString(req.body.conductor_mobile, 25)
        : String(existing.conductor_mobile || '');
    const seatingCapacity =
      req.body?.seating_capacity !== undefined
        ? Math.floor(parseNonNegNumber(req.body.seating_capacity, 0))
        : Number(existing.seating_capacity || 0);
    const statusRaw = cleanString(req.body?.status, 30) || String(existing.status || 'Active');
    const notes =
      req.body?.notes !== undefined ? cleanString(req.body.notes, 500) : String(existing.notes || '');

    if (!(ALLOWED_BUS_STATUSES as readonly string[]).includes(statusRaw)) {
      res.status(400).json({ error: 'Invalid bus status selected.' });
      return;
    }

    try {
      db.prepare(
        `UPDATE transport_buses
         SET bus_number = ?, registration_number = ?, bus_name = ?, route_name = ?,
             driver_name = ?, driver_mobile = ?, conductor_name = ?, conductor_mobile = ?,
             seating_capacity = ?, status = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        busNumber,
        registrationNumber,
        busName,
        routeName,
        driverName,
        driverMobile,
        conductorName,
        conductorMobile,
        seatingCapacity,
        statusRaw,
        notes,
        id
      );

      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_TRANSPORT_BUS',
        'transport_buses',
        String(id),
        `Updated bus ${busNumber} (${registrationNumber}) - Status: ${statusRaw}`
      );

      const updated = db.prepare(`SELECT * FROM transport_buses WHERE id = ?`).get(id);
      res.json({ bus: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({
          error: 'Another bus already uses this Bus Number or Vehicle Registration Number.',
        });
        return;
      }
      console.error('Update bus error:', err);
      res.status(500).json({ error: 'Unable to update bus record.' });
    }
  });

  app.delete('/api/transport/buses/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid bus ID.' });
      return;
    }
    const existing = db.prepare(`SELECT bus_number, registration_number FROM transport_buses WHERE id = ?`).get(id) as
      | { bus_number: string; registration_number: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Bus record not found.' });
      return;
    }

    db.prepare(`DELETE FROM transport_buses WHERE id = ?`).run(id);
    bumpDataRevision();
    flushDatabaseToDisk();
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'DELETE_TRANSPORT_BUS',
      'transport_buses',
      String(id),
      `Deleted bus ${existing.bus_number} (${existing.registration_number})`
    );
    res.json({ success: true });
  });

  // ==========================================================================
  // 3. BUS ROUTE MANAGEMENT CRUD (ADMIN ONLY)
  // ==========================================================================
  app.get('/api/transport/routes', requireAuth(['admin']), (_req: AuthedRequest, res: Response) => {
    const rows = db
      .prepare(
        `SELECT r.*,
                COALESCE(b.bus_number, '') AS bus_number,
                COALESCE(b.registration_number, '') AS bus_registration,
                COALESCE(b.bus_name, '') AS bus_name,
                (SELECT COUNT(*) FROM student_transport st JOIN students s ON s.id = st.student_id
                 WHERE st.route_id = r.id AND st.transport_status = 'Using Bus' AND s.status != 'Inactive') AS assigned_students
         FROM transport_routes r
         LEFT JOIN transport_buses b ON b.id = r.bus_id
         ORDER BY r.route_number ASC, r.id ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const routes = rows.map((r) => ({
      ...r,
      stops: parseStopsArray(r.stops_json),
    }));

    res.json({ routes });
  });

  app.post('/api/transport/routes', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const routeNumber = cleanString(req.body?.route_number, 40);
    const routeName = cleanString(req.body?.route_name, 140);
    const startingPoint = cleanString(req.body?.starting_point, 140);
    const destination = cleanString(req.body?.destination, 140) || 'SBR Public School, Shorapur';
    const stops = parseStopsArray(req.body?.stops ?? req.body?.stops_json);
    const distanceKm = parseNonNegNumber(req.body?.distance_km, 0);
    const busId = parseOptionalId(req.body?.bus_id);
    const monthlyFee = parseNonNegNumber(req.body?.monthly_fee, 0);
    const annualFee =
      req.body?.annual_fee !== undefined && req.body?.annual_fee !== ''
        ? parseNonNegNumber(req.body.annual_fee, 0)
        : Math.round(monthlyFee * 10 * 100) / 100;
    const statusRaw = cleanString(req.body?.status, 20) || 'Active';

    if (!routeNumber || !routeName || !startingPoint) {
      res.status(400).json({ error: 'Route Number, Route Name, and Starting Point are required.' });
      return;
    }
    if (!(ALLOWED_ROUTE_STATUSES as readonly string[]).includes(statusRaw)) {
      res.status(400).json({ error: 'Invalid route status selected.' });
      return;
    }
    if (busId) {
      const busExists = db.prepare(`SELECT id FROM transport_buses WHERE id = ?`).get(busId);
      if (!busExists) {
        res.status(400).json({ error: 'Selected bus was not found.' });
        return;
      }
    }

    try {
      const result = db
        .prepare(
          `INSERT INTO transport_routes (
             route_number, route_name, starting_point, destination, stops_json,
             distance_km, bus_id, monthly_fee, annual_fee, status
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          routeNumber,
          routeName,
          startingPoint,
          destination,
          JSON.stringify(stops),
          distanceKm,
          busId,
          monthlyFee,
          annualFee,
          statusRaw
        );

      const newId = Number(result.lastInsertRowid);
      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'CREATE_TRANSPORT_ROUTE',
        'transport_routes',
        String(newId),
        `Added route ${routeNumber} (${routeName})`
      );

      const created = db.prepare(`SELECT * FROM transport_routes WHERE id = ?`).get(newId) as Record<
        string,
        unknown
      >;
      res.status(201).json({ route: { ...created, stops } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'A route with this Route Number already exists.' });
        return;
      }
      console.error('Create route error:', err);
      res.status(500).json({ error: 'Unable to save route record.' });
    }
  });

  app.put('/api/transport/routes/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid route ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM transport_routes WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Route record not found.' });
      return;
    }

    const routeNumber = cleanString(req.body?.route_number, 40) || String(existing.route_number);
    const routeName = cleanString(req.body?.route_name, 140) || String(existing.route_name);
    const startingPoint = cleanString(req.body?.starting_point, 140) || String(existing.starting_point);
    const destination = cleanString(req.body?.destination, 140) || String(existing.destination);
    const stops =
      req.body?.stops !== undefined || req.body?.stops_json !== undefined
        ? parseStopsArray(req.body?.stops ?? req.body?.stops_json)
        : parseStopsArray(existing.stops_json);
    const distanceKm =
      req.body?.distance_km !== undefined
        ? parseNonNegNumber(req.body.distance_km, 0)
        : Number(existing.distance_km || 0);
    const busId =
      req.body?.bus_id !== undefined
        ? parseOptionalId(req.body.bus_id)
        : (existing.bus_id as number | null);
    const monthlyFee =
      req.body?.monthly_fee !== undefined
        ? parseNonNegNumber(req.body.monthly_fee, 0)
        : Number(existing.monthly_fee || 0);
    const annualFee =
      req.body?.annual_fee !== undefined
        ? parseNonNegNumber(req.body.annual_fee, 0)
        : Number(existing.annual_fee || 0);
    const statusRaw = cleanString(req.body?.status, 20) || String(existing.status || 'Active');

    if (!(ALLOWED_ROUTE_STATUSES as readonly string[]).includes(statusRaw)) {
      res.status(400).json({ error: 'Invalid route status selected.' });
      return;
    }
    if (busId) {
      const busExists = db.prepare(`SELECT id FROM transport_buses WHERE id = ?`).get(busId);
      if (!busExists) {
        res.status(400).json({ error: 'Selected bus was not found.' });
        return;
      }
    }

    try {
      db.prepare(
        `UPDATE transport_routes
         SET route_number = ?, route_name = ?, starting_point = ?, destination = ?,
             stops_json = ?, distance_km = ?, bus_id = ?, monthly_fee = ?,
             annual_fee = ?, status = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        routeNumber,
        routeName,
        startingPoint,
        destination,
        JSON.stringify(stops),
        distanceKm,
        busId,
        monthlyFee,
        annualFee,
        statusRaw,
        id
      );

      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_TRANSPORT_ROUTE',
        'transport_routes',
        String(id),
        `Updated route ${routeNumber} (${routeName})`
      );

      const updated = db.prepare(`SELECT * FROM transport_routes WHERE id = ?`).get(id) as Record<
        string,
        unknown
      >;
      res.json({ route: { ...updated, stops } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Another route already uses this Route Number.' });
        return;
      }
      console.error('Update route error:', err);
      res.status(500).json({ error: 'Unable to update route record.' });
    }
  });

  app.delete('/api/transport/routes/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid route ID.' });
      return;
    }
    const existing = db.prepare(`SELECT route_number, route_name FROM transport_routes WHERE id = ?`).get(id) as
      | { route_number: string; route_name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Route record not found.' });
      return;
    }

    db.prepare(`DELETE FROM transport_routes WHERE id = ?`).run(id);
    bumpDataRevision();
    flushDatabaseToDisk();
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'DELETE_TRANSPORT_ROUTE',
      'transport_routes',
      String(id),
      `Deleted route ${existing.route_number} (${existing.route_name})`
    );
    res.json({ success: true });
  });

  // ==========================================================================
  // 4. STUDENT TRANSPORT DETAILS (CONNECTED DIRECTLY TO EXISTING STUDENTS)
  // ==========================================================================
  app.get('/api/transport/students', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const academicYear = cleanString(req.query.academic_year, 20) || '2026-2027';
    const search = cleanString(req.query.search, 100);
    const classId = parseOptionalId(req.query.class_id);
    const busId = parseOptionalId(req.query.bus_id);
    const routeId = parseOptionalId(req.query.route_id);
    const statusFilter = cleanString(req.query.status, 30);

    const conditions: string[] = [`s.status != 'Inactive'`];
    const params: unknown[] = [academicYear, academicYear];

    if (classId) {
      conditions.push(`s.class_id = ?`);
      params.push(classId);
    }
    if (busId) {
      conditions.push(`st.bus_id = ?`);
      params.push(busId);
    }
    if (routeId) {
      conditions.push(`st.route_id = ?`);
      params.push(routeId);
    }
    if (statusFilter === 'Using Bus') {
      conditions.push(`st.transport_status = 'Using Bus'`);
    } else if (statusFilter === 'Not Using Bus') {
      conditions.push(`(st.id IS NULL OR st.transport_status = 'Not Using Bus')`);
    }
    if (search) {
      const q = `%${search.toLowerCase()}%`;
      conditions.push(
        `(LOWER(s.full_name) LIKE ? OR LOWER(COALESCE(NULLIF(s.admission_number, ''), s.student_code)) LIKE ? OR LOWER(s.student_code) LIKE ? OR LOWER(COALESCE(c.name, '')) LIKE ? OR LOWER(COALESCE(b.bus_number, '')) LIKE ? OR LOWER(COALESCE(r.route_number, '')) LIKE ? OR LOWER(COALESCE(r.route_name, '')) LIKE ? OR LOWER(COALESCE(st.boarding_point, '')) LIKE ? OR LOWER(COALESCE(NULLIF(st.parent_name, ''), NULLIF(s.father_name, ''), s.guardian_name, '')) LIKE ? OR LOWER(COALESCE(NULLIF(st.parent_mobile, ''), s.guardian_phone, '')) LIKE ?)`
      );
      params.push(q, q, q, q, q, q, q, q, q, q);
    }

    const rows = db
      .prepare(
        `SELECT
           s.id AS student_id,
           s.student_code,
           COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
           s.full_name AS student_name,
           s.roll_number,
           s.class_id,
           COALESCE(c.name, 'Unassigned') AS class_name,
           COALESCE(c.section, 'A') AS section,
           st.id AS transport_record_id,
           st.bus_id,
           COALESCE(b.bus_number, '') AS bus_number,
           COALESCE(b.bus_name, '') AS bus_name,
           st.route_id,
           COALESCE(r.route_number, '') AS route_number,
           COALESCE(r.route_name, '') AS route_name,
           COALESCE(st.boarding_point, '') AS boarding_point,
           COALESCE(st.distance_km, 0) AS distance_km,
           COALESCE(NULLIF(st.parent_name, ''), NULLIF(s.father_name, ''), s.guardian_name, '') AS parent_name,
           COALESCE(NULLIF(st.parent_mobile, ''), s.guardian_phone, '') AS parent_mobile,
           COALESCE(st.alt_contact_number, '') AS alt_contact_number,
           COALESCE(st.monthly_fee, 0) AS monthly_fee,
           COALESCE(st.annual_fee, 0) AS annual_fee,
           COALESCE(st.transport_status, 'Not Using Bus') AS transport_status,
           COALESCE(st.academic_year, ?) AS academic_year,
           COALESCE(st.remarks, '') AS remarks,
           COALESCE(tfa.total_transport_fee, st.annual_fee, 0) AS total_transport_fee,
           COALESCE((SELECT SUM(amount_paid) FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?), 0) AS total_paid
         FROM students s
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN student_transport st ON st.student_id = s.id
         LEFT JOIN transport_buses b ON b.id = st.bus_id
         LEFT JOIN transport_routes r ON r.id = st.route_id
         LEFT JOIN transport_fee_accounts tfa ON tfa.student_id = s.id AND tfa.academic_year = ?
         WHERE ${conditions.join(' AND ')}
         ORDER BY CASE WHEN st.transport_status = 'Using Bus' THEN 0 ELSE 1 END, c.sort_order ASC, s.full_name ASC`
      )
      .all(academicYear, ...params) as Array<Record<string, unknown>>;

    const students = rows.map((r) => {
      const totalFee = Number(r.total_transport_fee || 0);
      const totalPaid = Math.round(Number(r.total_paid || 0) * 100) / 100;
      const pendingAmount = Math.max(0, Math.round((totalFee - totalPaid) * 100) / 100);
      return {
        ...r,
        total_transport_fee: totalFee,
        total_paid: totalPaid,
        pending_amount: pendingAmount,
        fee_status: computeTransportFeeStatus(totalFee, totalPaid),
      };
    });

    res.json({ students, totalCount: students.length });
  });

  app.put(
    '/api/transport/students/:studentId',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }
      const student = db
        .prepare(`SELECT id, full_name, father_name, guardian_name, guardian_phone FROM students WHERE id = ?`)
        .get(studentId) as
        | {
            id: number;
            full_name: string;
            father_name: string;
            guardian_name: string;
            guardian_phone: string;
          }
        | undefined;
      if (!student) {
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }

      const transportStatus = cleanString(req.body?.transport_status, 30) || 'Using Bus';
      if (!(ALLOWED_STUDENT_TRANSPORT_STATUSES as readonly string[]).includes(transportStatus)) {
        res.status(400).json({ error: 'Invalid transport status.' });
        return;
      }

      let busId = parseOptionalId(req.body?.bus_id);
      const routeId = parseOptionalId(req.body?.route_id);
      const boardingPoint = cleanString(req.body?.boarding_point, 140);
      let distanceKm = parseNonNegNumber(req.body?.distance_km, 0);
      const parentName =
        cleanString(req.body?.parent_name, 140) || student.father_name || student.guardian_name || '';
      const parentMobile = cleanString(req.body?.parent_mobile, 25) || student.guardian_phone || '';
      const altContact = cleanString(req.body?.alt_contact_number, 25);
      let monthlyFee = parseNonNegNumber(req.body?.monthly_fee, 0);
      let annualFee = parseNonNegNumber(req.body?.annual_fee, 0);
      const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
      const remarks = cleanString(req.body?.remarks, 400);

      if (routeId) {
        const route = db
          .prepare(`SELECT id, bus_id, distance_km, monthly_fee, annual_fee FROM transport_routes WHERE id = ?`)
          .get(routeId) as
          | { id: number; bus_id: number | null; distance_km: number; monthly_fee: number; annual_fee: number }
          | undefined;
        if (!route) {
          res.status(400).json({ error: 'Selected route was not found.' });
          return;
        }
        if (!busId && route.bus_id) busId = route.bus_id;
        if (distanceKm === 0 && route.distance_km > 0) distanceKm = route.distance_km;
        if (monthlyFee === 0 && route.monthly_fee > 0) monthlyFee = route.monthly_fee;
        if (annualFee === 0 && route.annual_fee > 0) annualFee = route.annual_fee;
      }
      if (busId) {
        const busExists = db.prepare(`SELECT id FROM transport_buses WHERE id = ?`).get(busId);
        if (!busExists) {
          res.status(400).json({ error: 'Selected bus was not found.' });
          return;
        }
      }

      db.prepare(
        `INSERT INTO student_transport (
           student_id, bus_id, route_id, boarding_point, distance_km,
           parent_name, parent_mobile, alt_contact_number,
           monthly_fee, annual_fee, transport_status, academic_year, remarks, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id) DO UPDATE SET
           bus_id = excluded.bus_id,
           route_id = excluded.route_id,
           boarding_point = excluded.boarding_point,
           distance_km = excluded.distance_km,
           parent_name = excluded.parent_name,
           parent_mobile = excluded.parent_mobile,
           alt_contact_number = excluded.alt_contact_number,
           monthly_fee = excluded.monthly_fee,
           annual_fee = excluded.annual_fee,
           transport_status = excluded.transport_status,
           academic_year = excluded.academic_year,
           remarks = excluded.remarks,
           updated_by = excluded.updated_by,
           updated_at = datetime('now')`
      ).run(
        studentId,
        transportStatus === 'Using Bus' ? busId : null,
        transportStatus === 'Using Bus' ? routeId : null,
        boardingPoint,
        distanceKm,
        parentName,
        parentMobile,
        altContact,
        transportStatus === 'Using Bus' ? monthlyFee : 0,
        transportStatus === 'Using Bus' ? annualFee : 0,
        transportStatus,
        academicYear,
        remarks,
        req.user!.name
      );

      if (transportStatus === 'Using Bus' && annualFee >= 0) {
        recalculateTransportFeeAccount(studentId, academicYear, req.user!.name, annualFee);
      }

      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_STUDENT_TRANSPORT',
        'student_transport',
        String(studentId),
        `Updated transport details for ${student.full_name} (${transportStatus})`
      );

      const saved = db.prepare(`SELECT * FROM student_transport WHERE student_id = ?`).get(studentId);
      res.json({ studentTransport: saved });
    }
  );

  app.post(
    '/api/transport/students/bulk-assign',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const rawIds = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];
      const studentIds = Array.from(
        new Set(
          rawIds
            .map((v: unknown) => Number(v))
            .filter((n: number) => Number.isInteger(n) && n > 0)
        )
      ) as number[];

      if (studentIds.length === 0) {
        res.status(400).json({ error: 'Please select at least one student to assign.' });
        return;
      }

      let busId = parseOptionalId(req.body?.bus_id);
      const routeId = parseOptionalId(req.body?.route_id);
      const boardingPoint = cleanString(req.body?.boarding_point, 140);
      let distanceKm = parseNonNegNumber(req.body?.distance_km, 0);
      let monthlyFee = parseNonNegNumber(req.body?.monthly_fee, 0);
      let annualFee = parseNonNegNumber(req.body?.annual_fee, 0);
      const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';

      if (routeId) {
        const route = db
          .prepare(`SELECT id, bus_id, distance_km, monthly_fee, annual_fee FROM transport_routes WHERE id = ?`)
          .get(routeId) as
          | { id: number; bus_id: number | null; distance_km: number; monthly_fee: number; annual_fee: number }
          | undefined;
        if (!route) {
          res.status(400).json({ error: 'Selected route was not found.' });
          return;
        }
        if (!busId && route.bus_id) busId = route.bus_id;
        if (distanceKm === 0 && route.distance_km > 0) distanceKm = route.distance_km;
        if (monthlyFee === 0 && route.monthly_fee > 0) monthlyFee = route.monthly_fee;
        if (annualFee === 0 && route.annual_fee > 0) annualFee = route.annual_fee;
      }

      if (!busId && !routeId) {
        res.status(400).json({ error: 'Please select a Bus or Route for assignment.' });
        return;
      }
      if (busId) {
        const busExists = db.prepare(`SELECT id FROM transport_buses WHERE id = ?`).get(busId);
        if (!busExists) {
          res.status(400).json({ error: 'Selected bus was not found.' });
          return;
        }
      }

      const upsertStmt = db.prepare(
        `INSERT INTO student_transport (
           student_id, bus_id, route_id, boarding_point, distance_km,
           parent_name, parent_mobile, alt_contact_number,
           monthly_fee, annual_fee, transport_status, academic_year, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'Using Bus', ?, ?)
         ON CONFLICT(student_id) DO UPDATE SET
           bus_id = excluded.bus_id,
           route_id = excluded.route_id,
           boarding_point = CASE WHEN excluded.boarding_point != '' THEN excluded.boarding_point ELSE student_transport.boarding_point END,
           distance_km = CASE WHEN excluded.distance_km > 0 THEN excluded.distance_km ELSE student_transport.distance_km END,
           monthly_fee = CASE WHEN excluded.monthly_fee > 0 THEN excluded.monthly_fee ELSE student_transport.monthly_fee END,
           annual_fee = CASE WHEN excluded.annual_fee > 0 THEN excluded.annual_fee ELSE student_transport.annual_fee END,
           transport_status = 'Using Bus',
           academic_year = excluded.academic_year,
           updated_by = excluded.updated_by,
           updated_at = datetime('now')`
      );

      let assignedCount = 0;
      const tx = db.transaction(() => {
        for (const sid of studentIds) {
          const st = db
            .prepare(`SELECT id, father_name, guardian_name, guardian_phone FROM students WHERE id = ?`)
            .get(sid) as
            | { id: number; father_name: string; guardian_name: string; guardian_phone: string }
            | undefined;
          if (!st) continue;
          upsertStmt.run(
            sid,
            busId,
            routeId,
            boardingPoint,
            distanceKm,
            st.father_name || st.guardian_name || '',
            st.guardian_phone || '',
            monthlyFee,
            annualFee,
            academicYear,
            req.user!.name
          );
          if (annualFee > 0) {
            recalculateTransportFeeAccount(sid, academicYear, req.user!.name, annualFee);
          }
          assignedCount += 1;
        }
      });
      tx();

      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'BULK_ASSIGN_TRANSPORT',
        'student_transport',
        String(assignedCount),
        `Assigned ${assignedCount} student(s) to Bus #${busId || '—'} / Route #${routeId || '—'}`
      );

      res.json({ success: true, assignedCount });
    }
  );

  // ==========================================================================
  // 5. TRANSPORT FEE MANAGEMENT (MULTI-INSTALMENT + AUTO PENDING CALCULATION)
  // ==========================================================================
  app.get('/api/transport/fees/overview', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const academicYear = cleanString(req.query.academic_year, 20) || '2026-2027';
    const classId = parseOptionalId(req.query.class_id);
    const busId = parseOptionalId(req.query.bus_id);
    const routeId = parseOptionalId(req.query.route_id);
    const statusFilter = cleanString(req.query.status, 20);
    const search = cleanString(req.query.search, 100);

    const conditions: string[] = [
      `s.status != 'Inactive'`,
      `(st.transport_status = 'Using Bus' OR tfa.id IS NOT NULL OR EXISTS (SELECT 1 FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?))`,
    ];
    const params: unknown[] = [academicYear, academicYear, academicYear, academicYear];

    if (classId) {
      conditions.push(`s.class_id = ?`);
      params.push(classId);
    }
    if (busId) {
      conditions.push(`st.bus_id = ?`);
      params.push(busId);
    }
    if (routeId) {
      conditions.push(`st.route_id = ?`);
      params.push(routeId);
    }
    if (search) {
      const q = `%${search.toLowerCase()}%`;
      conditions.push(
        `(LOWER(s.full_name) LIKE ? OR LOWER(COALESCE(NULLIF(s.admission_number, ''), s.student_code)) LIKE ? OR LOWER(COALESCE(b.bus_number, '')) LIKE ? OR LOWER(COALESCE(r.route_number, '')) LIKE ? OR LOWER(COALESCE(c.name, '')) LIKE ?)`
      );
      params.push(q, q, q, q, q);
    }

    const raw = db
      .prepare(
        `SELECT
           s.id AS student_id,
           COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
           s.full_name AS student_name,
           s.class_id,
           COALESCE(c.name, 'Unassigned') AS class_name,
           COALESCE(c.section, 'A') AS section,
           st.bus_id,
           COALESCE(b.bus_number, 'Unassigned') AS bus_number,
           st.route_id,
           COALESCE(r.route_number, 'Unassigned') AS route_number,
           COALESCE(r.route_name, '') AS route_name,
           COALESCE(st.boarding_point, '') AS boarding_point,
           COALESCE(NULLIF(st.parent_mobile, ''), s.guardian_phone, '') AS parent_mobile,
           COALESCE(st.monthly_fee, 0) AS monthly_fee,
           COALESCE(tfa.total_transport_fee, st.annual_fee, 0) AS total_transport_fee,
           COALESCE((SELECT SUM(amount_paid) FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?), 0) AS total_paid,
           COALESCE((SELECT COUNT(*) FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?), 0) AS payment_count,
           COALESCE((SELECT MAX(payment_date) FROM transport_fee_payments p WHERE p.student_id = s.id AND p.academic_year = ?), '') AS last_payment_date,
           COALESCE(tfa.notes, '') AS notes
         FROM students s
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN student_transport st ON st.student_id = s.id
         LEFT JOIN transport_buses b ON b.id = st.bus_id
         LEFT JOIN transport_routes r ON r.id = st.route_id
         LEFT JOIN transport_fee_accounts tfa ON tfa.student_id = s.id AND tfa.academic_year = ?
         WHERE ${conditions.join(' AND ')}
         ORDER BY c.sort_order ASC, s.full_name ASC`
      )
      .all(academicYear, ...params) as Array<Record<string, unknown>>;

    const allRecords: Array<
      Record<string, unknown> & {
        class_id: number;
        class_name: string;
        section: string;
        route_id: number | null;
        route_number: string;
        route_name: string;
        academic_year: string;
        total_transport_fee: number;
        total_paid: number;
        pending_amount: number;
        fee_status: 'Paid' | 'Partial' | 'Pending' | 'Unassigned';
      }
    > = raw.map((r) => {
      const totalFee = Math.round(Number(r.total_transport_fee || 0) * 100) / 100;
      const totalPaid = Math.round(Number(r.total_paid || 0) * 100) / 100;
      const pendingAmount = Math.max(0, Math.round((totalFee - totalPaid) * 100) / 100);
      const feeStatus = computeTransportFeeStatus(totalFee, totalPaid);
      return {
        ...r,
        class_id: Number(r.class_id || 0),
        class_name: String(r.class_name || ''),
        section: String(r.section || ''),
        route_id: r.route_id ? Number(r.route_id) : null,
        route_number: String(r.route_number || ''),
        route_name: String(r.route_name || ''),
        academic_year: academicYear,
        total_transport_fee: totalFee,
        total_paid: totalPaid,
        pending_amount: pendingAmount,
        fee_status: feeStatus,
      };
    });

    const filtered = statusFilter
      ? allRecords.filter((r) => r.fee_status === statusFilter)
      : allRecords;

    // Class-wise & Route-wise rollups
    const classMap = new Map<
      string,
      { class_id: number; class_label: string; students: number; total_fee: number; total_paid: number; pending: number }
    >();
    const routeMap = new Map<
      string,
      { route_id: number | null; route_label: string; students: number; total_fee: number; total_paid: number; pending: number }
    >();

    for (const r of allRecords) {
      const clsKey = String(r.class_id || 0);
      const clsEntry = classMap.get(clsKey) || {
        class_id: Number(r.class_id || 0),
        class_label: `${r.class_name} - ${r.section}`,
        students: 0,
        total_fee: 0,
        total_paid: 0,
        pending: 0,
      };
      clsEntry.students += 1;
      clsEntry.total_fee += r.total_transport_fee;
      clsEntry.total_paid += r.total_paid;
      clsEntry.pending += r.pending_amount;
      classMap.set(clsKey, clsEntry);

      const rtKey = String(r.route_id || 0);
      const rtEntry = routeMap.get(rtKey) || {
        route_id: r.route_id ? Number(r.route_id) : null,
        route_label: r.route_id ? `${r.route_number} - ${r.route_name}` : 'Unassigned Route',
        students: 0,
        total_fee: 0,
        total_paid: 0,
        pending: 0,
      };
      rtEntry.students += 1;
      rtEntry.total_fee += r.total_transport_fee;
      rtEntry.total_paid += r.total_paid;
      rtEntry.pending += r.pending_amount;
      routeMap.set(rtKey, rtEntry);
    }

    const summary = {
      studentCount: filtered.length,
      totalTransportFee: Math.round(filtered.reduce((s, r) => s + r.total_transport_fee, 0) * 100) / 100,
      totalPaid: Math.round(filtered.reduce((s, r) => s + r.total_paid, 0) * 100) / 100,
      totalPending: Math.round(filtered.reduce((s, r) => s + r.pending_amount, 0) * 100) / 100,
      paidCount: filtered.filter((r) => r.fee_status === 'Paid').length,
      partialCount: filtered.filter((r) => r.fee_status === 'Partial').length,
      pendingCount: filtered.filter((r) => r.fee_status === 'Pending').length,
    };

    res.json({
      academicYear,
      records: filtered,
      summary,
      classWise: Array.from(classMap.values()),
      routeWise: Array.from(routeMap.values()),
    });
  });

  app.put(
    '/api/transport/fees/account/:studentId',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }
      const student = db.prepare(`SELECT id, full_name FROM students WHERE id = ?`).get(studentId) as
        | { id: number; full_name: string }
        | undefined;
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
      const totalTransportFee = parseNonNegNumber(req.body?.total_transport_fee, -1);
      if (totalTransportFee < 0) {
        res.status(400).json({ error: 'Please enter a valid Total Transport Fee amount.' });
        return;
      }
      const notes = cleanString(req.body?.notes, 400);

      const account = recalculateTransportFeeAccount(
        studentId,
        academicYear,
        req.user!.name,
        totalTransportFee,
        notes
      );

      // Keep student_transport annual_fee aligned if student has a transport record
      db.prepare(
        `UPDATE student_transport SET annual_fee = ?, updated_by = ?, updated_at = datetime('now') WHERE student_id = ?`
      ).run(totalTransportFee, req.user!.name, studentId);

      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'UPDATE_TRANSPORT_FEE_ACCOUNT',
        'transport_fee_accounts',
        String(studentId),
        `Set ${academicYear} transport fee for ${student.full_name} to ${formatInr(totalTransportFee)}`
      );

      res.json({ account });
    }
  );

  app.get('/api/transport/fees/payments', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const academicYear = cleanString(req.query.academic_year, 20) || '2026-2027';
    const studentId = parseOptionalId(req.query.student_id);
    const busId = parseOptionalId(req.query.bus_id);
    const routeId = parseOptionalId(req.query.route_id);
    const classId = parseOptionalId(req.query.class_id);

    const conditions: string[] = [`p.academic_year = ?`];
    const params: unknown[] = [academicYear];

    if (studentId) {
      conditions.push(`p.student_id = ?`);
      params.push(studentId);
    }
    if (busId) {
      conditions.push(`COALESCE(p.bus_id, st.bus_id) = ?`);
      params.push(busId);
    }
    if (routeId) {
      conditions.push(`COALESCE(p.route_id, st.route_id) = ?`);
      params.push(routeId);
    }
    if (classId) {
      conditions.push(`s.class_id = ?`);
      params.push(classId);
    }

    const payments = db
      .prepare(
        `SELECT p.*,
                COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
                s.full_name AS student_name,
                COALESCE(c.name, 'Unassigned') AS class_name,
                COALESCE(c.section, 'A') AS section,
                COALESCE(b.bus_number, '—') AS bus_number,
                COALESCE(r.route_number, '—') AS route_number,
                COALESCE(r.route_name, '') AS route_name,
                COALESCE(tfa.total_transport_fee, st.annual_fee, 0) AS total_transport_fee,
                COALESCE(tfa.total_paid, 0) AS cumulative_paid,
                COALESCE(tfa.pending_amount, 0) AS pending_amount
         FROM transport_fee_payments p
         JOIN students s ON s.id = p.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN student_transport st ON st.student_id = s.id
         LEFT JOIN transport_buses b ON b.id = COALESCE(p.bus_id, st.bus_id)
         LEFT JOIN transport_routes r ON r.id = COALESCE(p.route_id, st.route_id)
         LEFT JOIN transport_fee_accounts tfa ON tfa.student_id = p.student_id AND tfa.academic_year = p.academic_year
         WHERE ${conditions.join(' AND ')}
         ORDER BY p.payment_date DESC, p.id DESC`
      )
      .all(...params);

    res.json({ payments });
  });

  app.post('/api/transport/fees/payments', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const studentId = Number(req.body?.student_id);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: 'Please select a valid student.' });
      return;
    }

    const student = db.prepare(`SELECT id, full_name FROM students WHERE id = ?`).get(studentId) as
      | { id: number; full_name: string }
      | undefined;
    if (!student) {
      res.status(404).json({ error: 'Selected student was not found.' });
      return;
    }

    const amountPaid = parsePositiveNumber(req.body?.amount_paid);
    if (amountPaid === null) {
      res.status(400).json({ error: 'Amount Paid must be greater than zero.' });
      return;
    }

    const academicYear = cleanString(req.body?.academic_year, 20) || '2026-2027';
    const paymentDate = cleanString(req.body?.payment_date, 20) || todayIso();
    if (!isIsoDate(paymentDate)) {
      res.status(400).json({ error: 'Please provide a valid payment date (YYYY-MM-DD).' });
      return;
    }
    const paymentMode = cleanString(req.body?.payment_mode, 30) || 'Cash';
    if (!(ALLOWED_PAYMENT_MODES as readonly string[]).includes(paymentMode)) {
      res.status(400).json({ error: 'Invalid payment mode selected.' });
      return;
    }

    const referenceNo = cleanString(req.body?.reference_no, 100);
    const remarks = cleanString(req.body?.remarks, 400);
    const overrideTotalFee =
      req.body?.total_transport_fee !== undefined && req.body?.total_transport_fee !== ''
        ? parseNonNegNumber(req.body.total_transport_fee, 0)
        : undefined;

    const stTransport = db
      .prepare(`SELECT bus_id, route_id, annual_fee FROM student_transport WHERE student_id = ?`)
      .get(studentId) as { bus_id: number | null; route_id: number | null; annual_fee: number } | undefined;

    const busId = parseOptionalId(req.body?.bus_id) ?? stTransport?.bus_id ?? null;
    const routeId = parseOptionalId(req.body?.route_id) ?? stTransport?.route_id ?? null;
    const receiptNo = generateUniqueTransportReceiptNo();

    const tx = db.transaction(() => {
      const result = db
        .prepare(
          `INSERT INTO transport_fee_payments (
             receipt_no, student_id, bus_id, route_id, academic_year,
             amount_paid, payment_date, payment_mode, reference_no, remarks, collected_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          receiptNo,
          studentId,
          busId,
          routeId,
          academicYear,
          amountPaid,
          paymentDate,
          paymentMode,
          referenceNo,
          remarks,
          req.user!.name
        );

      const account = recalculateTransportFeeAccount(
        studentId,
        academicYear,
        req.user!.name,
        overrideTotalFee
      );
      return { paymentId: Number(result.lastInsertRowid), account };
    });

    const { paymentId, account } = tx();
    bumpDataRevision();
    flushDatabaseToDisk();
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'COLLECT_TRANSPORT_FEE',
      'transport_fee_payments',
      String(paymentId),
      `Collected ${formatInr(amountPaid)} (${paymentMode}) from ${student.full_name} · Receipt ${receiptNo}`
    );

    const payment = db.prepare(`SELECT * FROM transport_fee_payments WHERE id = ?`).get(paymentId);
    res.status(201).json({ payment, account });
  });

  app.delete(
    '/api/transport/fees/payments/:id',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid payment ID.' });
        return;
      }
      const existing = db
        .prepare(`SELECT id, receipt_no, student_id, academic_year, amount_paid FROM transport_fee_payments WHERE id = ?`)
        .get(id) as
        | { id: number; receipt_no: string; student_id: number; academic_year: string; amount_paid: number }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }

      db.prepare(`DELETE FROM transport_fee_payments WHERE id = ?`).run(id);
      const account = recalculateTransportFeeAccount(
        existing.student_id,
        existing.academic_year,
        req.user!.name
      );

      bumpDataRevision();
      flushDatabaseToDisk();
      logAdminAudit(
        req.user!.code,
        req.user!.name,
        'DELETE_TRANSPORT_FEE_PAYMENT',
        'transport_fee_payments',
        String(id),
        `Removed transport payment receipt ${existing.receipt_no} (${formatInr(existing.amount_paid)})`
      );

      res.json({ success: true, account });
    }
  );

  // Official Transport Fee Receipt PDF (Double-line institutional border)
  app.get(
    '/api/reports/pdf/transport/fee-receipt/:paymentId',
    requireAuth(['admin']),
    (req: AuthedRequest, res: Response) => {
      const paymentId = Number(req.params.paymentId);
      if (!Number.isInteger(paymentId) || paymentId <= 0) {
        res.status(400).json({ error: 'Invalid receipt ID.' });
        return;
      }

      const payment = db
        .prepare(
          `SELECT p.*,
                  s.full_name AS student_name,
                  COALESCE(NULLIF(s.admission_number, ''), s.student_code) AS admission_number,
                  COALESCE(NULLIF(st.parent_name, ''), NULLIF(s.father_name, ''), s.guardian_name, '') AS parent_name,
                  COALESCE(NULLIF(st.parent_mobile, ''), s.guardian_phone, '') AS parent_mobile,
                  COALESCE(c.name, 'Unassigned') AS class_name,
                  COALESCE(c.section, 'A') AS section,
                  COALESCE(b.bus_number, '—') AS bus_number,
                  COALESCE(b.registration_number, '') AS registration_number,
                  COALESCE(r.route_number, '—') AS route_number,
                  COALESCE(r.route_name, '') AS route_name,
                  COALESCE(st.boarding_point, '') AS boarding_point
           FROM transport_fee_payments p
           JOIN students s ON s.id = p.student_id
           LEFT JOIN classes c ON c.id = s.class_id
           LEFT JOIN student_transport st ON st.student_id = s.id
           LEFT JOIN transport_buses b ON b.id = COALESCE(p.bus_id, st.bus_id)
           LEFT JOIN transport_routes r ON r.id = COALESCE(p.route_id, st.route_id)
           WHERE p.id = ?`
        )
        .get(paymentId) as Record<string, unknown> | undefined;

      if (!payment) {
        res.status(404).json({ error: 'Transport fee receipt not found.' });
        return;
      }

      const account = db
        .prepare(`SELECT * FROM transport_fee_accounts WHERE student_id = ? AND academic_year = ?`)
        .get(payment.student_id, payment.academic_year) as
        | { total_transport_fee: number; total_paid: number; pending_amount: number; fee_status: string }
        | undefined;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="SBR_Transport_Receipt_${String(payment.receipt_no).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
      );

      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      doc.pipe(res);

      drawInstitutionalPageBorder(doc);
      const pageW = doc.page.width;
      const pageH = doc.page.height;
      const left = 40;
      const contentW = pageW - left * 2;

      let y = 36;
      if (fs.existsSync(OFFICIAL_LOGO_PATH)) {
        try {
          doc.image(OFFICIAL_LOGO_PATH, left + 8, y, { fit: [54, 54] });
        } catch {
          // ignore logo error
        }
      }

      doc
        .fillColor('#1E3A8A')
        .font('Helvetica-Bold')
        .fontSize(15)
        .text('SHARNBASVA RESIDENTIAL PUBLIC SCHOOL', left + 70, y + 4, { width: contentW - 80 });
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(9)
        .text('Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka · School Transport Division', left + 70, y + 23, {
          width: contentW - 80,
        });
      doc
        .fillColor('#1E3A8A')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text('OFFICIAL TRANSPORT FEE RECEIPT', left + 70, y + 39, { width: contentW - 80 });

      y += 66;
      doc.moveTo(left, y).lineTo(pageW - left, y).lineWidth(1).strokeColor('#1E3A8A').stroke();
      y += 14;

      // Receipt metadata box
      doc.roundedRect(left + 6, y, contentW - 12, 54, 5).fill('#EFF6FF').strokeColor('#BFDBFE').stroke();
      doc.fillColor('#1E3A8A').font('Helvetica-Bold').fontSize(9.5);
      doc.text(`Receipt No: ${payment.receipt_no}`, left + 18, y + 10);
      doc.text(`Payment Date: ${payment.payment_date}`, left + 275, y + 10);
      doc.fillColor('#334155').font('Helvetica').fontSize(9);
      doc.text(`Academic Year: ${payment.academic_year}`, left + 18, y + 30);
      doc.text(
        `Payment Mode: ${payment.payment_mode}${payment.reference_no ? ` (Ref: ${payment.reference_no})` : ''}`,
        left + 275,
        y + 30
      );

      y += 70;
      const details: Array<[string, string]> = [
        ['Student Name', String(payment.student_name || '')],
        ['Admission Number', String(payment.admission_number || '')],
        ['Class & Section', `${payment.class_name} – Section ${payment.section}`],
        ['Parent / Guardian', `${payment.parent_name || '—'}${payment.parent_mobile ? ` (${payment.parent_mobile})` : ''}`],
        ['Assigned Bus', `${payment.bus_number}${payment.registration_number ? ` (${payment.registration_number})` : ''}`],
        ['Route & Boarding Stop', `${payment.route_number}${payment.route_name ? ` - ${payment.route_name}` : ''}${payment.boarding_point ? ` · Stop: ${payment.boarding_point}` : ''}`],
        ['Collected By', String(payment.collected_by || 'School Office')],
      ];

      for (const [label, value] of details) {
        doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(9).text(label, left + 12, y, { width: 150 });
        doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5).text(`: ${value}`, left + 162, y, {
          width: contentW - 174,
        });
        y += 20;
      }

      y += 10;
      doc.rect(left + 8, y, contentW - 16, 26).fill('#1E3A8A');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
      doc.text('Particulars', left + 18, y + 8);
      doc.text('Amount', left + contentW - 150, y + 8, { width: 132, align: 'right' });

      y += 26;
      doc.rect(left + 8, y, contentW - 16, 32).fill('#F8FAFC').strokeColor('#CBD5E1').stroke();
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5);
      doc.text(`School Transport Fee Instalment (${payment.academic_year})`, left + 18, y + 10);
      doc
        .fillColor('#047857')
        .text(formatInr(Number(payment.amount_paid || 0)), left + contentW - 150, y + 10, {
          width: 132,
          align: 'right',
        });

      y += 46;
      const totalFee = Number(account?.total_transport_fee ?? 0);
      const totalPaid = Number(account?.total_paid ?? payment.amount_paid);
      const pendingBal = Math.max(0, totalFee - totalPaid);
      const statusLabel = account?.fee_status || computeTransportFeeStatus(totalFee, totalPaid);

      doc.roundedRect(left + 8, y, contentW - 16, 62, 5).fill('#F1F5F9').strokeColor('#CBD5E1').stroke();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9);
      doc.text(`Total Annual Transport Fee: ${formatInr(totalFee)}`, left + 18, y + 12);
      doc.text(`Total Paid (Cumulative): ${formatInr(totalPaid)}`, left + 18, y + 34);
      doc.fillColor(pendingBal > 0 ? '#B45309' : '#047857');
      doc.text(`Pending Transport Fee: ${formatInr(pendingBal)}`, left + 275, y + 12);
      doc.fillColor('#1E3A8A').text(`Fee Status: ${statusLabel}`, left + 275, y + 34);

      if (payment.remarks) {
        y += 74;
        doc.fillColor('#475569').font('Helvetica').fontSize(9);
        doc.text(`Remarks: ${payment.remarks}`, left + 10, y, { width: contentW - 20 });
      }

      const sigY = Math.max(y + 92, pageH - 130);
      const transportAuthSig =
        resolveSignatureBufferForLabel('Coordinator') || resolveSignatureBufferForLabel('Headmaster');
      drawSignatureAboveLine(doc, transportAuthSig, left + contentW - 186, sigY, 170, 30);
      doc.moveTo(left + 16, sigY).lineTo(left + 186, sigY).strokeColor('#94A3B8').lineWidth(0.75).stroke();
      doc.moveTo(left + contentW - 186, sigY).lineTo(left + contentW - 16, sigY).stroke();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(8.5);
      doc.text('Parent / Depositor Signature', left + 16, sigY + 6, { width: 170, align: 'center' });
      doc.text('Coordinator / Headmaster', left + contentW - 186, sigY + 6, {
        width: 170,
        align: 'center',
      });

      const footerY = pageH - 34;
      const prevBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.moveTo(left, footerY - 8).lineTo(pageW - left, footerY - 8).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(8)
        .text(
          'This is a computer-generated official Transport Fee Receipt from Sharnbasva Residential Public School, Shorapur.',
          left,
          footerY,
          { width: contentW, align: 'center', lineBreak: false }
        );
      doc.page.margins.bottom = prevBottom;

      doc.end();
    }
  );

  // ==========================================================================
  // 6. FUEL MANAGEMENT CRUD (ADMIN ONLY)
  // ==========================================================================
  app.get('/api/transport/fuel', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const busId = parseOptionalId(req.query.bus_id);
    const fromDate = cleanString(req.query.from_date, 20);
    const toDate = cleanString(req.query.to_date, 20);
    const fuelType = cleanString(req.query.fuel_type, 20);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (busId) {
      conditions.push(`f.bus_id = ?`);
      params.push(busId);
    }
    if (fromDate && isIsoDate(fromDate)) {
      conditions.push(`f.filling_date >= ?`);
      params.push(fromDate);
    }
    if (toDate && isIsoDate(toDate)) {
      conditions.push(`f.filling_date <= ?`);
      params.push(toDate);
    }
    if (fuelType && (ALLOWED_FUEL_TYPES as readonly string[]).includes(fuelType)) {
      conditions.push(`f.fuel_type = ?`);
      params.push(fuelType);
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const logs = db
      .prepare(
        `SELECT f.*, b.bus_number, b.registration_number, b.bus_name
         FROM transport_fuel_logs f
         JOIN transport_buses b ON b.id = f.bus_id
         ${whereSql}
         ORDER BY f.filling_date DESC, f.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const totalLitres = Math.round(logs.reduce((s, r) => s + Number(r.quantity_litres || 0), 0) * 100) / 100;
    const totalAmount = Math.round(logs.reduce((s, r) => s + Number(r.total_amount || 0), 0) * 100) / 100;

    const busWiseMap = new Map<
      number,
      { bus_id: number; bus_number: string; registration_number: string; entries: number; litres: number; total_amount: number }
    >();
    for (const r of logs) {
      const bid = Number(r.bus_id);
      const entry = busWiseMap.get(bid) || {
        bus_id: bid,
        bus_number: String(r.bus_number || ''),
        registration_number: String(r.registration_number || ''),
        entries: 0,
        litres: 0,
        total_amount: 0,
      };
      entry.entries += 1;
      entry.litres = Math.round((entry.litres + Number(r.quantity_litres || 0)) * 100) / 100;
      entry.total_amount = Math.round((entry.total_amount + Number(r.total_amount || 0)) * 100) / 100;
      busWiseMap.set(bid, entry);
    }

    res.json({
      logs,
      summary: {
        entryCount: logs.length,
        totalLitres,
        totalAmount,
      },
      busWise: Array.from(busWiseMap.values()),
    });
  });

  app.post('/api/transport/fuel', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const busId = parseOptionalId(req.body?.bus_id);
    if (!busId) {
      res.status(400).json({ error: 'Please select a bus.' });
      return;
    }
    const bus = db.prepare(`SELECT id, bus_number FROM transport_buses WHERE id = ?`).get(busId) as
      | { id: number; bus_number: string }
      | undefined;
    if (!bus) {
      res.status(404).json({ error: 'Selected bus was not found.' });
      return;
    }

    const fillingDate = cleanString(req.body?.filling_date, 20) || todayIso();
    if (!isIsoDate(fillingDate)) {
      res.status(400).json({ error: 'Please enter a valid Fuel Filling Date (YYYY-MM-DD).' });
      return;
    }
    const fuelType = cleanString(req.body?.fuel_type, 20) || 'Diesel';
    if (!(ALLOWED_FUEL_TYPES as readonly string[]).includes(fuelType)) {
      res.status(400).json({ error: 'Invalid Fuel Type.' });
      return;
    }
    const quantityLitres = parsePositiveNumber(req.body?.quantity_litres);
    if (quantityLitres === null) {
      res.status(400).json({ error: 'Quantity of Fuel (Litres) must be greater than zero.' });
      return;
    }
    const ratePerLitre = parseNonNegNumber(req.body?.rate_per_litre, 0);
    const totalAmount = Math.round(quantityLitres * ratePerLitre * 100) / 100;
    const odometerKm = parseNonNegNumber(req.body?.odometer_km, 0);
    const fuelStation = cleanString(req.body?.fuel_station, 160);
    const remarks = cleanString(req.body?.remarks, 400);

    const result = db
      .prepare(
        `INSERT INTO transport_fuel_logs (
           bus_id, filling_date, fuel_type, quantity_litres, rate_per_litre,
           total_amount, odometer_km, fuel_station, remarks, recorded_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        busId,
        fillingDate,
        fuelType,
        quantityLitres,
        ratePerLitre,
        totalAmount,
        odometerKm,
        fuelStation,
        remarks,
        req.user!.name
      );

    const newId = Number(result.lastInsertRowid);
    bumpDataRevision();
    flushDatabaseToDisk();
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'ADD_TRANSPORT_FUEL',
      'transport_fuel_logs',
      String(newId),
      `Recorded ${quantityLitres}L ${fuelType} (${formatInr(totalAmount)}) for Bus ${bus.bus_number}`
    );

    const created = db.prepare(`SELECT * FROM transport_fuel_logs WHERE id = ?`).get(newId);
    res.status(201).json({ fuelLog: created });
  });

  app.put('/api/transport/fuel/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid fuel log ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM transport_fuel_logs WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Fuel log not found.' });
      return;
    }

    const busId = parseOptionalId(req.body?.bus_id) ?? Number(existing.bus_id);
    const fillingDate = cleanString(req.body?.filling_date, 20) || String(existing.filling_date);
    if (!isIsoDate(fillingDate)) {
      res.status(400).json({ error: 'Invalid Fuel Filling Date.' });
      return;
    }
    const fuelType = cleanString(req.body?.fuel_type, 20) || String(existing.fuel_type);
    if (!(ALLOWED_FUEL_TYPES as readonly string[]).includes(fuelType)) {
      res.status(400).json({ error: 'Invalid Fuel Type.' });
      return;
    }
    const quantityLitres =
      req.body?.quantity_litres !== undefined
        ? parsePositiveNumber(req.body.quantity_litres)
        : Number(existing.quantity_litres);
    if (quantityLitres === null || quantityLitres <= 0) {
      res.status(400).json({ error: 'Quantity of Fuel (Litres) must be greater than zero.' });
      return;
    }
    const ratePerLitre =
      req.body?.rate_per_litre !== undefined
        ? parseNonNegNumber(req.body.rate_per_litre, 0)
        : Number(existing.rate_per_litre || 0);
    const totalAmount = Math.round(quantityLitres * ratePerLitre * 100) / 100;
    const odometerKm =
      req.body?.odometer_km !== undefined
        ? parseNonNegNumber(req.body.odometer_km, 0)
        : Number(existing.odometer_km || 0);
    const fuelStation =
      req.body?.fuel_station !== undefined
        ? cleanString(req.body.fuel_station, 160)
        : String(existing.fuel_station || '');
    const remarks =
      req.body?.remarks !== undefined ? cleanString(req.body.remarks, 400) : String(existing.remarks || '');

    db.prepare(
      `UPDATE transport_fuel_logs
       SET bus_id = ?, filling_date = ?, fuel_type = ?, quantity_litres = ?,
           rate_per_litre = ?, total_amount = ?, odometer_km = ?, fuel_station = ?,
           remarks = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      busId,
      fillingDate,
      fuelType,
      quantityLitres,
      ratePerLitre,
      totalAmount,
      odometerKm,
      fuelStation,
      remarks,
      id
    );

    bumpDataRevision();
    flushDatabaseToDisk();
    const updated = db.prepare(`SELECT * FROM transport_fuel_logs WHERE id = ?`).get(id);
    res.json({ fuelLog: updated });
  });

  app.delete('/api/transport/fuel/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid fuel log ID.' });
      return;
    }
    const existing = db.prepare(`SELECT id FROM transport_fuel_logs WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({ error: 'Fuel log not found.' });
      return;
    }
    db.prepare(`DELETE FROM transport_fuel_logs WHERE id = ?`).run(id);
    bumpDataRevision();
    flushDatabaseToDisk();
    res.json({ success: true });
  });

  // ==========================================================================
  // 7. BUS MAINTENANCE & SERVICE CRUD + SERVICE REMINDERS / OVERDUE ALERTS
  // ==========================================================================
  app.get('/api/transport/maintenance', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const busId = parseOptionalId(req.query.bus_id);
    const fromDate = cleanString(req.query.from_date, 20);
    const toDate = cleanString(req.query.to_date, 20);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (busId) {
      conditions.push(`m.bus_id = ?`);
      params.push(busId);
    }
    if (fromDate && isIsoDate(fromDate)) {
      conditions.push(`m.service_date >= ?`);
      params.push(fromDate);
    }
    if (toDate && isIsoDate(toDate)) {
      conditions.push(`m.service_date <= ?`);
      params.push(toDate);
    }

    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const records = db
      .prepare(
        `SELECT m.*, b.bus_number, b.registration_number, b.bus_name
         FROM transport_maintenance m
         JOIN transport_buses b ON b.id = m.bus_id
         ${whereSql}
         ORDER BY m.service_date DESC, m.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const totalCost = Math.round(records.reduce((s, r) => s + Number(r.service_cost || 0), 0) * 100) / 100;
    const alerts = computeMaintenanceAlerts();

    const busWiseMap = new Map<
      number,
      { bus_id: number; bus_number: string; registration_number: string; service_count: number; total_cost: number; last_service_date: string }
    >();
    for (const r of records) {
      const bid = Number(r.bus_id);
      const entry = busWiseMap.get(bid) || {
        bus_id: bid,
        bus_number: String(r.bus_number || ''),
        registration_number: String(r.registration_number || ''),
        service_count: 0,
        total_cost: 0,
        last_service_date: String(r.service_date || ''),
      };
      entry.service_count += 1;
      entry.total_cost = Math.round((entry.total_cost + Number(r.service_cost || 0)) * 100) / 100;
      if (String(r.service_date || '') > entry.last_service_date) {
        entry.last_service_date = String(r.service_date || '');
      }
      busWiseMap.set(bid, entry);
    }

    res.json({
      records,
      alerts,
      summary: {
        recordCount: records.length,
        totalCost,
        overdueCount: alerts.filter((a) => a.severity === 'overdue').length,
        upcomingCount: alerts.filter((a) => a.severity === 'upcoming').length,
      },
      busWise: Array.from(busWiseMap.values()),
    });
  });

  app.post('/api/transport/maintenance', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const busId = parseOptionalId(req.body?.bus_id);
    if (!busId) {
      res.status(400).json({ error: 'Please select a bus.' });
      return;
    }
    const bus = db
      .prepare(`SELECT id, bus_number, registration_number FROM transport_buses WHERE id = ?`)
      .get(busId) as { id: number; bus_number: string; registration_number: string } | undefined;
    if (!bus) {
      res.status(404).json({ error: 'Selected bus was not found.' });
      return;
    }

    const serviceDate = cleanString(req.body?.service_date, 20) || todayIso();
    if (!isIsoDate(serviceDate)) {
      res.status(400).json({ error: 'Please provide a valid Service Date (YYYY-MM-DD).' });
      return;
    }
    const odometerKm = parseNonNegNumber(req.body?.odometer_km, 0);
    const serviceType = cleanString(req.body?.service_type, 100) || 'Regular Service';
    const description = cleanString(req.body?.description, 600);
    const spareParts = cleanString(req.body?.spare_parts, 400);
    const serviceCentre = cleanString(req.body?.service_centre, 160);
    const serviceCost = parseNonNegNumber(req.body?.service_cost, 0);
    const nextServiceDueDate = cleanString(req.body?.next_service_due_date, 20);
    if (nextServiceDueDate && !isIsoDate(nextServiceDueDate)) {
      res.status(400).json({ error: 'Next Service Due Date must be in YYYY-MM-DD format.' });
      return;
    }
    const nextServiceDueKm = parseNonNegNumber(req.body?.next_service_due_km, 0);
    const remarks = cleanString(req.body?.remarks, 400);

    const result = db
      .prepare(
        `INSERT INTO transport_maintenance (
           bus_id, service_date, odometer_km, service_type, description,
           spare_parts, service_centre, service_cost, next_service_due_date,
           next_service_due_km, remarks, recorded_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        busId,
        serviceDate,
        odometerKm,
        serviceType,
        description,
        spareParts,
        serviceCentre,
        serviceCost,
        nextServiceDueDate,
        nextServiceDueKm,
        remarks,
        req.user!.name
      );

    const newId = Number(result.lastInsertRowid);
    bumpDataRevision();
    flushDatabaseToDisk();
    logAdminAudit(
      req.user!.code,
      req.user!.name,
      'ADD_TRANSPORT_MAINTENANCE',
      'transport_maintenance',
      String(newId),
      `Added ${serviceType} (${formatInr(serviceCost)}) for Bus ${bus.bus_number}`
    );

    const created = db.prepare(`SELECT * FROM transport_maintenance WHERE id = ?`).get(newId);
    res.status(201).json({ record: created });
  });

  app.put('/api/transport/maintenance/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid maintenance record ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM transport_maintenance WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Maintenance record not found.' });
      return;
    }

    const busId = parseOptionalId(req.body?.bus_id) ?? Number(existing.bus_id);
    const serviceDate = cleanString(req.body?.service_date, 20) || String(existing.service_date);
    if (!isIsoDate(serviceDate)) {
      res.status(400).json({ error: 'Invalid Service Date.' });
      return;
    }
    const odometerKm =
      req.body?.odometer_km !== undefined
        ? parseNonNegNumber(req.body.odometer_km, 0)
        : Number(existing.odometer_km || 0);
    const serviceType = cleanString(req.body?.service_type, 100) || String(existing.service_type);
    const description =
      req.body?.description !== undefined
        ? cleanString(req.body.description, 600)
        : String(existing.description || '');
    const spareParts =
      req.body?.spare_parts !== undefined
        ? cleanString(req.body.spare_parts, 400)
        : String(existing.spare_parts || '');
    const serviceCentre =
      req.body?.service_centre !== undefined
        ? cleanString(req.body.service_centre, 160)
        : String(existing.service_centre || '');
    const serviceCost =
      req.body?.service_cost !== undefined
        ? parseNonNegNumber(req.body.service_cost, 0)
        : Number(existing.service_cost || 0);
    const nextServiceDueDate =
      req.body?.next_service_due_date !== undefined
        ? cleanString(req.body.next_service_due_date, 20)
        : String(existing.next_service_due_date || '');
    if (nextServiceDueDate && !isIsoDate(nextServiceDueDate)) {
      res.status(400).json({ error: 'Next Service Due Date must be in YYYY-MM-DD format.' });
      return;
    }
    const nextServiceDueKm =
      req.body?.next_service_due_km !== undefined
        ? parseNonNegNumber(req.body.next_service_due_km, 0)
        : Number(existing.next_service_due_km || 0);
    const remarks =
      req.body?.remarks !== undefined ? cleanString(req.body.remarks, 400) : String(existing.remarks || '');

    db.prepare(
      `UPDATE transport_maintenance
       SET bus_id = ?, service_date = ?, odometer_km = ?, service_type = ?, description = ?,
           spare_parts = ?, service_centre = ?, service_cost = ?, next_service_due_date = ?,
           next_service_due_km = ?, remarks = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      busId,
      serviceDate,
      odometerKm,
      serviceType,
      description,
      spareParts,
      serviceCentre,
      serviceCost,
      nextServiceDueDate,
      nextServiceDueKm,
      remarks,
      id
    );

    bumpDataRevision();
    flushDatabaseToDisk();
    const updated = db.prepare(`SELECT * FROM transport_maintenance WHERE id = ?`).get(id);
    res.json({ record: updated });
  });

  app.delete('/api/transport/maintenance/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid maintenance record ID.' });
      return;
    }
    const existing = db.prepare(`SELECT id FROM transport_maintenance WHERE id = ?`).get(id);
    if (!existing) {
      res.status(404).json({ error: 'Maintenance record not found.' });
      return;
    }
    db.prepare(`DELETE FROM transport_maintenance WHERE id = ?`).run(id);
    bumpDataRevision();
    flushDatabaseToDisk();
    res.json({ success: true });
  });

  // ==========================================================================
  // 8. ALL 10 TRANSPORT REPORTS (JSON PREVIEW + BORDERED PDF + EXCEL .XLSX)
  // ==========================================================================
  app.get('/api/transport/reports/data', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const rawType = cleanString(req.query.type, 40) as TransportReportType;
    if (!(VALID_REPORT_TYPES as readonly string[]).includes(rawType)) {
      res.status(400).json({ error: 'Invalid transport report type.' });
      return;
    }
    const report = buildTransportReportData(rawType, req.query as Record<string, unknown>);
    res.json({ report });
  });

  app.get(
    '/api/reports/pdf/transport/report',
    requireAuth(['admin']),
    async (req: AuthedRequest, res: Response) => {
      const rawType = cleanString(req.query.type, 40) as TransportReportType;
      if (!(VALID_REPORT_TYPES as readonly string[]).includes(rawType)) {
        res.status(400).json({ error: 'Invalid transport report type.' });
        return;
      }
      try {
        const spec = buildTransportReportData(rawType, req.query as Record<string, unknown>);
        const pdfBuffer = await generateTablePdf({
          title: spec.title,
          subtitle: spec.subtitle,
          summaryLine: spec.summaryLine,
          landscape: spec.landscape,
          generatedBy: req.user!.name,
          columns: spec.columns,
          rows: spec.rows,
          emptyMessage: 'No transport records match the selected filters.',
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="SBR_${spec.filenameSlug}.pdf"`
        );
        res.send(pdfBuffer);
      } catch (err) {
        console.error('Transport PDF report error:', err);
        res.status(500).json({ error: 'Unable to generate transport PDF report.' });
      }
    }
  );

  app.get(
    '/api/reports/excel/transport/report',
    requireAuth(['admin']),
    async (req: AuthedRequest, res: Response) => {
      const rawType = cleanString(req.query.type, 40) as TransportReportType;
      if (!(VALID_REPORT_TYPES as readonly string[]).includes(rawType)) {
        res.status(400).json({ error: 'Invalid transport report type.' });
        return;
      }
      try {
        const spec = buildTransportReportData(rawType, req.query as Record<string, unknown>);
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'SBR Public School, Shorapur';
        workbook.created = new Date();

        const sheet = workbook.addWorksheet(spec.title.slice(0, 31));
        const colCount = Math.max(1, spec.columns.length);

        // Institutional Title Banner
        sheet.mergeCells(1, 1, 1, colCount);
        const titleCell = sheet.getCell(1, 1);
        titleCell.value = 'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR';
        titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
        titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        sheet.getRow(1).height = 24;

        sheet.mergeCells(2, 1, 2, colCount);
        const subCell = sheet.getCell(2, 1);
        subCell.value = `${spec.title} — ${spec.subtitle}`;
        subCell.font = { bold: true, size: 10.5, color: { argb: 'FF1E3A8A' } };
        subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
        subCell.alignment = { horizontal: 'center', vertical: 'middle' };
        sheet.getRow(2).height = 20;

        sheet.mergeCells(3, 1, 3, colCount);
        const sumCell = sheet.getCell(3, 1);
        sumCell.value = spec.summaryLine;
        sumCell.font = { italic: true, size: 9.5, color: { argb: 'FF334155' } };
        sumCell.alignment = { horizontal: 'center', vertical: 'middle' };
        sheet.getRow(3).height = 18;

        // Column headers on row 5
        const headerRow = sheet.getRow(5);
        spec.columns.forEach((col, idx) => {
          const cell = headerRow.getCell(idx + 1);
          cell.value = col.header;
          cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
          cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          };
          sheet.getColumn(idx + 1).width = Math.max(12, Math.min(34, Math.round(col.width * 1.45)));
        });
        headerRow.height = 22;

        // Data rows
        spec.rows.forEach((r, rowIndex) => {
          const excelRow = sheet.getRow(6 + rowIndex);
          spec.columns.forEach((col, colIndex) => {
            const cell = excelRow.getCell(colIndex + 1);
            const val = r[col.key];
            cell.value = val !== undefined && val !== null ? val : '';
            cell.alignment = { horizontal: col.align || 'left', vertical: 'middle', wrapText: true };
            if (rowIndex % 2 === 1) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
            }
            cell.border = {
              top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            };
          });
        });

        const arrayBuf = await workbook.xlsx.writeBuffer();
        const xlsxBuffer = Buffer.from(arrayBuf);

        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="SBR_${spec.filenameSlug}.xlsx"`
        );
        res.send(xlsxBuffer);
      } catch (err) {
        console.error('Transport Excel report error:', err);
        res.status(500).json({ error: 'Unable to generate transport Excel report.' });
      }
    }
  );
}
