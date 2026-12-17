import fs from 'fs';
import { db, UPLOAD_SIGNATURES_DIR } from './database.ts';
import { detectImageMime, resolveConfinedPath } from './security.ts';
import type { DigitalSignatureRecord, DigitalSignatureSlot } from '../src/types/school.ts';

export const MAX_SIGNATURE_BYTES = 512 * 1024; // 512 KB

export function parsePngDataUrl(dataUrl: string): Buffer | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = trimmed.match(/^data:image\/png;base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) return null;
  try {
    const buf = Buffer.from(match[1], 'base64');
    if (buf.length < 32 || buf.length > MAX_SIGNATURE_BYTES) return null;
    const detected = detectImageMime(buf);
    if (!detected || detected.mime !== 'image/png') return null;
    return buf;
  } catch {
    return null;
  }
}

export function resolveSignaturePngBuffer(
  record: Pick<DigitalSignatureRecord, 'file_url' | 'signature_data_url'> | null | undefined
): Buffer | null {
  if (!record) return null;

  if (record.file_url && record.file_url.startsWith('/api/files/signatures/')) {
    const filename = record.file_url.replace('/api/files/signatures/', '');
    const targetPath = resolveConfinedPath(UPLOAD_SIGNATURES_DIR, filename);
    if (targetPath && fs.existsSync(targetPath)) {
      try {
        const buf = fs.readFileSync(targetPath);
        const detected = detectImageMime(buf);
        if (detected && detected.mime === 'image/png' && buf.length <= MAX_SIGNATURE_BYTES) {
          return buf;
        }
      } catch {
        // fall through to durable DB data URL
      }
    }
  }

  if (record.signature_data_url) {
    return parsePngDataUrl(record.signature_data_url);
  }

  return null;
}

export function findClassTeacherId(classId?: number | null): number | null {
  if (!classId || !Number.isInteger(classId) || classId <= 0) return null;

  const cls = db
    .prepare(`SELECT class_teacher_id FROM classes WHERE id = ?`)
    .get(classId) as { class_teacher_id: number | null } | undefined;

  if (cls?.class_teacher_id) {
    return cls.class_teacher_id;
  }

  // Fallback: look for an active teacher assigned to this class who has saved a signature
  const teachers = db
    .prepare(
      `SELECT t.id, t.assigned_class_ids
       FROM teachers t
       INNER JOIN digital_signatures ds
         ON ds.owner_role = 'teacher' AND ds.owner_id = t.id AND ds.signature_slot = 'teacher'
       WHERE t.status = 'Active'
       ORDER BY t.id ASC`
    )
    .all() as Array<{ id: number; assigned_class_ids: string }>;

  for (const t of teachers) {
    try {
      const assigned = JSON.parse(t.assigned_class_ids || '[]');
      if (Array.isArray(assigned) && assigned.map(Number).includes(classId)) {
        return t.id;
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return null;
}

export function getSignatureRecordForSlot(
  slot: DigitalSignatureSlot,
  options?: { teacherId?: number | null; classId?: number | null }
): DigitalSignatureRecord | null {
  try {
    if (slot === 'teacher') {
      const resolvedTeacherId =
        options?.teacherId && Number.isInteger(options.teacherId) && options.teacherId > 0
          ? options.teacherId
          : findClassTeacherId(options?.classId);

      if (!resolvedTeacherId) return null;

      const row = db
        .prepare(
          `SELECT * FROM digital_signatures
           WHERE owner_role = 'teacher' AND owner_id = ? AND signature_slot = 'teacher'
           ORDER BY updated_at DESC, id DESC LIMIT 1`
        )
        .get(resolvedTeacherId) as DigitalSignatureRecord | undefined;
      return row || null;
    }

    if (slot === 'coordinator') {
      const row = db
        .prepare(
          `SELECT * FROM digital_signatures
           WHERE signature_slot = 'coordinator'
           ORDER BY updated_at DESC, id DESC LIMIT 1`
        )
        .get() as DigitalSignatureRecord | undefined;
      if (row) return row;

      // Secondary fallback: a teacher whose designation explicitly includes Coordinator
      const coordinatorTeacher = db
        .prepare(
          `SELECT ds.*
           FROM digital_signatures ds
           JOIN teachers t ON ds.owner_role = 'teacher' AND ds.owner_id = t.id
           WHERE LOWER(t.designation) LIKE '%coordinator%'
           ORDER BY ds.updated_at DESC, ds.id DESC LIMIT 1`
        )
        .get() as DigitalSignatureRecord | undefined;
      return coordinatorTeacher || null;
    }

    if (slot === 'headmaster') {
      const row = db
        .prepare(
          `SELECT * FROM digital_signatures
           WHERE signature_slot = 'headmaster'
           ORDER BY updated_at DESC, id DESC LIMIT 1`
        )
        .get() as DigitalSignatureRecord | undefined;
      if (row) return row;

      // Secondary fallback: a teacher whose designation explicitly includes Headmaster or Principal
      const headmasterTeacher = db
        .prepare(
          `SELECT ds.*
           FROM digital_signatures ds
           JOIN teachers t ON ds.owner_role = 'teacher' AND ds.owner_id = t.id
           WHERE LOWER(t.designation) LIKE '%headmaster%' OR LOWER(t.designation) LIKE '%principal%'
           ORDER BY ds.updated_at DESC, ds.id DESC LIMIT 1`
        )
        .get() as DigitalSignatureRecord | undefined;
      return headmasterTeacher || null;
    }

    return null;
  } catch (err) {
    console.error('getSignatureRecordForSlot warning:', err);
    return null;
  }
}

export function resolveSignatureBufferBySlot(
  slot: DigitalSignatureSlot,
  options?: { teacherId?: number | null; classId?: number | null }
): Buffer | null {
  const rec = getSignatureRecordForSlot(slot, options);
  return resolveSignaturePngBuffer(rec);
}

export interface PdfSignatureContext {
  classId?: number | null;
  teacherId?: number | null;
  applicantTeacherId?: number | null;
}

export function resolveSignatureBufferForLabel(
  label: string,
  context?: PdfSignatureContext
): Buffer | null {
  const normalized = (label || '').trim().toLowerCase();
  if (!normalized) return null;

  // Strictly forbid Administrator signatures everywhere, and never place digital signatures
  // on student, parent, guardian, or depositor lines.
  if (
    normalized.includes('administrator') ||
    normalized.includes('student') ||
    normalized.includes('parent') ||
    normalized.includes('guardian') ||
    normalized.includes('depositor')
  ) {
    return null;
  }

  if (normalized.includes('applicant') || normalized.includes('staff signature')) {
    if (context?.applicantTeacherId) {
      return resolveSignatureBufferBySlot('teacher', { teacherId: context.applicantTeacherId });
    }
    return null;
  }

  if (normalized.includes('class teacher') || normalized.includes('teacher')) {
    return resolveSignatureBufferBySlot('teacher', {
      teacherId: context?.teacherId,
      classId: context?.classId,
    });
  }

  if (normalized.includes('coordinator')) {
    return resolveSignatureBufferBySlot('coordinator');
  }

  if (normalized.includes('headmaster') || normalized.includes('principal')) {
    return resolveSignatureBufferBySlot('headmaster');
  }

  return null;
}

/**
 * Draws a transparent PNG digital signature cleanly centered above a signature line,
 * strictly confined within [x + 4, x + slotWidth - 4] and [lineY - maxHeight - 2, lineY - 2]
 * so it NEVER overlaps page borders, school logos, photos, or text.
 */
export function drawSignatureAboveLine(
  doc: PDFKit.PDFDocument,
  pngBuf: Buffer | null,
  x: number,
  lineY: number,
  slotWidth: number,
  maxHeight = 28
): void {
  if (!pngBuf) return;
  const usableWidth = Math.max(40, Math.min(slotWidth - 8, 130));
  const drawX = x + (slotWidth - usableWidth) / 2;
  const drawY = lineY - maxHeight - 2;

  try {
    doc.save();
    doc.image(pngBuf, drawX, drawY, {
      fit: [usableWidth, maxHeight],
      align: 'center',
      valign: 'bottom',
    });
    doc.restore();
  } catch (err) {
    console.error('drawSignatureAboveLine warning:', err);
    try {
      doc.restore();
    } catch {
      // ignore
    }
  }
}
