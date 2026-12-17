import React, { useEffect, useState } from 'react';
import { CheckCircle2, Edit3, Plus, Trash2, Users, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, SchoolClass, StudentRecord, TeacherRecord } from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

const STANDARD_LEVEL_SUGGESTIONS = [
  'Montessori',
  'LKG',
  'UKG',
  'Class 1',
  'Class 2',
  'Class 3',
  'Class 4',
  'Class 5',
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
];

interface ClassesModuleProps {
  user: AuthUser;
  onViewStudentProfile?: (studentId: number) => void;
}

export function ClassesModule({ user, onViewStudentProfile }: ClassesModuleProps) {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<TeacherRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add/Edit Class Form
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('Class 1');
  const [section, setSection] = useState('A');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [roomNo, setRoomNo] = useState('');
  const [classTeacherId, setClassTeacherId] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete inline confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Class-wise students viewer
  const [viewingClass, setViewingClass] = useState<SchoolClass | null>(null);
  const [classStudents, setClassStudents] = useState<StudentRecord[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);

  const isAdmin = user.role === 'admin';

  const loadData = async () => {
    setLoading(true);
    try {
      const clsRes = await apiRequest<{ classes: SchoolClass[] }>('/api/classes');
      setClasses(clsRes.classes);
      if (isAdmin) {
        const tchRes = await apiRequest<{ teachers: TeacherRecord[] }>('/api/teachers');
        setTeachers(tchRes.teachers);
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load classes.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openAddClass = (presetName = '') => {
    setEditingId(null);
    setName(presetName || 'Class 1');
    setSection(presetName ? 'B' : 'A');
    setAcademicYear('2026-2027');
    setRoomNo('');
    setClassTeacherId('');
    setShowForm(true);
    setMessage(null);
  };

  const openEditClass = (c: SchoolClass) => {
    setEditingId(c.id);
    setName(c.name);
    setSection(c.section);
    setAcademicYear(c.academic_year);
    setRoomNo(c.room_no || '');
    setClassTeacherId(c.class_teacher_id ? String(c.class_teacher_id) : '');
    setShowForm(true);
    setMessage(null);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        name: name.trim(),
        section: section.trim().toUpperCase(),
        academic_year: academicYear.trim() || '2026-2027',
        room_no: roomNo.trim(),
        class_teacher_id: classTeacherId ? Number(classTeacherId) : null,
      };
      if (editingId) {
        await apiRequest(`/api/classes/${editingId}`, { method: 'PUT', body: payload });
        setMessage({ type: 'success', text: `Updated ${payload.name} – Section ${payload.section}.` });
      } else {
        await apiRequest('/api/classes', { method: 'POST', body: payload });
        setMessage({ type: 'success', text: `Added ${payload.name} – Section ${payload.section}.` });
      }
      setShowForm(false);
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save class.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClass = async (id: number) => {
    setMessage(null);
    try {
      await apiRequest(`/api/classes/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setMessage({ type: 'success', text: 'Class removed successfully.' });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete class.',
      });
      setConfirmDeleteId(null);
    }
  };

  const openClassStudents = async (cls: SchoolClass) => {
    setViewingClass(cls);
    setLoadingStudents(true);
    try {
      const res = await apiRequest<{ students: StudentRecord[] }>(`/api/students?class_id=${cls.id}`);
      setClassStudents(res.students);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load class students.',
      });
    } finally {
      setLoadingStudents(false);
    }
  };

  const totalEnrolled = classes.reduce((sum, c) => sum + (c.student_count || 0), 0);

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title={
          viewingClass
            ? `Class-Wise Students List — ${viewingClass.name} (Section ${viewingClass.section})`
            : 'School Classes & Sections Directory'
        }
        subtitle={
          viewingClass
            ? `Class Teacher: ${viewingClass.class_teacher_name || 'Unassigned'} · Total Students: ${classStudents.length}`
            : `Montessori to Class 10 · Total Sections: ${classes.length} · Total Enrolled Students: ${totalEnrolled}`
        }
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Classes &amp; Academic Sections
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Montessori, LKG, UKG, and First Standard to Tenth Standard — manage sections, class
            teachers, and class-wise student lists
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => openAddClass()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add Class / Section</span>
          </button>
        )}
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-lg border text-sm flex items-center gap-2 no-print ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {message.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Add / Edit Class Form */}
      {isAdmin && showForm && (
        <form
          onSubmit={handleSaveClass}
          className="bg-white border border-blue-200 rounded-xl p-5 space-y-4 no-print"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              {editingId ? 'Edit Class Details' : 'Add New Class or Section'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Class Level *</label>
              <input
                list="standard-class-levels"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Montessori, LKG, Class 1"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <datalist id="standard-class-levels">
                {STANDARD_LEVEL_SUGGESTIONS.map((lvl) => (
                  <option key={lvl} value={lvl} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Section *</label>
              <input
                type="text"
                required
                value={section}
                onChange={(e) => setSection(e.target.value)}
                placeholder="A, B, C"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Academic Year</label>
              <input
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Room No.</label>
              <input
                type="text"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder="e.g., Block A - 101"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Class Teacher</label>
              <select
                value={classTeacherId}
                onChange={(e) => setClassTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Unassigned --</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name} ({t.designation})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : editingId ? 'Update Class' : 'Create Class'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Selected Class Students View */}
      {viewingClass ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 no-print">
            <div>
              <button
                type="button"
                onClick={() => setViewingClass(null)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-900 mb-1 cursor-pointer"
              >
                ← Back to All Classes
              </button>
              <h2 className="text-lg font-bold text-slate-900">
                {viewingClass.name} – Section {viewingClass.section} Students
              </h2>
              <p className="text-xs text-slate-500">
                Class Teacher: {viewingClass.class_teacher_name || 'Unassigned'} · Room:{' '}
                {viewingClass.room_no || '—'} · Total Students: {classStudents.length}
              </p>
            </div>

            <PrintPdfButtons
              reportType="class-students"
              params={{ class_id: viewingClass.id }}
              filename={`SBR_${viewingClass.name.replace(/\s+/g, '_')}_Sec_${viewingClass.section}_Students.pdf`}
              pdfLabel="Download Class PDF"
              printLabel="Print Class List"
              onError={(text) => setMessage({ type: 'error', text })}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs font-bold uppercase text-slate-600">
                  <th className="py-2.5 px-3">Roll</th>
                  <th className="py-2.5 px-3">Adm. No.</th>
                  <th className="py-2.5 px-3">Student Name</th>
                  <th className="py-2.5 px-3">Father&apos;s Name</th>
                  <th className="py-2.5 px-3">Contact</th>
                  <th className="py-2.5 px-3">Status</th>
                  {onViewStudentProfile && (
                    <th className="py-2.5 px-3 text-right no-print">Profile</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingStudents ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Loading class roster...
                    </td>
                  </tr>
                ) : classStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No students enrolled in {viewingClass.name} – Section {viewingClass.section} yet.
                    </td>
                  </tr>
                ) : (
                  classStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 tabular-nums font-semibold text-slate-700">
                        {s.roll_number}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-blue-800">
                        {s.admission_number || s.student_code}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{s.full_name}</td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {s.father_name || s.guardian_name || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums">
                        {s.guardian_phone || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-semibold text-emerald-700">
                        {s.status || 'Active'}
                      </td>
                      {onViewStudentProfile && (
                        <td className="py-2.5 px-3 text-right no-print">
                          <button
                            type="button"
                            onClick={() => onViewStudentProfile(s.id)}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            View Profile
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* All Classes Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {loading ? (
            <p className="text-sm text-slate-500">Loading classes...</p>
          ) : (
            classes.map((cls) => (
              <div
                key={cls.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        {cls.name} <span className="text-blue-700">– Sec {cls.section}</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {cls.room_no || 'Room not assigned'} · AY {cls.academic_year}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-extrabold text-slate-900 tabular-nums leading-none">
                        {cls.student_count ?? 0}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">Students</p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-slate-600">
                    <span className="text-slate-400">Class Teacher:</span>{' '}
                    <span className="font-semibold text-slate-800">
                      {cls.class_teacher_name || 'Unassigned'}
                    </span>
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 no-print">
                  <button
                    type="button"
                    onClick={() => openClassStudents(cls)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>View / Print Students</span>
                  </button>

                  {isAdmin && (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAddClass(cls.name)}
                        title="Add another section"
                        className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        + Section
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditClass(cls)}
                        title="Edit Class"
                        className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === cls.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteClass(cls.id)}
                            className="px-2 py-0.5 text-[11px] font-semibold bg-rose-600 text-white rounded cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(cls.id)}
                          title="Delete Class"
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
