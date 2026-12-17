import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FilePenLine,
  RotateCcw,
  Save,
  Search,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { FullStudentProfile, SchoolClass, StudentRecord } from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

type AdmissionSubTab = 'new-admission' | 'student-profile' | 'update-details';

interface AdmissionModuleProps {
  initialSubTab?: AdmissionSubTab;
  initialStudentId?: number | null;
}

interface AdmissionFormState {
  id: number | null;
  admission_number: string;
  student_code: string;
  full_name: string;
  father_name: string;
  mother_name: string;
  dob: string;
  gender: string;
  religion: string;
  caste: string;
  address: string;
  student_mobile: string;
  guardian_phone: string;
  email: string;
  blood_group: string;
  previous_school: string;
  previous_class: string;
  class_id: string;
  roll_number: string;
  admission_date: string;
  academic_year: string;
  photo_url: string;
  additional_info: string;
  status: string;
  password: string;
}

function createBlankForm(defaultClassId = ''): AdmissionFormState {
  return {
    id: null,
    admission_number: '',
    student_code: '',
    full_name: '',
    father_name: '',
    mother_name: '',
    dob: '',
    gender: '',
    religion: '',
    caste: '',
    address: '',
    student_mobile: '',
    guardian_phone: '',
    email: '',
    blood_group: '',
    previous_school: '',
    previous_class: '',
    class_id: defaultClassId,
    roll_number: '',
    admission_date: new Date().toISOString().slice(0, 10),
    academic_year: '2026-2027',
    photo_url: '',
    additional_info: '',
    status: 'Active',
    password: '',
  };
}

export function AdmissionModule({
  initialSubTab = 'new-admission',
  initialStudentId = null,
}: AdmissionModuleProps) {
  const [subTab, setSubTab] = useState<AdmissionSubTab>(initialSubTab);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Form state (shared by New Admission & Update Details)
  const [form, setForm] = useState<AdmissionFormState>(createBlankForm());
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [lastSavedStudentId, setLastSavedStudentId] = useState<number | null>(null);

  // Profile & Update Search states
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(initialStudentId);
  const [profileData, setProfileData] = useState<FullStudentProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const loadBaseData = async () => {
    setLoading(true);
    try {
      const [clsRes, stuRes] = await Promise.all([
        apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
        apiRequest<{ students: StudentRecord[] }>('/api/students'),
      ]);
      setClasses(clsRes.classes);
      setStudents(stuRes.students);
      if (clsRes.classes.length > 0 && !form.class_id) {
        setForm((prev) => ({ ...prev, class_id: String(clsRes.classes[0].id) }));
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load admission data.',
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchNextAdmissionNumber = async () => {
    try {
      const res = await apiRequest<{ admission_number: string }>('/api/admissions/next-number');
      setForm((prev) => ({
        ...prev,
        admission_number: res.admission_number,
        student_code: res.admission_number,
      }));
    } catch {
      // fallback silently
    }
  };

  useEffect(() => {
    loadBaseData();
    fetchNextAdmissionNumber();
  }, []);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialStudentId) {
      setSelectedStudentId(initialStudentId);
    }
  }, [initialStudentId]);

  // Load full profile when viewing Profile tab
  useEffect(() => {
    if (subTab !== 'student-profile' || !selectedStudentId) return;
    let active = true;
    setLoadingProfile(true);
    apiRequest<FullStudentProfile>(`/api/students/${selectedStudentId}/full-profile`)
      .then((res) => {
        if (active) setProfileData(res);
      })
      .catch((err) => {
        if (active) {
          setMessage({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load student profile.',
          });
        }
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });
    return () => {
      active = false;
    };
  }, [subTab, selectedStudentId]);

  // When switching to update-details with an initial student selected, populate form
  useEffect(() => {
    if (subTab === 'update-details' && selectedStudentId && students.length > 0) {
      const match = students.find((s) => s.id === selectedStudentId);
      if (match) populateFormFromStudent(match);
    }
  }, [subTab, selectedStudentId, students]);

  const populateFormFromStudent = (s: StudentRecord) => {
    setForm({
      id: s.id,
      admission_number: s.admission_number || s.student_code,
      student_code: s.student_code,
      full_name: s.full_name,
      father_name: s.father_name || s.guardian_name || '',
      mother_name: s.mother_name || '',
      dob: s.dob || '',
      gender: s.gender || '',
      religion: s.religion || '',
      caste: s.caste || '',
      address: s.address || '',
      student_mobile: s.student_mobile || '',
      guardian_phone: s.guardian_phone || '',
      email: s.email || '',
      blood_group: s.blood_group || '',
      previous_school: s.previous_school || '',
      previous_class: s.previous_class || '',
      class_id: String(s.class_id),
      roll_number: String(s.roll_number || ''),
      admission_date: s.admission_date || '',
      academic_year: s.academic_year || '2026-2027',
      photo_url: s.photo_url || '',
      additional_info: s.additional_info || '',
      status: s.status || 'Active',
      password: '',
    });
    setLastSavedStudentId(s.id);
  };

  const handleResetNewForm = async () => {
    const defaultClass = classes[0] ? String(classes[0].id) : '';
    setForm(createBlankForm(defaultClass));
    setLastSavedStudentId(null);
    setMessage(null);
    await fetchNextAdmissionNumber();
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append('photo', file);
      const res = await apiRequest<{ photo_url: string }>('/api/uploads/photo', {
        method: 'POST',
        formData: fd,
      });
      setForm((prev) => ({ ...prev, photo_url: res.photo_url }));
      setMessage({ type: 'success', text: 'Student photograph uploaded successfully.' });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to upload photograph.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveAdmission = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        admission_number: form.admission_number.trim(),
        student_code: (form.student_code || form.admission_number).trim(),
        full_name: form.full_name.trim(),
        father_name: form.father_name.trim(),
        mother_name: form.mother_name.trim(),
        guardian_name: form.father_name.trim(),
        dob: form.dob,
        gender: form.gender,
        religion: form.religion.trim(),
        caste: form.caste.trim(),
        address: form.address.trim(),
        student_mobile: form.student_mobile.trim(),
        guardian_phone: form.guardian_phone.trim(),
        email: form.email.trim(),
        blood_group: form.blood_group.trim(),
        previous_school: form.previous_school.trim(),
        previous_class: form.previous_class.trim(),
        class_id: Number(form.class_id),
        roll_number: form.roll_number ? Number(form.roll_number) : undefined,
        admission_date: form.admission_date,
        academic_year: form.academic_year.trim() || '2026-2027',
        photo_url: form.photo_url,
        additional_info: form.additional_info.trim(),
        status: form.status || 'Active',
        password: form.password.trim() || undefined,
      };

      if (form.id) {
        await apiRequest(`/api/students/${form.id}`, { method: 'PUT', body: payload });
        setLastSavedStudentId(form.id);
        setMessage({ type: 'success', text: `Student record "${form.full_name}" updated successfully.` });
      } else {
        const res = await apiRequest<{ id: number; admission_number: string }>('/api/students', {
          method: 'POST',
          body: payload,
        });
        setForm((prev) => ({ ...prev, id: res.id }));
        setLastSavedStudentId(res.id);
        setMessage({
          type: 'success',
          text: `Admission saved successfully! Admission No: ${res.admission_number}`,
        });
      }
      await loadBaseData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save student record.',
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return students.slice(0, 60);
    return students
      .filter(
        (s) =>
          s.full_name.toLowerCase().includes(q) ||
          (s.admission_number || s.student_code).toLowerCase().includes(q) ||
          (s.father_name || s.guardian_name || '').toLowerCase().includes(q) ||
          (s.class_name || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [students, searchTerm]);

  return (
    <div className="space-y-6">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Student Admissions</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Register new admissions, inspect complete student profiles, and update student records
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setSubTab('new-admission');
              setMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'new-admission'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>New Student – Admission Form</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('student-profile');
              setMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'student-profile'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Student Profile</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('update-details');
              setMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'update-details'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FilePenLine className="w-3.5 h-3.5" />
            <span>Update Students Details</span>
          </button>
        </div>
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

      {/* ==================== A. NEW STUDENT – ADMISSION FORM & C. UPDATE STUDENT DETAILS ==================== */}
      {(subTab === 'new-admission' || subTab === 'update-details') && (
        <div className="space-y-5">
          {subTab === 'update-details' && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 no-print">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-2">
                Search Existing Student to Update
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by Student Name, Admission Number, Father's Name, or Class..."
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="mt-3 max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {loading ? (
                  <p className="p-3 text-xs text-slate-500">Loading students...</p>
                ) : filteredStudents.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">No students match your search.</p>
                ) : (
                  filteredStudents.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(s.id);
                        populateFormFromStudent(s);
                        setMessage(null);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-blue-50/70 transition-colors cursor-pointer ${
                        form.id === s.id ? 'bg-blue-50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{s.full_name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          Father: {s.father_name || s.guardian_name || '—'} · {s.class_name} - {s.section}
                        </p>
                      </div>
                      <span className="text-xs font-mono font-semibold text-blue-700 shrink-0">
                        {s.admission_number || s.student_code}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Admission / Update Form */}
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <PrintOfficialLetterhead
              title="Student Admission Record"
              subtitle={`Admission No: ${form.admission_number || 'Pending'} · ${form.full_name || 'New Student'}`}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-200 no-print">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {form.id
                    ? `Editing Student Record — ${form.full_name}`
                    : 'New Student Admission Form'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Admission Number is auto-generated and can be customized if needed.
                </p>
              </div>
              {lastSavedStudentId && (
                <PrintPdfButtons
                  reportType="admission-record"
                  params={{ student_id: lastSavedStudentId }}
                  filename={`SBR_Admission_${form.admission_number || lastSavedStudentId}.pdf`}
                  pdfLabel="Download Admission PDF"
                  printLabel="Print Admission Form"
                  onError={(text) => setMessage({ type: 'error', text })}
                />
              )}
            </div>

            <form onSubmit={handleSaveAdmission} className="space-y-6">
              {/* Photo + Primary Identity Row */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-3 flex flex-col items-center p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="w-28 h-32 rounded-lg border border-slate-300 bg-white overflow-hidden flex items-center justify-center">
                    {form.photo_url ? (
                      <img
                        src={form.photo_url}
                        alt={form.full_name || 'Student Photograph'}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400 text-center px-2">
                        Student Photograph
                      </span>
                    )}
                  </div>
                  <label className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer no-print">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoUpload}
                      disabled={uploadingPhoto}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Admission Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.admission_number}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          admission_number: e.target.value,
                          student_code: form.id ? form.student_code : e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Student Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      placeholder="Enter full name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Father&apos;s Name
                    </label>
                    <input
                      type="text"
                      value={form.father_name}
                      onChange={(e) => setForm({ ...form, father_name: e.target.value })}
                      placeholder="Father's full name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Mother&apos;s Name
                    </label>
                    <input
                      type="text"
                      value={form.mother_name}
                      onChange={(e) => setForm({ ...form, mother_name: e.target.value })}
                      placeholder="Mother's full name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      value={form.dob}
                      onChange={(e) => setForm({ ...form, dob: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                    <select
                      value={form.gender}
                      onChange={(e) => setForm({ ...form, gender: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Religion</label>
                    <input
                      type="text"
                      value={form.religion}
                      onChange={(e) => setForm({ ...form, religion: e.target.value })}
                      placeholder="e.g., Hindu, Muslim, Christian"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Caste (Optional)
                    </label>
                    <input
                      type="text"
                      value={form.caste}
                      onChange={(e) => setForm({ ...form, caste: e.target.value })}
                      placeholder="Optional"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* Contact, Previous School & Class Seeking Admission */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent / Guardian Mobile Number
                  </label>
                  <input
                    type="text"
                    value={form.guardian_phone}
                    onChange={(e) => setForm({ ...form, guardian_phone: e.target.value })}
                    placeholder="10-digit parent mobile"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student Mobile Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.student_mobile}
                    onChange={(e) => setForm({ ...form, student_mobile: e.target.value })}
                    placeholder="Optional student mobile"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address (Optional)
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="student@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Class Seeking Admission *
                  </label>
                  <select
                    required
                    value={form.class_id}
                    onChange={(e) => setForm({ ...form, class_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Class & Section</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} – Section {c.section}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Admission Date
                  </label>
                  <input
                    type="date"
                    value={form.admission_date}
                    onChange={(e) => setForm({ ...form, admission_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Academic Year
                  </label>
                  <input
                    type="text"
                    value={form.academic_year}
                    onChange={(e) => setForm({ ...form, academic_year: e.target.value })}
                    placeholder="2026-2027"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Previous School Name
                  </label>
                  <input
                    type="text"
                    value={form.previous_school}
                    onChange={(e) => setForm({ ...form, previous_school: e.target.value })}
                    placeholder="Previous school attended"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Previous Class
                  </label>
                  <input
                    type="text"
                    value={form.previous_class}
                    onChange={(e) => setForm({ ...form, previous_class: e.target.value })}
                    placeholder="e.g., UKG, Class 4"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Transferred">Transferred</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Passed Out">Passed Out</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Roll Number (Auto if blank)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.roll_number}
                    onChange={(e) => setForm({ ...form, roll_number: e.target.value })}
                    placeholder="Auto-assigned"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Blood Group
                  </label>
                  <input
                    type="text"
                    value={form.blood_group}
                    onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
                    placeholder="e.g., O+, B+"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Portal Password {form.id ? '(Leave blank to keep)' : '(Default: student123)'}
                  </label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={form.id ? 'Unchanged' : 'Min 6 characters'}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Residential Address
                  </label>
                  <textarea
                    rows={2}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Complete home address"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Additional Information / Remarks
                  </label>
                  <textarea
                    rows={2}
                    value={form.additional_info}
                    onChange={(e) => setForm({ ...form, additional_info: e.target.value })}
                    placeholder="Medical notes, transport route, hostel details, or TC details..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 no-print">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {saving
                        ? 'Saving...'
                        : form.id
                        ? 'Update Student Details'
                        : 'Save Admission Record'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetNewForm}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Reset Form</span>
                  </button>
                </div>

                {form.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedStudentId(form.id);
                      setSubTab('student-profile');
                    }}
                    className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    View Complete Student Profile →
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== B. STUDENT PROFILE ==================== */}
      {subTab === 'student-profile' && (
        <div className="space-y-5">
          {/* Student Selector */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 no-print">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Search Student
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Type student name or admission number..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Student Profile
                </label>
                <select
                  value={selectedStudentId || ''}
                  onChange={(e) => setSelectedStudentId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- Choose a Student --</option>
                  {filteredStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.admission_number || s.student_code} — {s.full_name} ({s.class_name} - {s.section})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {!selectedStudentId ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-semibold text-slate-700">
                Select a student above to inspect their complete official profile.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Includes Personal Info, Parent Info, Academic Details, Attendance Summary, and Examination Results.
              </p>
            </div>
          ) : loadingProfile ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
              Loading complete student profile...
            </div>
          ) : profileData ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <PrintOfficialLetterhead
                title="Individual Student Profile"
                subtitle={`Admission No: ${profileData.student.admission_number || profileData.student.student_code} · ${profileData.student.class_name} - Section ${profileData.student.section}`}
              />

              {/* Profile Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div className="flex items-start gap-4">
                  <div className="w-20 h-24 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                    {profileData.student.photo_url ? (
                      <img
                        src={profileData.student.photo_url}
                        alt={profileData.student.full_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-lg font-bold text-blue-800">
                        {profileData.student.full_name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-mono font-semibold text-blue-700">
                      {profileData.student.admission_number || profileData.student.student_code}
                    </p>
                    <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">
                      {profileData.student.full_name}
                    </h2>
                    <p className="text-sm text-slate-600 mt-0.5">
                      {profileData.student.class_name} – Section {profileData.student.section} · Roll
                      No. {profileData.student.roll_number} · Status:{' '}
                      <span className="font-semibold text-emerald-700">
                        {profileData.student.status || 'Active'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 no-print">
                  <button
                    type="button"
                    onClick={() => {
                      populateFormFromStudent(profileData.student);
                      setSubTab('update-details');
                    }}
                    className="px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    Edit Details
                  </button>
                  <PrintPdfButtons
                    reportType="student-profile"
                    params={{ student_id: profileData.student.id }}
                    filename={`SBR_Student_Profile_${profileData.student.admission_number || profileData.student.student_code}.pdf`}
                    pdfLabel="Download Profile PDF"
                    printLabel="Print Profile"
                    onError={(text) => setMessage({ type: 'error', text })}
                  />
                </div>
              </div>

              {/* 3 Info Sections */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800 border-b border-blue-100 pb-1.5">
                    Personal Information
                  </h3>
                  <ProfileField label="Date of Birth" value={profileData.student.dob} />
                  <ProfileField label="Gender" value={profileData.student.gender} />
                  <ProfileField label="Religion" value={profileData.student.religion} />
                  <ProfileField label="Caste" value={profileData.student.caste} />
                  <ProfileField label="Blood Group" value={profileData.student.blood_group} />
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800 border-b border-blue-100 pb-1.5">
                    Parent / Guardian Information
                  </h3>
                  <ProfileField
                    label="Father's Name"
                    value={profileData.student.father_name || profileData.student.guardian_name}
                  />
                  <ProfileField label="Mother's Name" value={profileData.student.mother_name} />
                  <ProfileField label="Parent Mobile" value={profileData.student.guardian_phone} />
                  <ProfileField label="Student Mobile" value={profileData.student.student_mobile} />
                  <ProfileField label="Email Address" value={profileData.student.email} />
                  <ProfileField label="Address" value={profileData.student.address} />
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800 border-b border-blue-100 pb-1.5">
                    Academic & Admission Info
                  </h3>
                  <ProfileField label="Academic Year" value={profileData.student.academic_year} />
                  <ProfileField label="Admission Date" value={profileData.student.admission_date} />
                  <ProfileField label="Previous School" value={profileData.student.previous_school} />
                  <ProfileField label="Previous Class" value={profileData.student.previous_class} />
                  <ProfileField label="Additional Info" value={profileData.student.additional_info} />
                </div>
              </div>

              {/* Attendance Summary Strip */}
              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-sm font-bold text-slate-900 mb-3">Attendance Overview</h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <StatBox label="Attendance %" value={`${profileData.attendanceSummary.percentage}%`} />
                  <StatBox label="Present Days" value={String(profileData.attendanceSummary.present_days)} />
                  <StatBox label="Absent Days" value={String(profileData.attendanceSummary.absent_days)} />
                  <StatBox label="Leave Days" value={String(profileData.attendanceSummary.leave_days)} />
                  <StatBox label="Total Recorded" value={String(profileData.attendanceSummary.total_days)} />
                </div>
              </div>

              {/* Examination Results */}
              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-sm font-bold text-slate-900 mb-3">Examination Results</h3>
                {profileData.results.length === 0 ? (
                  <p className="text-xs text-slate-500">No examination results published yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-3">Examination</th>
                          <th className="py-2.5 px-3">Academic Year</th>
                          <th className="py-2.5 px-3 text-center">Marks</th>
                          <th className="py-2.5 px-3 text-center">Percentage</th>
                          <th className="py-2.5 px-3 text-center">Grade</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {profileData.results.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2.5 px-3 font-medium text-slate-900">{r.exam_name}</td>
                            <td className="py-2.5 px-3 text-slate-600 tabular-nums">{r.academic_year}</td>
                            <td className="py-2.5 px-3 text-center tabular-nums">
                              {r.total_obtained} / {r.total_max}
                            </td>
                            <td className="py-2.5 px-3 text-center font-semibold tabular-nums">
                              {r.percentage}%
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold text-blue-800">{r.grade}</td>
                            <td className="py-2.5 px-3 text-center font-semibold">{r.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ProfileField({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-slate-900">{value && value.trim() ? value : '—'}</p>
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">{value}</p>
    </div>
  );
}
