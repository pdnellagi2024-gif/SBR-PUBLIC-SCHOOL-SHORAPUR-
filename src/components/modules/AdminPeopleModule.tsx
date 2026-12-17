import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Edit2,
  Eye,
  Plus,
  Printer,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, buildPdfUrl, downloadAuthenticatedFile } from '../../lib/api';
import type {
  DesignationRecord,
  SchoolClass,
  StudentRecord,
  TeacherRecord,
} from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';
import { OfficialSchoolHeader } from '../SchoolArtwork';

interface AdminPeopleModuleProps {
  initialTab?: 'students' | 'teachers' | 'classes';
}

export function AdminPeopleModule({ initialTab = 'teachers' }: AdminPeopleModuleProps) {
  const [activeTab, setActiveTab] = useState<'students' | 'teachers' | 'classes'>(initialTab);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherRecord[]>([]);
  const [designations, setDesignations] = useState<DesignationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Student filters
  const [search, setSearch] = useState('');
  const [filterClassId, setFilterClassId] = useState('');

  // Teacher filters
  const [teacherSearch, setTeacherSearch] = useState('');
  const [filterDesignation, setFilterDesignation] = useState('All');
  const [filterDepartment, setFilterDepartment] = useState('All');

  // Inline delete confirmation states
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<number | null>(null);
  const [confirmDeleteTeacherId, setConfirmDeleteTeacherId] = useState<number | null>(null);
  const [confirmDeleteClassId, setConfirmDeleteClassId] = useState<number | null>(null);

  // Teacher individual profile preview & printing
  const [viewingTeacher, setViewingTeacher] = useState<TeacherRecord | null>(null);
  const [downloadingTeacherId, setDownloadingTeacherId] = useState<number | null>(null);

  // Designation manager panel
  const [showDesignationManager, setShowDesignationManager] = useState(false);
  const [newDesignationName, setNewDesignationName] = useState('');
  const [editingDesigId, setEditingDesigId] = useState<number | null>(null);
  const [editingDesigName, setEditingDesigName] = useState('');

  // Student modal/form state
  const [studentFormOpen, setStudentFormOpen] = useState(false);
  const [editingStudentId, setEditingStudentId] = useState<number | null>(null);
  const [sForm, setSForm] = useState({
    student_code: '',
    full_name: '',
    roll_number: 1,
    class_id: '',
    dob: '',
    gender: 'Male',
    guardian_name: '',
    guardian_phone: '',
    student_mobile: '',
    email: '',
    address: '',
    blood_group: '',
    admission_date: new Date().toISOString().slice(0, 10),
    status: 'Active',
    password: '',
  });

  // Teacher modal/form state
  const [teacherFormOpen, setTeacherFormOpen] = useState(false);
  const [editingTeacherId, setEditingTeacherId] = useState<number | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [tForm, setTForm] = useState({
    teacher_code: '',
    full_name: '',
    designation: 'Assistant Teacher',
    department: '',
    subject_specialization: '',
    qualification: '',
    email: '',
    phone: '',
    address: '',
    date_of_joining: '',
    photo_url: '',
    status: 'Active',
    assigned_class_ids: [] as number[],
    password: '',
  });

  // Class form state
  const [classFormOpen, setClassFormOpen] = useState(false);
  const [editingClassId, setEditingClassId] = useState<number | null>(null);
  const [cForm, setCForm] = useState({
    name: 'Class 7',
    section: 'A',
    academic_year: '2026-2027',
    class_teacher_id: '',
    room_no: '',
  });

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, tRes, sRes, dRes] = await Promise.all([
        apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
        apiRequest<{ teachers: TeacherRecord[] }>('/api/teachers'),
        apiRequest<{ students: StudentRecord[] }>(
          `/api/students?${new URLSearchParams({
            ...(filterClassId ? { class_id: filterClassId } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          }).toString()}`
        ),
        apiRequest<{ designations: DesignationRecord[] }>('/api/designations'),
      ]);
      setClasses(cRes.classes);
      setTeachers(tRes.teachers);
      setStudents(sRes.students);
      setDesignations(dRes.designations);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load directory data.',
      });
    } finally {
      setLoading(false);
    }
  }, [filterClassId, search]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(['Primary School', 'High School']);
    teachers.forEach((t) => {
      if (t.department?.trim()) set.add(t.department.trim());
    });
    return Array.from(set);
  }, [teachers]);

  const designationFilterOptions = useMemo(() => {
    const set = new Set<string>(designations.map((d) => d.name));
    teachers.forEach((t) => {
      if (t.designation?.trim()) set.add(t.designation.trim());
    });
    return Array.from(set);
  }, [designations, teachers]);

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    return teachers.filter((t) => {
      if (filterDesignation !== 'All' && (t.designation || '') !== filterDesignation) return false;
      if (filterDepartment !== 'All' && (t.department || '') !== filterDepartment) return false;
      if (!q) return true;
      return (
        t.full_name.toLowerCase().includes(q) ||
        t.teacher_code.toLowerCase().includes(q) ||
        (t.designation || '').toLowerCase().includes(q) ||
        (t.department || '').toLowerCase().includes(q) ||
        (t.subject_specialization || '').toLowerCase().includes(q) ||
        (t.phone || '').toLowerCase().includes(q)
      );
    });
  }, [teachers, teacherSearch, filterDesignation, filterDepartment]);

  // --- DESIGNATION HANDLERS ---
  const handleAddDesignation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDesignationName.trim()) return;
    setFeedback(null);
    try {
      await apiRequest('/api/designations', {
        method: 'POST',
        body: { name: newDesignationName.trim() },
      });
      setNewDesignationName('');
      setFeedback({ type: 'success', text: 'Designation added.' });
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add designation.',
      });
    }
  };

  const handleRenameDesignation = async (id: number) => {
    if (!editingDesigName.trim()) return;
    setFeedback(null);
    try {
      await apiRequest(`/api/designations/${id}`, {
        method: 'PUT',
        body: { name: editingDesigName.trim() },
      });
      setEditingDesigId(null);
      setEditingDesigName('');
      setFeedback({ type: 'success', text: 'Designation updated.' });
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update designation.',
      });
    }
  };

  const handleDeleteDesignation = async (id: number) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/designations/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', text: 'Designation removed.' });
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete designation.',
      });
    }
  };

  // --- STUDENT HANDLERS ---
  const openAddStudent = () => {
    setEditingStudentId(null);
    setSForm({
      student_code: `SBR-STU-${1013 + students.length}`,
      full_name: '',
      roll_number: students.length + 1,
      class_id: classes[0] ? String(classes[0].id) : '',
      dob: '',
      gender: 'Male',
      guardian_name: '',
      guardian_phone: '',
      student_mobile: '',
      email: '',
      address: '',
      blood_group: '',
      admission_date: new Date().toISOString().slice(0, 10),
      status: 'Active',
      password: '',
    });
    setStudentFormOpen(true);
    setFeedback(null);
  };

  const openEditStudent = (st: StudentRecord) => {
    setEditingStudentId(st.id);
    setSForm({
      student_code: st.student_code,
      full_name: st.full_name,
      roll_number: st.roll_number,
      class_id: String(st.class_id),
      dob: st.dob || '',
      gender: st.gender || 'Male',
      guardian_name: st.guardian_name || '',
      guardian_phone: st.guardian_phone || '',
      student_mobile: st.student_mobile || '',
      email: st.email || '',
      address: st.address || '',
      blood_group: st.blood_group || '',
      admission_date: st.admission_date || '',
      status: st.status || 'Active',
      password: '',
    });
    setStudentFormOpen(true);
    setFeedback(null);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const payload = {
        ...sForm,
        roll_number: Number(sForm.roll_number),
        class_id: Number(sForm.class_id),
      };
      if (editingStudentId) {
        await apiRequest(`/api/students/${editingStudentId}`, { method: 'PUT', body: payload });
        setFeedback({ type: 'success', text: 'Student account updated successfully.' });
      } else {
        await apiRequest('/api/students', { method: 'POST', body: payload });
        setFeedback({ type: 'success', text: 'New student account created.' });
      }
      setStudentFormOpen(false);
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save student account.',
      });
    }
  };

  const handleDeleteStudent = async (id: number) => {
    try {
      await apiRequest(`/api/students/${id}`, { method: 'DELETE' });
      setConfirmDeleteStudentId(null);
      setFeedback({ type: 'success', text: 'Student account deleted.' });
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete student.',
      });
    }
  };

  // --- TEACHER HANDLERS ---
  const handleExportTeachersCsv = () => {
    const headers = [
      'Employee ID',
      'Full Name',
      'Designation',
      'Department',
      'Subject',
      'Qualification',
      'Mobile',
      'Email',
      'Date of Joining',
      'Status',
    ];
    const escapeCell = (v: unknown) => {
      const str = String(v ?? '');
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const rows = filteredTeachers.map((t) =>
      [
        t.teacher_code,
        t.full_name,
        t.designation || '',
        t.department || '',
        t.subject_specialization || '',
        t.qualification || '',
        t.phone || '',
        t.email || '',
        t.date_of_joining || '',
        t.status || 'Active',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SBR_Teaching_Staff_List.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const openAddTeacher = () => {
    setEditingTeacherId(null);
    setTForm({
      teacher_code: `SBR-TCH-${String(teachers.length + 101).padStart(3, '0')}`,
      full_name: '',
      designation: designations[0]?.name || 'Assistant Teacher',
      department: '',
      subject_specialization: '',
      qualification: '',
      email: '',
      phone: '',
      address: '',
      date_of_joining: '',
      photo_url: '',
      status: 'Active',
      assigned_class_ids: [],
      password: '',
    });
    setTeacherFormOpen(true);
    setViewingTeacher(null);
    setFeedback(null);
  };

  const openEditTeacher = (t: TeacherRecord) => {
    setEditingTeacherId(t.id);
    setTForm({
      teacher_code: t.teacher_code,
      full_name: t.full_name,
      designation: t.designation || 'Assistant Teacher',
      department: t.department || '',
      subject_specialization: t.subject_specialization || '',
      qualification: t.qualification || '',
      email: t.email || '',
      phone: t.phone || '',
      address: t.address || '',
      date_of_joining: t.date_of_joining || '',
      photo_url: t.photo_url || '',
      status: t.status || 'Active',
      assigned_class_ids: [...t.assigned_class_ids],
      password: '',
    });
    setTeacherFormOpen(true);
    setViewingTeacher(null);
    setFeedback(null);
  };

  const handleTeacherPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('photo', file);
      const res = await apiRequest<{ photo_url: string }>('/api/uploads/photo', {
        method: 'POST',
        formData,
      });
      setTForm((prev) => ({ ...prev, photo_url: res.photo_url }));
      setFeedback({ type: 'success', text: 'Staff photo uploaded.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to upload photo.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const toggleTeacherClass = (cid: number) => {
    setTForm((prev) => ({
      ...prev,
      assigned_class_ids: prev.assigned_class_ids.includes(cid)
        ? prev.assigned_class_ids.filter((id) => id !== cid)
        : [...prev.assigned_class_ids, cid],
    }));
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingTeacherId) {
        await apiRequest(`/api/teachers/${editingTeacherId}`, { method: 'PUT', body: tForm });
        setFeedback({ type: 'success', text: 'Teaching staff record updated.' });
      } else {
        await apiRequest('/api/teachers', { method: 'POST', body: tForm });
        setFeedback({ type: 'success', text: 'New teaching staff record created.' });
      }
      setTeacherFormOpen(false);
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save teaching staff record.',
      });
    }
  };

  const handleDeleteTeacher = async (id: number) => {
    try {
      await apiRequest(`/api/teachers/${id}`, { method: 'DELETE' });
      setConfirmDeleteTeacherId(null);
      if (viewingTeacher?.id === id) setViewingTeacher(null);
      setFeedback({ type: 'success', text: 'Teaching staff record deleted.' });
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete teaching staff record.',
      });
    }
  };

  const handleDownloadTeacherProfilePdf = async (t: TeacherRecord) => {
    setDownloadingTeacherId(t.id);
    setFeedback(null);
    try {
      const url = buildPdfUrl('teacher-details', { teacher_id: t.id });
      const safeCode = t.teacher_code.replace(/[^A-Za-z0-9_-]/g, '_');
      await downloadAuthenticatedFile(url, `SBR_Staff_Profile_${safeCode}.pdf`);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate staff profile PDF.',
      });
    } finally {
      setDownloadingTeacherId(null);
    }
  };

  const handlePrintTeacherProfile = (t: TeacherRecord) => {
    setViewingTeacher(t);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  // --- CLASS HANDLERS ---
  const openAddClass = () => {
    setEditingClassId(null);
    setCForm({
      name: 'Class 7',
      section: 'A',
      academic_year: '2026-2027',
      class_teacher_id: '',
      room_no: '',
    });
    setClassFormOpen(true);
    setFeedback(null);
  };

  const openEditClass = (c: SchoolClass) => {
    setEditingClassId(c.id);
    setCForm({
      name: c.name,
      section: c.section,
      academic_year: c.academic_year,
      class_teacher_id: c.class_teacher_id ? String(c.class_teacher_id) : '',
      room_no: c.room_no || '',
    });
    setClassFormOpen(true);
    setFeedback(null);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const payload = {
        ...cForm,
        class_teacher_id: cForm.class_teacher_id ? Number(cForm.class_teacher_id) : null,
      };
      if (editingClassId) {
        await apiRequest(`/api/classes/${editingClassId}`, { method: 'PUT', body: payload });
        setFeedback({ type: 'success', text: 'Class & section updated.' });
      } else {
        await apiRequest('/api/classes', { method: 'POST', body: payload });
        setFeedback({ type: 'success', text: 'New class & section created.' });
      }
      setClassFormOpen(false);
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save class.',
      });
    }
  };

  const handleDeleteClass = async (id: number) => {
    try {
      await apiRequest(`/api/classes/${id}`, { method: 'DELETE' });
      setConfirmDeleteClassId(null);
      setFeedback({ type: 'success', text: 'Class removed.' });
      loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete class.',
      });
    }
  };

  const classMap = new Map(classes.map((c) => [c.id, `${c.name}-${c.section}`]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Teaching Staff, Designations & Accounts
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage teaching staff profiles, official designations, class assignments, and student accounts
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(
            [
              { id: 'teachers', label: `Teaching Staff (${teachers.length})` },
              { id: 'students', label: `Students (${students.length})` },
              { id: 'classes', label: `Classes (${classes.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setViewingTeacher(null);
                setFeedback(null);
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                activeTab === tab.id
                  ? 'bg-white text-blue-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm no-print ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* ==================== TEACHING STAFF TAB ==================== */}
      {activeTab === 'teachers' && (
        <div className="space-y-4">
          {/* Search, Filters & Print/PDF Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  placeholder="Search staff by name, staff ID, designation, or phone..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <select
                value={filterDesignation}
                onChange={(e) => setFilterDesignation(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All Designations</option>
                {designationFilterOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                value={filterDepartment}
                onChange={(e) => setFilterDepartment(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All Departments</option>
                {departmentOptions.map((dep) => (
                  <option key={dep} value={dep}>
                    {dep}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openAddTeacher}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Teaching Staff</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDesignationManager((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>{showDesignationManager ? 'Close Designations' : 'Manage Designations'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportTeachersCsv}
                  disabled={filteredTeachers.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>

              <PrintPdfButtons
                reportType="teachers-list"
                params={{
                  designation: filterDesignation !== 'All' ? filterDesignation : undefined,
                  department: filterDepartment !== 'All' ? filterDepartment : undefined,
                }}
                filename="SBR_Complete_Teaching_Staff_List.pdf"
                pdfLabel="Download Staff List PDF"
                printLabel="Print Staff List"
                onError={(msg) => setFeedback({ type: 'error', text: msg })}
              />
            </div>
          </div>

          {/* Manage Designations Panel */}
          {showDesignationManager && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Manage Staff Designations</h3>
                  <p className="text-xs text-slate-500">
                    Add, rename, or remove designations available in the Teacher Entry form
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDesignationManager(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAddDesignation} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newDesignationName}
                  onChange={(e) => setNewDesignationName(e.target.value)}
                  placeholder="Enter new designation (e.g. Science Lab Teacher)"
                  className="flex-1 min-w-[220px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Designation</span>
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {designations.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    {editingDesigId === d.id ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={editingDesigName}
                          onChange={(e) => setEditingDesigName(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs border border-blue-400 rounded bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameDesignation(d.id)}
                          className="p-1 text-emerald-700 hover:bg-emerald-100 rounded cursor-pointer"
                          title="Save"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDesigId(null)}
                          className="p-1 text-slate-500 hover:bg-slate-200 rounded cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="font-medium text-slate-800 truncate">{d.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDesigId(d.id);
                              setEditingDesigName(d.name);
                            }}
                            className="p-1 text-blue-700 hover:bg-blue-100 rounded cursor-pointer"
                            title="Edit designation"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDesignation(d.id)}
                            className="p-1 text-rose-700 hover:bg-rose-100 rounded cursor-pointer"
                            title="Delete designation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Teacher Add/Edit Form */}
          {teacherFormOpen && (
            <form
              onSubmit={handleSaveTeacher}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 no-print"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">
                  {editingTeacherId ? 'Edit Teaching Staff Profile' : 'Add Teaching Staff Member'}
                </h3>
                <button
                  type="button"
                  onClick={() => setTeacherFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Staff / Teacher ID</label>
                  <input
                    type="text"
                    required
                    value={tForm.teacher_code}
                    onChange={(e) => setTForm({ ...tForm, teacher_code: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={tForm.full_name}
                    onChange={(e) => setTForm({ ...tForm, full_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
                  <select
                    value={tForm.designation}
                    onChange={(e) => setTForm({ ...tForm, designation: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {designationFilterOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Department / Section
                  </label>
                  <input
                    type="text"
                    list="sbr-departments-list"
                    value={tForm.department}
                    onChange={(e) => setTForm({ ...tForm, department: e.target.value })}
                    placeholder="e.g. Primary School / High School"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <datalist id="sbr-departments-list">
                    <option value="Primary School" />
                    <option value="High School" />
                    <option value="Administration" />
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject Specialization (optional)
                  </label>
                  <input
                    type="text"
                    value={tForm.subject_specialization}
                    onChange={(e) => setTForm({ ...tForm, subject_specialization: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Qualification</label>
                  <input
                    type="text"
                    value={tForm.qualification}
                    onChange={(e) => setTForm({ ...tForm, qualification: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of Joining
                  </label>
                  <input
                    type="date"
                    value={tForm.date_of_joining}
                    onChange={(e) => setTForm({ ...tForm, date_of_joining: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Number</label>
                  <input
                    type="text"
                    value={tForm.phone}
                    onChange={(e) => setTForm({ ...tForm, phone: e.target.value })}
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={tForm.email}
                    onChange={(e) => setTForm({ ...tForm, email: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={tForm.address}
                    onChange={(e) => setTForm({ ...tForm, address: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Account Status</label>
                  <select
                    value={tForm.status}
                    onChange={(e) => setTForm({ ...tForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Permanent Teacher Password
                  </label>
                  <div className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 leading-relaxed">
                    Automatically assigned using the permanent school format:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      FIRST 4 LETTERS OF NAME (CAPS) + @2026
                    </span>
                    . Teachers sign in directly without changing their password.
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Uploading photo...' : 'Upload Staff Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleTeacherPhotoUpload}
                    className="hidden"
                  />
                </label>
                {tForm.photo_url && (
                  <div className="flex items-center gap-2">
                    <img
                      src={tForm.photo_url}
                      alt="Staff preview"
                      className="w-10 h-10 rounded-full object-cover border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setTForm({ ...tForm, photo_url: '' })}
                      className="text-xs text-rose-700 hover:underline cursor-pointer"
                    >
                      Remove Photo
                    </button>
                  </div>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Authorized Assigned Classes (Teacher can ONLY access selected classes)
                </p>
                <div className="flex flex-wrap gap-2">
                  {classes.map((c) => (
                    <label
                      key={c.id}
                      className="inline-flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={tForm.assigned_class_ids.includes(c.id)}
                        onChange={() => toggleTeacherClass(c.id)}
                      />
                      <span>
                        {c.name} - {c.section}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setTeacherFormOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {editingTeacherId ? 'Save Changes' : 'Create Staff Record'}
                </button>
              </div>
            </form>
          )}

          {/* Individual Staff Profile Card (Printable + PDF) */}
          {viewingTeacher && (
            <section className="bg-white border-2 border-blue-900 rounded-xl overflow-hidden shadow-sm">
              <div className="px-5 py-3 bg-blue-950 text-white flex flex-wrap items-center justify-between gap-3 no-print">
                <h3 className="text-sm font-bold">
                  Individual Staff Profile — {viewingTeacher.full_name} ({viewingTeacher.teacher_code})
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={downloadingTeacherId === viewingTeacher.id}
                    onClick={() => handleDownloadTeacherProfilePdf(viewingTeacher)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-blue-950 hover:bg-blue-50 text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {downloadingTeacherId === viewingTeacher.id ? 'Generating...' : 'Download Profile PDF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-800 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingTeacher(null)}
                    className="p-1.5 text-blue-200 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <OfficialSchoolHeader className="border-b-2 border-blue-900 pb-3" />
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-blue-900 uppercase tracking-wide">
                      Official Teaching Staff Profile
                    </p>
                    <h4 className="text-xl font-extrabold text-slate-950">
                      {viewingTeacher.full_name}
                    </h4>
                    <p className="text-sm font-medium text-slate-700">
                      {viewingTeacher.designation || 'Assistant Teacher'}
                      {viewingTeacher.department ? ` · ${viewingTeacher.department}` : ''}
                    </p>
                  </div>
                  {viewingTeacher.photo_url && (
                    <img
                      src={viewingTeacher.photo_url}
                      alt={viewingTeacher.full_name}
                      className="w-20 h-24 object-cover rounded border border-slate-300 shrink-0"
                    />
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Staff ID</p>
                    <p className="font-mono font-bold text-slate-900 mt-0.5">
                      {viewingTeacher.teacher_code}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Designation</p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {viewingTeacher.designation || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Department / Wing</p>
                    <p className="text-slate-800 mt-0.5">{viewingTeacher.department || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Subject Specialization</p>
                    <p className="text-slate-800 mt-0.5">
                      {viewingTeacher.subject_specialization || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Qualification</p>
                    <p className="text-slate-800 mt-0.5">{viewingTeacher.qualification || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Date of Joining</p>
                    <p className="font-mono text-slate-800 mt-0.5 tabular-nums">
                      {viewingTeacher.date_of_joining || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Contact Number</p>
                    <p className="font-mono text-slate-800 mt-0.5 tabular-nums">
                      {viewingTeacher.phone || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Email</p>
                    <p className="text-slate-800 mt-0.5">{viewingTeacher.email || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Address</p>
                    <p className="text-slate-800 mt-0.5">{viewingTeacher.address || '—'}</p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 text-sm">
                  <p className="text-xs font-semibold text-slate-500">Assigned Classes</p>
                  <p className="text-slate-800 mt-0.5">
                    {viewingTeacher.assigned_class_ids.length > 0
                      ? viewingTeacher.assigned_class_ids
                          .map((id) => classMap.get(id))
                          .filter(Boolean)
                          .join(', ')
                      : 'Not assigned yet'}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Complete Teaching Staff Directory Table (hidden on print when individual profile is open) */}
          <div className={viewingTeacher ? 'no-print' : ''}>
            <PrintOfficialLetterhead
              title="Complete Teaching Staff Directory"
              subtitle={`Total Listed: ${filteredTeachers.length}${
                filterDesignation !== 'All' ? ` · Designation: ${filterDesignation}` : ''
              }${filterDepartment !== 'All' ? ` · Department: ${filterDepartment}` : ''}`}
            />

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs no-print">
                <span className="font-semibold text-slate-700">
                  Showing {filteredTeachers.length} of {teachers.length} Teaching Staff Members
                </span>
                {(teacherSearch || filterDesignation !== 'All' || filterDepartment !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setTeacherSearch('');
                      setFilterDesignation('All');
                      setFilterDepartment('All');
                    }}
                    className="text-blue-700 font-semibold hover:underline cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              {loading ? (
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
                  ))}
                </div>
              ) : filteredTeachers.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  {teachers.length === 0
                    ? 'No teacher records available. Click Add Teaching Staff to create a new record.'
                    : 'No teaching staff match the current search or filter criteria.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3 w-12">Sl.</th>
                        <th className="px-4 py-3">Staff ID</th>
                        <th className="px-4 py-3">Staff Name & Department</th>
                        <th className="px-4 py-3">Designation</th>
                        <th className="px-4 py-3">Contact & Joining</th>
                        <th className="px-4 py-3 text-right no-print">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTeachers.map((t, index) => (
                        <tr key={t.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                            {index + 1}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-blue-900 whitespace-nowrap">
                            {t.teacher_code}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">{t.full_name}</p>
                            <p className="text-xs text-slate-500">
                              {[t.department, t.subject_specialization, t.qualification]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-slate-800 font-medium whitespace-nowrap">
                            {t.designation || 'Assistant Teacher'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <p className="font-mono tabular-nums">{t.phone || '—'}</p>
                            <p className="text-slate-500">
                              {t.date_of_joining ? `Joined: ${t.date_of_joining}` : t.address || '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap no-print">
                            <div className="inline-flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => setViewingTeacher(t)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-blue-800 cursor-pointer"
                                title="View Individual Profile"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Profile</span>
                              </button>
                              <button
                                type="button"
                                disabled={downloadingTeacherId === t.id}
                                onClick={() => handleDownloadTeacherProfilePdf(t)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer disabled:opacity-50"
                                title="Download Individual Staff Profile PDF"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePrintTeacherProfile(t)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:underline cursor-pointer"
                                title="Print Individual Staff Profile"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Print</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditTeacher(t)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              {confirmDeleteTeacherId === t.id ? (
                                <span className="inline-flex items-center gap-1.5 ml-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTeacher(t.id)}
                                    className="px-2 py-0.5 bg-rose-600 text-white text-xs font-semibold rounded cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTeacherId(null)}
                                    className="text-xs text-slate-600 hover:underline cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTeacherId(t.id)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== STUDENTS TAB ==================== */}
      {activeTab === 'students' && (
        <div className="space-y-4">
          <PrintOfficialLetterhead title="Students Directory" />

          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3 no-print">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student by name, ID, or admission number..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} - {c.section}
                </option>
              ))}
            </select>
            <PrintPdfButtons
              reportType="students-list"
              params={{ class_id: filterClassId || undefined }}
              filename="SBR_Students_List.pdf"
              compact
              onError={(msg) => setFeedback({ type: 'error', text: msg })}
            />
            <button
              type="button"
              onClick={openAddStudent}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Student</span>
            </button>
          </div>

          {studentFormOpen && (
            <form
              onSubmit={handleSaveStudent}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 no-print"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">
                  {editingStudentId ? 'Edit Student Account' : 'Create New Student Account'}
                </h3>
                <button
                  type="button"
                  onClick={() => setStudentFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Student ID</label>
                  <input
                    type="text"
                    required
                    value={sForm.student_code}
                    onChange={(e) => setSForm({ ...sForm, student_code: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={sForm.full_name}
                    onChange={(e) => setSForm({ ...sForm, full_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Roll No</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={sForm.roll_number}
                    onChange={(e) => setSForm({ ...sForm, roll_number: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class</label>
                  <select
                    required
                    value={sForm.class_id}
                    onChange={(e) => setSForm({ ...sForm, class_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} - {c.section}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={sForm.dob}
                    onChange={(e) => setSForm({ ...sForm, dob: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                  <select
                    value={sForm.gender}
                    onChange={(e) => setSForm({ ...sForm, gender: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Blood Group</label>
                  <input
                    type="text"
                    value={sForm.blood_group}
                    onChange={(e) => setSForm({ ...sForm, blood_group: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent / Guardian Name
                  </label>
                  <input
                    type="text"
                    value={sForm.guardian_name}
                    onChange={(e) => setSForm({ ...sForm, guardian_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent / Guardian Mobile
                  </label>
                  <input
                    type="text"
                    value={sForm.guardian_phone}
                    onChange={(e) => setSForm({ ...sForm, guardian_phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student Mobile (Optional)
                  </label>
                  <input
                    type="text"
                    value={sForm.student_mobile}
                    onChange={(e) => setSForm({ ...sForm, student_mobile: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address (Optional)
                  </label>
                  <input
                    type="email"
                    value={sForm.email}
                    onChange={(e) => setSForm({ ...sForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Account Status
                  </label>
                  <select
                    value={sForm.status}
                    onChange={(e) => setSForm({ ...sForm, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Transferred">Transferred</option>
                    <option value="Passed Out">Passed Out</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {editingStudentId ? 'Reset Password (optional)' : 'Initial Password (min 6 chars)'}
                  </label>
                  <input
                    type="password"
                    required={!editingStudentId}
                    minLength={editingStudentId ? 0 : 6}
                    value={sForm.password}
                    onChange={(e) => setSForm({ ...sForm, password: e.target.value })}
                    placeholder={editingStudentId ? 'Leave blank to keep unchanged' : 'Set login password'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={sForm.address}
                  onChange={(e) => setSForm({ ...sForm, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStudentFormOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {editingStudentId ? 'Save Changes' : 'Create Student'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : students.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No student records available. Click Add Student to create a new record.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Student ID</th>
                      <th className="px-5 py-3">Name & Roll</th>
                      <th className="px-5 py-3">Class</th>
                      <th className="px-5 py-3">Guardian & Phone</th>
                      <th className="px-5 py-3 text-right no-print">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-900">
                          {st.student_code}
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">{st.full_name}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            Roll #{st.roll_number}
                            {st.gender ? ` · ${st.gender}` : ''}
                          </p>
                        </td>
                        <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                          {st.class_name} - {st.section}
                        </td>
                        <td className="px-5 py-3">
                          <p className="text-slate-800">{st.father_name || st.guardian_name || '—'}</p>
                          <p className="text-xs font-mono text-slate-500 tabular-nums">
                            {st.guardian_phone || '—'}
                          </p>
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap no-print">
                          <button
                            type="button"
                            onClick={() => openEditStudent(st)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline mr-3 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {confirmDeleteStudentId === st.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteStudent(st.id)}
                                className="px-2 py-0.5 bg-rose-600 text-white text-xs font-semibold rounded cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStudentId(null)}
                                className="text-xs text-slate-600 hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStudentId(st.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== CLASSES TAB ==================== */}
      {activeTab === 'classes' && (
        <div className="space-y-4">
          <div className="flex justify-end no-print">
            <button
              type="button"
              onClick={openAddClass}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Class & Section</span>
            </button>
          </div>

          {classFormOpen && (
            <form
              onSubmit={handleSaveClass}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 no-print"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900">
                  {editingClassId ? 'Edit Class & Section' : 'Create New Class & Section'}
                </h3>
                <button
                  type="button"
                  onClick={() => setClassFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Class Name</label>
                  <input
                    type="text"
                    required
                    value={cForm.name}
                    onChange={(e) => setCForm({ ...cForm, name: e.target.value })}
                    placeholder="Class 7"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Section</label>
                  <input
                    type="text"
                    required
                    value={cForm.section}
                    onChange={(e) => setCForm({ ...cForm, section: e.target.value })}
                    placeholder="A"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Academic Year</label>
                  <input
                    type="text"
                    required
                    value={cForm.academic_year}
                    onChange={(e) => setCForm({ ...cForm, academic_year: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Room No</label>
                  <input
                    type="text"
                    value={cForm.room_no}
                    onChange={(e) => setCForm({ ...cForm, room_no: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Class Teacher
                  </label>
                  <select
                    value={cForm.class_teacher_id}
                    onChange={(e) => setCForm({ ...cForm, class_teacher_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">Unassigned</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setClassFormOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Save Class
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-5 py-3">Class & Section</th>
                    <th className="px-5 py-3">Room</th>
                    <th className="px-5 py-3">Class Teacher</th>
                    <th className="px-5 py-3 text-right">Students</th>
                    <th className="px-5 py-3 text-right no-print">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classes.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        {c.name} - Section {c.section}
                      </td>
                      <td className="px-5 py-3 text-slate-600">{c.room_no || '—'}</td>
                      <td className="px-5 py-3 text-slate-700">{c.class_teacher_name || 'Unassigned'}</td>
                      <td className="px-5 py-3 text-right font-mono font-semibold text-slate-800 tabular-nums">
                        {c.student_count ?? 0}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap no-print">
                        <button
                          type="button"
                          onClick={() => openEditClass(c)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline mr-3 cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        {confirmDeleteClassId === c.id ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteClass(c.id)}
                              className="px-2 py-0.5 bg-rose-600 text-white text-xs font-semibold rounded cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteClassId(null)}
                              className="text-xs text-slate-600 hover:underline cursor-pointer"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteClassId(c.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
