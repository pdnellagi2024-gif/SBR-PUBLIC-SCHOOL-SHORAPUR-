import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  Eye,
  Plus,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  EmploymentStatus,
  NonTeachingAttendanceEntry,
  NonTeachingAttendanceSummary,
  NonTeachingStaffRecord,
  StaffAttendanceStatus,
  WorkAssignmentRecord,
  WorkStatus,
} from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

type NTSubTab = 'details' | 'attendance' | 'work';

const NT_DESIGNATIONS = [
  'FDA',
  'Office Staff',
  'Accountant',
  'Office Clerk',
  'Librarian',
  'Lab Assistant',
  'Computer Operator',
  'Receptionist',
  'Hostel Warden',
  'Security',
  'Security Guard',
  'Driver',
  'Driver Asst',
  'Electrician',
  'Attender',
  'Peon',
  'Housekeeping Staff',
  'Cook / Kitchen Staff',
  'Other',
];

export function NonTeachingStaffModule() {
  const [subTab, setSubTab] = useState<NTSubTab>('details');
  const [staff, setStaff] = useState<NonTeachingStaffRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // ---- A. STAFF DETAILS STATE ----
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<number | null>(null);
  const [viewingStaff, setViewingStaff] = useState<NonTeachingStaffRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDesignation, setFilterDesignation] = useState('All');
  const [filterStatus, setFilterStatus] = useState('All');

  const [staffCode, setStaffCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [designation, setDesignation] = useState('Office Staff');
  const [department, setDepartment] = useState('');
  const [gender, setGender] = useState('');
  const [dob, setDob] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [dateOfJoining, setDateOfJoining] = useState(new Date().toISOString().slice(0, 10));
  const [photoUrl, setPhotoUrl] = useState('');
  const [employmentStatus, setEmploymentStatus] = useState<EmploymentStatus>('Active');
  const [notes, setNotes] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingStaff, setSavingStaff] = useState(false);
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<number | null>(null);

  // ---- B. ATTENDANCE STATE ----
  const [attMode, setAttMode] = useState<'daily' | 'report'>('daily');
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attMonth, setAttMonth] = useState(new Date().toISOString().slice(0, 7));
  const [attFilterStaffId, setAttFilterStaffId] = useState<string>('');
  const [dailyEntries, setDailyEntries] = useState<NonTeachingAttendanceEntry[]>([]);
  const [attSummary, setAttSummary] = useState<NonTeachingAttendanceSummary[]>([]);
  const [attRecords, setAttRecords] = useState<
    Array<{
      id: number;
      date: string;
      staff_code: string;
      full_name: string;
      designation: string;
      status: StaffAttendanceStatus;
      remarks: string;
    }>
  >([]);
  const [savingAtt, setSavingAtt] = useState(false);

  // ---- C. WORK ASSIGNED STATE ----
  const [assignments, setAssignments] = useState<WorkAssignmentRecord[]>([]);
  const [workStatusFilter, setWorkStatusFilter] = useState<string>('All');
  const [workStaffId, setWorkStaffId] = useState<string>('');
  const [workDesc, setWorkDesc] = useState('');
  const [workDate, setWorkDate] = useState(new Date().toISOString().slice(0, 10));
  const [workDeadline, setWorkDeadline] = useState('');
  const [workAssignedBy, setWorkAssignedBy] = useState('');
  const [workStatus, setWorkStatus] = useState<WorkStatus>('Pending');
  const [workRemarks, setWorkRemarks] = useState('');
  const [savingWork, setSavingWork] = useState(false);

  const loadStaff = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ staff: NonTeachingStaffRecord[] }>('/api/non-teaching-staff');
      setStaff(res.staff);
      if (res.staff.length > 0 && !workStaffId) {
        setWorkStaffId(String(res.staff[0].id));
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load non-teaching staff.',
      });
    } finally {
      setLoading(false);
    }
  };

  const loadDailyAttendance = async (date: string) => {
    try {
      const res = await apiRequest<{ entries: NonTeachingAttendanceEntry[] }>(
        `/api/non-teaching-attendance/daily?date=${date}`
      );
      setDailyEntries(res.entries);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load daily staff attendance.',
      });
    }
  };

  const loadAttendanceReport = async (month: string, staffIdStr: string) => {
    try {
      const qs = new URLSearchParams({ month });
      if (staffIdStr) qs.set('staff_id', staffIdStr);
      const res = await apiRequest<{
        summary: NonTeachingAttendanceSummary[];
        records: typeof attRecords;
      }>(`/api/non-teaching-attendance/report?${qs.toString()}`);
      setAttSummary(res.summary);
      setAttRecords(res.records);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load attendance report.',
      });
    }
  };

  const loadWorkAssignments = async () => {
    try {
      const qs = workStatusFilter !== 'All' ? `?status=${encodeURIComponent(workStatusFilter)}` : '';
      const res = await apiRequest<{ assignments: WorkAssignmentRecord[] }>(
        `/api/work-assignments${qs}`
      );
      setAssignments(res.assignments);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load work assignments.',
      });
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  useEffect(() => {
    if (subTab === 'attendance') {
      if (attMode === 'daily') loadDailyAttendance(attDate);
      else loadAttendanceReport(attMonth, attFilterStaffId);
    }
  }, [subTab, attMode, attDate, attMonth, attFilterStaffId]);

  useEffect(() => {
    if (subTab === 'work') {
      loadWorkAssignments();
    }
  }, [subTab, workStatusFilter]);

  const designationFilterOptions = useMemo(() => {
    const set = new Set<string>(NT_DESIGNATIONS);
    staff.forEach((s) => {
      if (s.designation?.trim()) set.add(s.designation.trim());
    });
    return Array.from(set);
  }, [staff]);

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staff.filter((s) => {
      if (filterDesignation !== 'All' && s.designation !== filterDesignation) return false;
      if (filterStatus !== 'All' && s.employment_status !== filterStatus) return false;
      if (!q) return true;
      return [
        s.staff_code,
        s.full_name,
        s.designation,
        s.department || '',
        s.contact_number || '',
        s.email || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [staff, searchQuery, filterDesignation, filterStatus]);

  const handleExportCsv = () => {
    const headers = [
      'Employee ID',
      'Full Name',
      'Designation',
      'Department',
      'Mobile Number',
      'Email',
      'Gender',
      'Date of Birth',
      'Date of Joining',
      'Status',
      'Address',
      'Notes',
    ];
    const escapeCell = (v: unknown) => {
      const str = String(v ?? '');
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const rows = filteredStaff.map((s) =>
      [
        s.staff_code,
        s.full_name,
        s.designation,
        s.department || '',
        s.contact_number || '',
        s.email || '',
        s.gender || '',
        s.dob || '',
        s.date_of_joining || '',
        s.employment_status,
        s.address || '',
        s.notes || '',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SBR_Non_Teaching_Staff.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const openAddStaff = async () => {
    setEditingStaffId(null);
    setViewingStaff(null);
    setFullName('');
    setDesignation('Office Staff');
    setDepartment('');
    setGender('');
    setDob('');
    setContactNumber('');
    setEmail('');
    setAddress('');
    setDateOfJoining(new Date().toISOString().slice(0, 10));
    setPhotoUrl('');
    setEmploymentStatus('Active');
    setNotes('');
    setShowStaffForm(true);
    setMessage(null);
    try {
      const res = await apiRequest<{ staff_code: string }>('/api/non-teaching-staff/next-code');
      setStaffCode(res.staff_code);
    } catch {
      setStaffCode('SBR-NTS-001');
    }
  };

  const openEditStaff = (s: NonTeachingStaffRecord) => {
    setEditingStaffId(s.id);
    setViewingStaff(null);
    setStaffCode(s.staff_code);
    setFullName(s.full_name);
    setDesignation(s.designation);
    setDepartment(s.department || '');
    setGender(s.gender || '');
    setDob(s.dob || '');
    setContactNumber(s.contact_number || '');
    setEmail(s.email || '');
    setAddress(s.address || '');
    setDateOfJoining(s.date_of_joining || '');
    setPhotoUrl(s.photo_url || '');
    setEmploymentStatus(s.employment_status);
    setNotes(s.notes || '');
    setShowStaffForm(true);
    setMessage(null);
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('photo', file);
      const res = await apiRequest<{ photo_url: string }>('/api/uploads/photo', {
        method: 'POST',
        formData: fd,
      });
      setPhotoUrl(res.photo_url);
      setMessage({ type: 'success', text: 'Staff photograph uploaded.' });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to upload photo.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStaff(true);
    setMessage(null);
    try {
      const payload = {
        staff_code: staffCode.trim().toUpperCase(),
        full_name: fullName.trim(),
        designation: designation.trim(),
        department: department.trim(),
        gender,
        dob,
        contact_number: contactNumber.trim(),
        email: email.trim(),
        address: address.trim(),
        date_of_joining: dateOfJoining,
        photo_url: photoUrl,
        employment_status: employmentStatus,
        notes: notes.trim(),
      };
      if (editingStaffId) {
        await apiRequest(`/api/non-teaching-staff/${editingStaffId}`, {
          method: 'PUT',
          body: payload,
        });
        setMessage({ type: 'success', text: `Updated staff member "${payload.full_name}".` });
      } else {
        await apiRequest('/api/non-teaching-staff', { method: 'POST', body: payload });
        setMessage({ type: 'success', text: `Added staff member "${payload.full_name}".` });
      }
      setShowStaffForm(false);
      await loadStaff();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save staff record.',
      });
    } finally {
      setSavingStaff(false);
    }
  };

  const handleDeleteStaff = async (id: number) => {
    try {
      await apiRequest(`/api/non-teaching-staff/${id}`, { method: 'DELETE' });
      setConfirmDeleteStaffId(null);
      if (viewingStaff?.id === id) setViewingStaff(null);
      setMessage({ type: 'success', text: 'Staff member removed.' });
      await loadStaff();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete staff member.',
      });
    }
  };

  const handleSaveDailyAttendance = async () => {
    setSavingAtt(true);
    setMessage(null);
    try {
      await apiRequest('/api/non-teaching-attendance/bulk', {
        method: 'POST',
        body: {
          date: attDate,
          records: dailyEntries.map((e) => ({
            staff_id: e.staff_id,
            status: e.status,
            remarks: e.remarks,
          })),
        },
      });
      setMessage({ type: 'success', text: `Non-teaching staff attendance saved for ${attDate}.` });
      await loadDailyAttendance(attDate);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save attendance.',
      });
    } finally {
      setSavingAtt(false);
    }
  };

  const handleAddWork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workStaffId || !workDesc.trim()) return;
    setSavingWork(true);
    setMessage(null);
    try {
      await apiRequest('/api/work-assignments', {
        method: 'POST',
        body: {
          staff_id: Number(workStaffId),
          work_assigned: workDesc.trim(),
          date_assigned: workDate,
          deadline: workDeadline,
          assigned_by: workAssignedBy.trim() || undefined,
          work_status: workStatus,
          remarks: workRemarks.trim(),
        },
      });
      setWorkDesc('');
      setWorkDeadline('');
      setWorkRemarks('');
      setWorkStatus('Pending');
      setMessage({ type: 'success', text: 'Work assigned successfully.' });
      await loadWorkAssignments();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to assign work.',
      });
    } finally {
      setSavingWork(false);
    }
  };

  const handleUpdateWorkStatus = async (id: number, nextStatus: WorkStatus) => {
    try {
      await apiRequest(`/api/work-assignments/${id}`, {
        method: 'PUT',
        body: { work_status: nextStatus },
      });
      setAssignments((prev) =>
        prev.map((a) => (a.id === id ? { ...a, work_status: nextStatus } : a))
      );
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update status.',
      });
    }
  };

  const handleDeleteWork = async (id: number) => {
    try {
      await apiRequest(`/api/work-assignments/${id}`, { method: 'DELETE' });
      setAssignments((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete assignment.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title={
          subTab === 'details'
            ? 'Non-Teaching Staff Directory'
            : subTab === 'attendance'
            ? 'Non-Teaching Staff Attendance Register'
            : 'Non-Teaching Staff Work Assigned Report'
        }
        subtitle={
          subTab === 'attendance'
            ? attMode === 'daily'
              ? `Daily Register · Date: ${attDate}`
              : `Monthly Report · ${attMonth}`
            : `Total Staff: ${staff.length}`
        }
      />

      {/* Header + Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Non-Teaching Staff</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage office, hostel, transport, security, and support staff details, attendance, and
            assigned duties
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              setSubTab('details');
              setMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              subTab === 'details' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Staff Details</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('attendance');
              setMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              subTab === 'attendance'
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Attendance</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('work');
              setMessage(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              subTab === 'work' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>Work Assigned</span>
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

      {/* ==================== A. STAFF DETAILS ==================== */}
      {subTab === 'details' && (
        <div className="space-y-5">
          {/* Role Isolation Notice */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-blue-900 no-print">
            <ShieldAlert className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <p>
              <strong>Administration-Only Directory:</strong> Non-Teaching Staff records are managed
              for school operations, attendance, and duty assignments. Adding a non-teaching staff
              member does <strong>not</strong> grant automatic Student or Teacher portal login access.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, employee ID, designation, mobile..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="lg:col-span-4">
                <select
                  value={filterDesignation}
                  onChange={(e) => setFilterDesignation(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="All">All Designations</option>
                  {designationFilterOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div className="lg:col-span-3">
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="All">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Resigned">Resigned</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openAddStaff}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Non-Teaching Staff</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredStaff.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>

              <PrintPdfButtons
                reportType="non-teaching-staff"
                filename="SBR_Non_Teaching_Staff_Details.pdf"
                pdfLabel="Download Staff PDF"
                printLabel="Print Directory"
                onError={(text) => setMessage({ type: 'error', text })}
              />
            </div>
          </div>

          {showStaffForm && (
            <form
              onSubmit={handleSaveStaff}
              className="bg-white border border-blue-200 rounded-xl p-5 space-y-4 no-print"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  {editingStaffId ? 'Edit Non-Teaching Staff Record' : 'Add Non-Teaching Staff Member'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowStaffForm(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-3 flex flex-col items-center p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="w-24 h-28 rounded-lg border border-slate-300 bg-white overflow-hidden flex items-center justify-center">
                    {photoUrl ? (
                      <img src={photoUrl} alt={fullName || 'Staff'} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[11px] text-slate-400 text-center px-2">Photograph</span>
                    )}
                  </div>
                  <label className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadPhoto}
                      disabled={uploadingPhoto}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Employee ID *</label>
                    <input
                      type="text"
                      required
                      value={staffCode}
                      onChange={(e) => setStaffCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Full Name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Designation *</label>
                    <input
                      list="nt-designations-list"
                      type="text"
                      required
                      value={designation}
                      onChange={(e) => setDesignation(e.target.value)}
                      placeholder="e.g., FDA, Driver, Attender"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <datalist id="nt-designations-list">
                      {NT_DESIGNATIONS.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Department / Role</label>
                    <input
                      type="text"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      placeholder="e.g., Administration, Transport, Campus"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number</label>
                    <input
                      type="text"
                      value={contactNumber}
                      onChange={(e) => setContactNumber(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Optional email"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Joining</label>
                    <input
                      type="date"
                      value={dateOfJoining}
                      onChange={(e) => setDateOfJoining(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Employment Status</label>
                    <select
                      value={employmentStatus}
                      onChange={(e) => setEmploymentStatus(e.target.value as EmploymentStatus)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Active">Active</option>
                      <option value="On Leave">On Leave</option>
                      <option value="Inactive">Inactive</option>
                      <option value="Resigned">Resigned</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Complete residential address"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Notes / Remarks</label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Shift timing, bus route, or additional remarks"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingStaff ? 'Saving...' : editingStaffId ? 'Update Staff' : 'Save Staff'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowStaffForm(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Individual Staff View Card */}
          {viewingStaff && (
            <div className="bg-white border-2 border-blue-800 rounded-xl p-5 space-y-4 no-print">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-3">
                  {viewingStaff.photo_url ? (
                    <img
                      src={viewingStaff.photo_url}
                      alt={viewingStaff.full_name}
                      className="w-14 h-16 rounded-lg object-cover border border-slate-200"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-blue-50 text-blue-800 font-bold flex items-center justify-center">
                      {viewingStaff.full_name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-mono font-semibold text-blue-700">
                      {viewingStaff.staff_code}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900">{viewingStaff.full_name}</h3>
                    <p className="text-xs text-slate-600">
                      {viewingStaff.designation}
                      {viewingStaff.department ? ` · ${viewingStaff.department}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingStaff(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Mobile Number</p>
                  <p className="font-semibold text-slate-900 tabular-nums">
                    {viewingStaff.contact_number || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Email Address</p>
                  <p className="font-semibold text-slate-900 break-all">
                    {viewingStaff.email || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Employment Status</p>
                  <p className="font-semibold text-emerald-700">{viewingStaff.employment_status}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Gender / DOB</p>
                  <p className="font-semibold text-slate-900">
                    {[viewingStaff.gender, viewingStaff.dob].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Date of Joining</p>
                  <p className="font-semibold text-slate-900 tabular-nums">
                    {viewingStaff.date_of_joining || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Address</p>
                  <p className="font-semibold text-slate-900">{viewingStaff.address || '—'}</p>
                </div>
              </div>
              {viewingStaff.notes && (
                <div className="pt-2 border-t border-slate-100 text-xs text-slate-700">
                  <span className="font-semibold text-slate-500">Notes: </span>
                  {viewingStaff.notes}
                </div>
              )}
            </div>
          )}

          {/* Mobile Cards (< md) */}
          <div className="md:hidden space-y-3 no-print">
            {loading ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
                Loading non-teaching staff...
              </div>
            ) : filteredStaff.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                {staff.length === 0
                  ? 'No non-teaching staff records available. Click Add Non-Teaching Staff to create a new record.'
                  : 'No non-teaching staff match the current search or filter.'}
              </div>
            ) : (
              filteredStaff.map((s) => (
                <div
                  key={s.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-semibold text-blue-700">{s.staff_code}</p>
                      <p className="text-sm font-bold text-slate-900 truncate">{s.full_name}</p>
                      <p className="text-xs text-slate-600">
                        {s.designation}
                        {s.department ? ` · ${s.department}` : ''}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 shrink-0">
                      {s.employment_status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 space-y-0.5">
                    <p>Mobile: {s.contact_number || '—'}</p>
                    {s.email && <p className="break-all">Email: {s.email}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setViewingStaff(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditStaff(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    {confirmDeleteStaffId === s.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDeleteStaff(s.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteStaffId(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteStaffId(s.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop & Print Staff Table */}
          <div className="hidden md:block print:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 no-print">
              <span>
                Showing <strong className="tabular-nums">{filteredStaff.length}</strong> of{' '}
                <strong className="tabular-nums">{staff.length}</strong> non-teaching staff members
              </span>
              {(searchQuery || filterDesignation !== 'All' || filterStatus !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterDesignation('All');
                    setFilterStatus('All');
                  }}
                  className="text-blue-700 font-semibold hover:underline cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-bold uppercase text-slate-600">
                    <th className="py-3 px-3">Staff ID</th>
                    <th className="py-3 px-3">Staff Name</th>
                    <th className="py-3 px-3">Designation &amp; Dept</th>
                    <th className="py-3 px-3">Contact &amp; Email</th>
                    <th className="py-3 px-3">Joining Date</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right no-print">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        Loading non-teaching staff...
                      </td>
                    </tr>
                  ) : filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        {staff.length === 0
                          ? 'No non-teaching staff records available. Click Add Non-Teaching Staff to create a new record.'
                          : 'No non-teaching staff match the current search or filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold text-blue-800 whitespace-nowrap">
                          {s.staff_code}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          <div className="flex items-center gap-2.5">
                            {s.photo_url ? (
                              <img
                                src={s.photo_url}
                                alt={s.full_name}
                                className="w-7 h-7 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : null}
                            <span>{s.full_name}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          <p className="font-medium text-slate-900">{s.designation}</p>
                          {s.department && <p className="text-xs text-slate-500">{s.department}</p>}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          <p className="tabular-nums font-medium text-slate-800">
                            {s.contact_number || '—'}
                          </p>
                          {s.email && <p className="text-slate-500 break-all">{s.email}</p>}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                          {s.date_of_joining || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                          {s.employment_status}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingStaff(s)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                              title="View Staff Details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <PrintPdfButtons
                              reportType="non-teaching-staff"
                              params={{ staff_id: s.id }}
                              filename={`SBR_Staff_${s.staff_code}.pdf`}
                              pdfLabel="PDF"
                              printLabel="Print"
                              compact
                              onError={(text) => setMessage({ type: 'error', text })}
                            />
                            <button
                              type="button"
                              onClick={() => openEditStaff(s)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                              title="Edit Staff"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {confirmDeleteStaffId === s.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStaff(s.id)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-rose-600 text-white rounded cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteStaffId(null)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStaffId(s.id)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                title="Delete Staff"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== B. NON-TEACHING ATTENDANCE ==================== */}
      {subTab === 'attendance' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setAttMode('daily')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  attMode === 'daily' ? 'bg-blue-700 text-white' : 'text-slate-600'
                }`}
              >
                Daily Register
              </button>
              <button
                type="button"
                onClick={() => setAttMode('report')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  attMode === 'report' ? 'bg-blue-700 text-white' : 'text-slate-600'
                }`}
              >
                Monthly &amp; Staff-Wise Report
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {attMode === 'daily' ? (
                <input
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                />
              ) : (
                <>
                  <input
                    type="month"
                    value={attMonth}
                    onChange={(e) => setAttMonth(e.target.value)}
                    className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                  />
                  <select
                    value={attFilterStaffId}
                    onChange={(e) => setAttFilterStaffId(e.target.value)}
                    className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">All Staff Members</option>
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.staff_code})
                      </option>
                    ))}
                  </select>
                </>
              )}

              <PrintPdfButtons
                reportType="non-teaching-attendance"
                params={
                  attMode === 'daily'
                    ? { subtype: 'daily', date: attDate }
                    : {
                        subtype: attFilterStaffId ? 'individual' : 'monthly',
                        month: attMonth,
                        staff_id: attFilterStaffId || undefined,
                      }
                }
                filename={`SBR_NonTeaching_Attendance_${attMode === 'daily' ? attDate : attMonth}.pdf`}
                pdfLabel="Download PDF"
                printLabel="Print Register"
                onError={(text) => setMessage({ type: 'error', text })}
              />
            </div>
          </div>

          {attMode === 'daily' ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-bold uppercase text-slate-600">
                      <th className="py-3 px-3">Staff ID</th>
                      <th className="py-3 px-3">Staff Name</th>
                      <th className="py-3 px-3">Designation</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyEntries.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-500">
                          Add non-teaching staff members first to mark their daily attendance.
                        </td>
                      </tr>
                    ) : (
                      dailyEntries.map((entry, idx) => (
                        <tr key={entry.staff_id}>
                          <td className="py-2.5 px-3 font-mono text-xs text-blue-800">
                            {entry.staff_code}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            {entry.full_name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{entry.designation}</td>
                          <td className="py-2.5 px-3">
                            <div className="inline-flex flex-wrap gap-1 no-print">
                              {(['Present', 'Absent', 'Half Day', 'Leave'] as StaffAttendanceStatus[]).map(
                                (st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() =>
                                      setDailyEntries((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, status: st } : row
                                        )
                                      )
                                    }
                                    className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer border ${
                                      entry.status === st
                                        ? st === 'Present'
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : st === 'Absent'
                                          ? 'bg-rose-600 text-white border-rose-600'
                                          : st === 'Half Day'
                                          ? 'bg-amber-500 text-white border-amber-500'
                                          : 'bg-blue-700 text-white border-blue-700'
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                )
                              )}
                            </div>
                            <span className="print-only font-semibold">{entry.status}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={entry.remarks}
                              onChange={(e) =>
                                setDailyEntries((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, remarks: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="Optional note"
                              className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded no-print"
                            />
                            <span className="print-only">{entry.remarks || '—'}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {dailyEntries.length > 0 && (
                <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end no-print">
                  <button
                    type="button"
                    onClick={handleSaveDailyAttendance}
                    disabled={savingAtt}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingAtt ? 'Saving...' : `Save Attendance (${attDate})`}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm text-slate-900">
                  Staff-Wise Attendance Summary ({attMonth})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase text-slate-600">
                        <th className="py-2.5 px-3">Staff ID</th>
                        <th className="py-2.5 px-3">Name</th>
                        <th className="py-2.5 px-3">Designation</th>
                        <th className="py-2.5 px-3 text-center">Present</th>
                        <th className="py-2.5 px-3 text-center">Half Day</th>
                        <th className="py-2.5 px-3 text-center">Absent</th>
                        <th className="py-2.5 px-3 text-center">Leave</th>
                        <th className="py-2.5 px-3 text-center">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {attSummary.map((r) => (
                        <tr key={r.staff_id}>
                          <td className="py-2.5 px-3 font-mono text-xs text-blue-800">{r.staff_code}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{r.full_name}</td>
                          <td className="py-2.5 px-3 text-slate-600">{r.designation}</td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-emerald-700 font-semibold">
                            {r.present_days}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-amber-700 font-semibold">
                            {r.half_days}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-rose-700 font-semibold">
                            {r.absent_days}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-blue-700 font-semibold">
                            {r.leave_days}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums font-bold text-slate-900">
                            {r.percentage}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {attRecords.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm text-slate-900">
                    Date-Wise Entries ({attRecords.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase text-slate-600">
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Staff Name</th>
                          <th className="py-2 px-3">Designation</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {attRecords.map((rec) => (
                          <tr key={rec.id}>
                            <td className="py-2 px-3 tabular-nums text-slate-700">{rec.date}</td>
                            <td className="py-2 px-3 font-medium text-slate-900">{rec.full_name}</td>
                            <td className="py-2 px-3 text-slate-600">{rec.designation}</td>
                            <td className="py-2 px-3 font-semibold">{rec.status}</td>
                            <td className="py-2 px-3 text-slate-500">{rec.remarks || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== C. WORK ASSIGNED ==================== */}
      {subTab === 'work' && (
        <div className="space-y-5">
          {/* Assign Work Form */}
          <form
            onSubmit={handleAddWork}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print"
          >
            <h2 className="text-base font-bold text-slate-900">Assign New Duty / Work</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Staff Member *</label>
                <select
                  required
                  value={workStaffId}
                  onChange={(e) => setWorkStaffId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- Select Staff --</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.designation})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Work Assigned *</label>
                <input
                  type="text"
                  required
                  value={workDesc}
                  onChange={(e) => setWorkDesc(e.target.value)}
                  placeholder="Describe the assigned duty or task..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date Assigned *</label>
                <input
                  type="date"
                  required
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Deadline</label>
                <input
                  type="date"
                  value={workDeadline}
                  onChange={(e) => setWorkDeadline(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned By</label>
                <input
                  type="text"
                  value={workAssignedBy}
                  onChange={(e) => setWorkAssignedBy(e.target.value)}
                  placeholder="Defaults to your name"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Work Status</label>
                <select
                  value={workStatus}
                  onChange={(e) => setWorkStatus(e.target.value as WorkStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Pending">Pending</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={workRemarks}
                  onChange={(e) => setWorkRemarks(e.target.value)}
                  placeholder="Optional instructions or notes"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingWork || staff.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{savingWork ? 'Assigning...' : 'Assign Work'}</span>
            </button>
          </form>

          {/* Filter + Print/PDF */}
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <select
              value={workStatusFilter}
              onChange={(e) => setWorkStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="All">All Work Statuses</option>
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
            </select>

            <PrintPdfButtons
              reportType="work-assigned"
              params={{ status: workStatusFilter !== 'All' ? workStatusFilter : undefined }}
              filename="SBR_Work_Assigned_Report.pdf"
              pdfLabel="Download Work Report PDF"
              printLabel="Print Work Report"
              onError={(text) => setMessage({ type: 'error', text })}
            />
          </div>

          {/* Assignments Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-bold uppercase text-slate-600">
                    <th className="py-3 px-3">Staff Name</th>
                    <th className="py-3 px-3">Work Assigned</th>
                    <th className="py-3 px-3">Date Assigned</th>
                    <th className="py-3 px-3">Deadline</th>
                    <th className="py-3 px-3">Assigned By</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Remarks</th>
                    <th className="py-3 px-3 text-right no-print">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assignments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No work assignments recorded yet.
                      </td>
                    </tr>
                  ) : (
                    assignments.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {w.staff_name}
                          <p className="text-[11px] font-normal text-slate-500">{w.staff_designation}</p>
                        </td>
                        <td className="py-2.5 px-3 text-slate-800">{w.work_assigned}</td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                          {w.date_assigned}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                          {w.deadline || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {w.assigned_by || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <select
                            value={w.work_status}
                            onChange={(e) =>
                              handleUpdateWorkStatus(w.id, e.target.value as WorkStatus)
                            }
                            className="px-2 py-1 text-xs font-semibold border border-slate-300 rounded bg-white no-print"
                          >
                            <option value="Pending">Pending</option>
                            <option value="In Progress">In Progress</option>
                            <option value="Completed">Completed</option>
                          </select>
                          <span className="print-only font-semibold">{w.work_status}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-500">{w.remarks || '—'}</td>
                        <td className="py-2.5 px-3 text-right no-print">
                          <button
                            type="button"
                            onClick={() => handleDeleteWork(w.id)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                            title="Delete assignment"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
