import crypto from 'crypto';
import fs from 'fs';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  bumpDataRevision,
  db,
  logAdminAudit,
  UPLOAD_SIGNATURES_DIR,
} from './database.ts';
import { cleanString, resolveConfinedPath } from './security.ts';
import {
  getSignatureRecordForSlot,
  parsePngDataUrl,
  resolveSignaturePngBuffer,
} from './signatureHelpers.ts';
import type {
  AuthUser,
  DigitalSignatureRecord,
  DigitalSignatureSlot,
  UserRole,
} from '../src/types/school.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
}

type RequireAuthMiddleware = (
  allowedRoles?: UserRole[]
) => (req: AuthedRequest, res: Response, next: NextFunction) => void;

function isValidFirebaseStorageUrl(url: string): boolean {
  if (!url) return true;
  if (url.length > 800) return false;
  return (
    url.startsWith('https://firebasestorage.googleapis.com/') ||
    url.startsWith('https://storage.googleapis.com/')
  );
}

function isValidFirebaseStoragePath(storagePath: string): boolean {
  if (!storagePath) return true;
  if (storagePath.length > 240 || storagePath.includes('..') || storagePath.includes('\\')) {
    return false;
  }
  return /^[a-zA-Z0-9/_\-.]+$/.test(storagePath);
}

export function registerSignatureRoutes(
  app: Express,
  requireAuth: RequireAuthMiddleware
): void {
  // 1. Get the signed-in authorized user's own saved digital signature(s)
  app.get(
    '/api/signatures/me',
    requireAuth(['teacher', 'admin']),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const rows = db
        .prepare(
          `SELECT * FROM digital_signatures
           WHERE owner_role = ? AND owner_id = ?
             AND signature_slot IN ('teacher', 'coordinator', 'headmaster')
           ORDER BY CASE signature_slot
             WHEN 'headmaster' THEN 1
             WHEN 'coordinator' THEN 2
             ELSE 3
           END, updated_at DESC`
        )
        .all(user.role, user.id) as DigitalSignatureRecord[];

      res.json({ signatures: rows });
    }
  );

  // 2. Get official signature previews for documents/posters (Class Teacher, Coordinator, Headmaster ONLY)
  app.get(
    '/api/signatures/directory',
    requireAuth(['teacher', 'admin']),
    (req: AuthedRequest, res: Response) => {
      const classIdRaw = Number(req.query.class_id);
      const teacherIdRaw = Number(req.query.teacher_id);
      const classId = Number.isInteger(classIdRaw) && classIdRaw > 0 ? classIdRaw : null;
      const teacherId = Number.isInteger(teacherIdRaw) && teacherIdRaw > 0 ? teacherIdRaw : null;

      const classTeacher = getSignatureRecordForSlot('teacher', { teacherId, classId });
      const coordinator = getSignatureRecordForSlot('coordinator');
      const headmaster = getSignatureRecordForSlot('headmaster');

      const mapPublic = (rec: DigitalSignatureRecord | null) =>
        rec
          ? {
              id: rec.id,
              signature_slot: rec.signature_slot,
              owner_name: rec.owner_name,
              designation: rec.designation,
              file_url: rec.file_url,
              firebase_storage_url: rec.firebase_storage_url,
              signature_data_url: rec.signature_data_url,
              updated_at: rec.updated_at,
            }
          : null;

      res.json({
        classTeacher: mapPublic(classTeacher),
        coordinator: mapPublic(coordinator),
        headmaster: mapPublic(headmaster),
      });
    }
  );

  // 3. Save or update digital signature (Transparent PNG validated on server)
  // Strictly limited to: Class Teacher ('teacher'), Coordinator ('coordinator'), and Headmaster ('headmaster').
  app.post(
    '/api/signatures',
    requireAuth(['teacher', 'admin']),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const requestedSlotRaw = cleanString(req.body?.signature_slot, 30).toLowerCase();
      const signatureDataUrl =
        typeof req.body?.signature_data_url === 'string' ? req.body.signature_data_url.trim() : '';
      const firebaseStorageUrl = cleanString(req.body?.firebase_storage_url, 800);
      const firebaseStoragePath = cleanString(req.body?.firebase_storage_path, 240);
      const customDesignation = cleanString(req.body?.designation, 120);

      if (requestedSlotRaw === 'administrator') {
        res.status(403).json({
          error:
            'Administrator digital signatures are not permitted. Only Class Teacher, Coordinator, and Headmaster signatures are supported.',
        });
        return;
      }

      let slot: DigitalSignatureSlot;
      if (user.role === 'teacher') {
        const desig = (user.designation || '').toLowerCase();
        const isHeadmasterTeacher = desig.includes('headmaster') || desig.includes('principal');
        const isCoordinatorTeacher = desig.includes('coordinator');

        if (!requestedSlotRaw || requestedSlotRaw === 'teacher') {
          slot = 'teacher';
        } else if (requestedSlotRaw === 'headmaster' && isHeadmasterTeacher) {
          slot = 'headmaster';
        } else if (requestedSlotRaw === 'coordinator' && isCoordinatorTeacher) {
          slot = 'coordinator';
        } else {
          res.status(403).json({
            error:
              'You are only authorized to save signatures matching your assigned school role.',
          });
          return;
        }
      } else {
        // School Office (Admin login) can manage ONLY Coordinator and Headmaster signatures (NEVER Administrator)
        if (requestedSlotRaw !== 'coordinator' && requestedSlotRaw !== 'headmaster') {
          res.status(400).json({
            error: 'Please choose either Coordinator or Headmaster signature slot.',
          });
          return;
        }
        slot = requestedSlotRaw;
      }

      const pngBuf = parsePngDataUrl(signatureDataUrl);
      if (!pngBuf) {
        res.status(400).json({
          error:
            'Please draw a valid signature. Only transparent PNG signatures up to 512 KB are accepted.',
        });
        return;
      }

      if (!isValidFirebaseStorageUrl(firebaseStorageUrl)) {
        res.status(400).json({ error: 'Invalid Firebase Storage URL.' });
        return;
      }
      if (!isValidFirebaseStoragePath(firebaseStoragePath)) {
        res.status(400).json({ error: 'Invalid Firebase Storage path.' });
        return;
      }

      const existing = db
        .prepare(
          `SELECT id, file_url FROM digital_signatures
           WHERE owner_role = ? AND owner_id = ? AND signature_slot = ?`
        )
        .get(user.role, user.id, slot) as { id: number; file_url: string } | undefined;

      const filename = `sig_${user.role}_${user.id}_${slot}_${crypto.randomBytes(6).toString('hex')}.png`;
      const targetPath = resolveConfinedPath(UPLOAD_SIGNATURES_DIR, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid signature file path.' });
        return;
      }

      fs.writeFileSync(targetPath, pngBuf);
      const fileUrl = `/api/files/signatures/${filename}`;
      const normalizedDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
      const designation =
        customDesignation ||
        (slot === 'headmaster'
          ? 'Headmaster'
          : slot === 'coordinator'
          ? 'Coordinator'
          : user.designation || 'Class Teacher');

      if (existing) {
        db.prepare(
          `UPDATE digital_signatures
           SET owner_code = ?,
               owner_name = ?,
               designation = ?,
               file_url = ?,
               firebase_storage_url = ?,
               firebase_storage_path = ?,
               signature_data_url = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          user.code,
          user.name,
          designation,
          fileUrl,
          firebaseStorageUrl,
          firebaseStoragePath,
          normalizedDataUrl,
          existing.id
        );

        // Remove superseded local file safely
        if (existing.file_url && existing.file_url.startsWith('/api/files/signatures/')) {
          const oldFilename = existing.file_url.replace('/api/files/signatures/', '');
          if (oldFilename !== filename) {
            const oldPath = resolveConfinedPath(UPLOAD_SIGNATURES_DIR, oldFilename);
            if (oldPath && fs.existsSync(oldPath)) {
              try {
                fs.unlinkSync(oldPath);
              } catch {
                // non-fatal
              }
            }
          }
        }
      } else {
        db.prepare(
          `INSERT INTO digital_signatures (
             owner_role, owner_id, owner_code, owner_name, signature_slot,
             designation, file_url, firebase_storage_url, firebase_storage_path,
             signature_data_url
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          user.role,
          user.id,
          user.code,
          user.name,
          slot,
          designation,
          fileUrl,
          firebaseStorageUrl,
          firebaseStoragePath,
          normalizedDataUrl
        );
      }

      if (user.role === 'admin') {
        logAdminAudit(
          user.code,
          user.name,
          'SAVE_DIGITAL_SIGNATURE',
          'digital_signature',
          slot,
          `Saved ${designation} digital signature`
        );
      }

      bumpDataRevision();

      const saved = db
        .prepare(
          `SELECT * FROM digital_signatures
           WHERE owner_role = ? AND owner_id = ? AND signature_slot = ?`
        )
        .get(user.role, user.id, slot) as DigitalSignatureRecord;

      res.status(existing ? 200 : 201).json({
        signature: saved,
        message: 'Digital signature saved permanently.',
      });
    }
  );

  // 4. Delete a saved digital signature (Owner or Admin only)
  app.delete(
    '/api/signatures/:id',
    requireAuth(['teacher', 'admin']),
    (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid signature ID.' });
        return;
      }

      const existing = db
        .prepare(`SELECT * FROM digital_signatures WHERE id = ?`)
        .get(id) as DigitalSignatureRecord | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Digital signature not found.' });
        return;
      }

      if (user.role === 'teacher' && (existing.owner_role !== 'teacher' || existing.owner_id !== user.id)) {
        res.status(403).json({ error: 'You are only allowed to delete your own digital signature.' });
        return;
      }

      db.prepare(`DELETE FROM digital_signatures WHERE id = ?`).run(id);
      if (existing.file_url && existing.file_url.startsWith('/api/files/signatures/')) {
        const filename = existing.file_url.replace('/api/files/signatures/', '');
        const targetPath = resolveConfinedPath(UPLOAD_SIGNATURES_DIR, filename);
        if (targetPath && fs.existsSync(targetPath)) {
          try {
            fs.unlinkSync(targetPath);
          } catch {
            // non-fatal
          }
        }
      }

      if (user.role === 'admin') {
        logAdminAudit(
          user.code,
          user.name,
          'DELETE_DIGITAL_SIGNATURE',
          'digital_signature',
          String(id),
          `Deleted ${existing.signature_slot} signature (${existing.owner_name})`
        );
      }

      bumpDataRevision();
      res.json({ success: true });
    }
  );

  // 5. Securely serve signature PNG image (authorized teachers & admins only, with DB fallback)
  app.get(
    '/api/files/signatures/:filename',
    requireAuth(['teacher', 'admin']),
    (req: AuthedRequest, res: Response) => {
      const filename = req.params.filename;
      const targetPath = resolveConfinedPath(UPLOAD_SIGNATURES_DIR, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid signature path.' });
        return;
      }

      if (fs.existsSync(targetPath)) {
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.sendFile(targetPath);
        return;
      }

      // Container-restart self-healing fallback from SQLite/Firestore-synced base64 PNG
      const row = db
        .prepare(`SELECT file_url, signature_data_url FROM digital_signatures WHERE file_url = ?`)
        .get(`/api/files/signatures/${filename}`) as
        | Pick<DigitalSignatureRecord, 'file_url' | 'signature_data_url'>
        | undefined;
      const buf = resolveSignaturePngBuffer(row);
      if (!buf) {
        res.status(404).json({ error: 'Signature image not found.' });
        return;
      }

      try {
        fs.writeFileSync(targetPath, buf);
      } catch {
        // serve directly from memory even if disk write fails
      }
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.end(buf);
    }
  );
}
