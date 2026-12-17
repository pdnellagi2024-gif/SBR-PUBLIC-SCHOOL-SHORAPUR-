import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LogOut, PenTool, ShieldCheck, User } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { syncDigitalSignatureToFirebase } from '../../lib/firebase';
import type {
  AuthUser,
  DigitalSignatureRecord,
  DigitalSignatureSlot,
  SchoolClass,
  StudentRecord,
  TeacherRecord,
} from '../../types/school';
import { SignaturePad } from '../SignaturePad';

export function ProfileModule({
  user,
  onLogout,
}: {
  user: AuthUser;
  onLogout?: () => void;
}) {
  const [student, setStudent] = useState<StudentRecord | null>(null);
  const [teacher, setTeacher] = useState<TeacherRecord | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);

  // Digital signature state (Class Teacher, Coordinator, and Headmaster ONLY — never Administrator)
  const [signatures, setSignatures] = useState<DigitalSignatureRecord[]>([]);
  const [activeOfficeSlot, setActiveOfficeSlot] = useState<'coordinator' | 'headmaster'>('headmaster');
  const [activeTeacherSlot, setActiveTeacherSlot] = useState<'teacher' | 'coordinator' | 'headmaster'>('teacher');
  const [savingSignature, setSavingSignature] = useState(false);
  const [sigFeedback, setSigFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changing, setChanging] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSignatures = useCallback(async () => {
    if (user.role !== 'teacher' && user.role !== 'admin') return;
    try {
      const res = await apiRequest<{ signatures: DigitalSignatureRecord[] }>('/api/signatures/me');
      setSignatures(res.signatures || []);
    } catch {
      // non-fatal
    }
  }, [user.role]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (user.role === 'student') {
          const res = await apiRequest<{ student: StudentRecord }>('/api/students/me');
          if (active) setStudent(res.student);
        } else if (user.role === 'teacher') {
          const [tRes, cRes] = await Promise.all([
            apiRequest<{ teacher: TeacherRecord }>('/api/teachers/me'),
            apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
          ]);
          if (active) {
            setTeacher(tRes.teacher);
            setClasses(cRes.classes);
          }
          await loadSignatures();
        } else if (user.role === 'admin') {
          await loadSignatures();
        }
      } catch {
        // handled silently
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [user, loadSignatures]);

  const handleSaveSignature = async (slot: DigitalSignatureSlot, pngDataUrl: string) => {
    if (user.role !== 'teacher' && user.role !== 'admin') return;
    setSigFeedback(null);
    setSavingSignature(true);
    try {
      const designation =
        slot === 'headmaster'
          ? 'Headmaster'
          : slot === 'coordinator'
          ? 'Coordinator'
          : user.designation || 'Class Teacher';

      // Best-effort upload to Firebase Storage + Firestore reference sync when connected
      const cloudRef = await syncDigitalSignatureToFirebase({
        ownerRole: user.role,
        ownerId: user.id,
        ownerCode: user.code,
        ownerName: user.name,
        signatureSlot: slot,
        designation,
        pngDataUrl,
      });

      const res = await apiRequest<{ signature: DigitalSignatureRecord; message?: string }>(
        '/api/signatures',
        {
          method: 'POST',
          body: {
            signature_slot: slot,
            designation,
            signature_data_url: pngDataUrl,
            firebase_storage_url: cloudRef.storageUrl,
            firebase_storage_path: cloudRef.storagePath,
          },
        }
      );

      await loadSignatures();
      setSigFeedback({
        type: 'success',
        text:
          res.message ||
          `${designation} digital signature saved permanently and will now appear on applicable official PDFs.`,
      });
    } catch (err) {
      setSigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save digital signature.',
      });
    } finally {
      setSavingSignature(false);
    }
  };

  const handleDeleteSignature = async (sigId: number) => {
    setSigFeedback(null);
    setSavingSignature(true);
    try {
      await apiRequest(`/api/signatures/${sigId}`, { method: 'DELETE' });
      await loadSignatures();
      setSigFeedback({ type: 'success', text: 'Digital signature removed.' });
    } catch (err) {
      setSigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove digital signature.',
      });
    } finally {
      setSavingSignature(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 6) {
      setFeedback({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setChanging(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'success', text: 'Your account password has been updated securely.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update password.',
      });
    } finally {
      setChanging(false);
    }
  };

  const teacherSig = signatures.find((s) => s.signature_slot === 'teacher') || null;
  const coordinatorSig = signatures.find((s) => s.signature_slot === 'coordinator') || null;
  const headmasterSig = signatures.find((s) => s.signature_slot === 'headmaster') || null;
  const teacherDesigLower = (teacher?.designation || user.designation || '').toLowerCase();
  const isTeacherHeadmaster =
    user.role === 'teacher' &&
    (teacherDesigLower.includes('headmaster') || teacherDesigLower.includes('principal'));
  const isTeacherCoordinator =
    user.role === 'teacher' && teacherDesigLower.includes('coordinator');
  const activeOfficeSignature =
    activeOfficeSlot === 'headmaster' ? headmasterSig : coordinatorSig;
  const activeTeacherSignature =
    activeTeacherSlot === 'headmaster'
      ? headmasterSig
      : activeTeacherSlot === 'coordinator'
      ? coordinatorSig
      : teacherSig;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Personal Profile & Account Security</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            View your official SBR Public School account details, manage your sign-in password
            {user.role === 'teacher' || user.role === 'admin'
              ? ', and configure your digital signature for official documents'
              : ''}
          </p>
        </div>
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap self-start sm:self-center cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Identity Card */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-4 pb-5 border-b border-slate-200">
            <div className="w-12 h-12 rounded-xl bg-blue-950 text-white flex items-center justify-center shrink-0">
              <User className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">{user.name}</h3>
              <p className="text-xs font-mono text-slate-500">
                {user.code} · {user.role.toUpperCase()} ACCOUNT
              </p>
            </div>
          </div>

          {loading ? (
            <div className="py-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-8 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : user.role === 'student' && student ? (
            <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">Class & Section</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {student.class_name} - Section {student.section}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Roll Number</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  #{student.roll_number}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Date of Birth</dt>
                <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                  {student.dob || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Gender & Blood Group</dt>
                <dd className="mt-0.5 text-slate-800">
                  {student.gender} · {student.blood_group || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Parent / Guardian Name</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {student.guardian_name || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Guardian Contact</dt>
                <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                  {student.guardian_phone || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Admission Date</dt>
                <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                  {student.admission_date || '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Residential Address</dt>
                <dd className="mt-0.5 text-slate-800">{student.address || '—'}</dd>
              </div>
            </dl>
          ) : user.role === 'teacher' && teacher ? (
            <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">Subject Specialization</dt>
                <dd className="mt-0.5 font-semibold text-slate-900">
                  {teacher.subject_specialization}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Qualification</dt>
                <dd className="mt-0.5 text-slate-800">{teacher.qualification || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Official Email</dt>
                <dd className="mt-0.5 text-slate-800 break-all">{teacher.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Contact Number</dt>
                <dd className="mt-0.5 font-mono text-slate-800 tabular-nums">
                  {teacher.phone || '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Authorized Assigned Classes</dt>
                <dd className="mt-1 text-slate-900 font-medium">
                  {classes.length > 0
                    ? classes.map((c) => `${c.name} - ${c.section}`).join(' · ')
                    : 'No classes assigned'}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="mt-5 space-y-2 text-sm text-slate-700">
              <p>
                <span className="font-semibold text-slate-900">Role: </span>
                {user.designation || 'Chief School Administrator'}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Institution: </span>
                Sharnbasva Residential Public School, Shorapur
              </p>
              <p className="text-xs text-slate-500 pt-2 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-blue-700" />
                <span>Full administrative permissions enabled across all school modules.</span>
              </p>
            </div>
          )}
        </section>

        {/* Change Password Form (Students & Administrators only; Teachers use permanent school format) */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-4 border-b border-slate-200">
            <KeyRound className="w-4 h-4 text-blue-700" />
            <h3 className="text-base font-bold text-slate-900">
              {user.role === 'teacher' ? 'Teacher Account Security' : 'Change Account Password'}
            </h3>
          </div>

          {user.role === 'teacher' ? (
            <div className="mt-4 space-y-3">
              <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-950 space-y-1.5 leading-relaxed">
                <p className="font-semibold">Permanent School-Assigned Password Active</p>
                <p>
                  Your teacher portal account uses the permanent SBR Public School login format and
                  does not require any password change. You can sign in directly on every visit.
                </p>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Your credentials are stored securely in encrypted form and are never displayed in
                plain text. Contact the school office if you need assistance with your Teacher ID.
              </p>
            </div>
          ) : (
            <>
              {feedback && (
                <div
                  className={`mt-4 p-3 rounded-lg border text-xs ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Current Password
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    New Password (min 6 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={changing}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {changing ? 'Updating Password...' : 'Update Password'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* DIGITAL SIGNATURE MANAGEMENT (Strictly Class Teacher, Coordinator, and Headmaster ONLY) */}
      {(user.role === 'teacher' || user.role === 'admin') && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-950 text-amber-300 flex items-center justify-center shrink-0">
                <PenTool className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {user.role === 'admin'
                    ? 'Official School Signatory Signatures'
                    : 'My Official Digital Signature'}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {user.role === 'admin'
                    ? 'Manage Coordinator and Headmaster digital signatures. Saved transparent PNG signatures appear automatically on Star of the Week certificates, Marks Cards, Hall Tickets, Admission Forms, Fee & Transport Receipts, and Staff Leave documents.'
                    : 'Draw and save your transparent PNG signature. It appears automatically in the Class Teacher space on Star of the Week certificates, Hall Tickets, Marks Cards, and Staff Leave applications.'}
                </p>
              </div>
            </div>

            {user.role === 'admin' && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveOfficeSlot('coordinator');
                    setSigFeedback(null);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                    activeOfficeSlot === 'coordinator'
                      ? 'bg-white text-blue-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Coordinator {coordinatorSig ? '✓' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveOfficeSlot('headmaster');
                    setSigFeedback(null);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                    activeOfficeSlot === 'headmaster'
                      ? 'bg-white text-blue-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Headmaster {headmasterSig ? '✓' : ''}
                </button>
              </div>
            )}

            {user.role === 'teacher' && (isTeacherHeadmaster || isTeacherCoordinator) && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTeacherSlot('teacher');
                    setSigFeedback(null);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                    activeTeacherSlot === 'teacher'
                      ? 'bg-white text-blue-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Class Teacher {teacherSig ? '✓' : ''}
                </button>
                {isTeacherCoordinator && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTeacherSlot('coordinator');
                      setSigFeedback(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                      activeTeacherSlot === 'coordinator'
                        ? 'bg-white text-blue-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Coordinator {coordinatorSig ? '✓' : ''}
                  </button>
                )}
                {isTeacherHeadmaster && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTeacherSlot('headmaster');
                      setSigFeedback(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                      activeTeacherSlot === 'headmaster'
                        ? 'bg-white text-blue-950 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Headmaster {headmasterSig ? '✓' : ''}
                  </button>
                )}
              </div>
            )}
          </div>

          {sigFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                sigFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {sigFeedback.type === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              )}
              <span>{sigFeedback.text}</span>
            </div>
          )}

          {user.role === 'teacher' ? (
            <SignaturePad
              key={activeTeacherSlot}
              title={
                activeTeacherSlot === 'headmaster'
                  ? 'Headmaster Digital Signature Pad'
                  : activeTeacherSlot === 'coordinator'
                  ? 'Coordinator Digital Signature Pad'
                  : 'Class Teacher Signature Pad'
              }
              subtitle="Draw using your finger or stylus on mobile, or mouse on computer."
              existingSignatureUrl={
                activeTeacherSignature?.signature_data_url ||
                activeTeacherSignature?.file_url ||
                null
              }
              saving={savingSignature}
              onSave={(png) => handleSaveSignature(activeTeacherSlot, png)}
              onDeleteExisting={
                activeTeacherSignature
                  ? () => handleDeleteSignature(activeTeacherSignature.id)
                  : undefined
              }
            />
          ) : (
            <SignaturePad
              key={activeOfficeSlot}
              title={
                activeOfficeSlot === 'headmaster'
                  ? 'Headmaster Digital Signature Pad'
                  : 'Coordinator Digital Signature Pad'
              }
              subtitle={
                activeOfficeSlot === 'headmaster'
                  ? 'Appears in the Headmaster signature slot across Star of the Week certificates, Marks Cards, Hall Tickets, Fee Receipts, Admission Forms, and Leave Orders.'
                  : 'Appears in the Coordinator signature slot across Star of the Week certificates, Marks Cards, Admission Forms, Transport Receipts, and Leave documents.'
              }
              existingSignatureUrl={
                activeOfficeSignature?.signature_data_url ||
                activeOfficeSignature?.file_url ||
                null
              }
              saving={savingSignature}
              onSave={(png) => handleSaveSignature(activeOfficeSlot, png)}
              onDeleteExisting={
                activeOfficeSignature
                  ? () => handleDeleteSignature(activeOfficeSignature.id)
                  : undefined
              }
            />
          )}
        </section>
      )}
    </div>
  );
}

