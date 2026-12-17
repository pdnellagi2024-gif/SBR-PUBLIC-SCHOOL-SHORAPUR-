import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit2,
  Eye,
  FilePlus2,
  History,
  Printer,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, buildLeavePdfUrl, downloadAuthenticatedFile } from '../../lib/api';
import type {
  AuthUser,
  DesignationRecord,
  LeavePolicyRecord,
  StaffDirectoryOption,
  StaffLeaveAuditRecord,
  StaffLeaveDashboard,
  StaffLeaveRecord,
  StaffLeaveStatus,
} from '../../types/school';
import { PrintOfficialLetterhead } from '../PrintToolbar';

const LEAVE_TYPES = [
  'Casual Leave (CL)',
  'Sick Leave (SL)',
  'Earned Leave (EL)',
  'Medical Leave',
  'Maternity Leave',
  'Emergency Leave',
  'Unpaid Leave (LWP)',
  'Other',
];

function computeInclusiveDays(fromDate: string, toDate: string): number {
  if (!fromDate || !toDate) return 0;
  const f = new Date(`${fromDate}T00:00:00Z`);
  const t = new Date(`${toDate}T00:00:00Z`);
  if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return 0;
  const diff = t.getTime() - f.getTime();
  if (diff < 0) return 0;
  return Math.floor(diff / 86400000) + 1;
}

function statusTextClass(status: StaffLeaveStatus): string {
  if (status === 'Approved') return 'text-emerald-700 font-bold';
  if (status === 'Rejected') return 'text-rose-700 font-bold';
  if (status === 'Cancelled') return 'text-slate-500 font-semibold';
  return 'text-amber-700 font-bold';
}

export function StaffLeaveModule({ user }: { user: AuthUser }) {
  const isAdmin = user.role === 'admin';
  const [subTab, setSubTab] = useState<
    'dashboard' | 'apply' | 'approvals' | 'register' | 'history' | 'policies'
  >('dashboard');

  const [dashboard, setDashboard] = useState<StaffLeaveDashboard | null>(null);
  const [staffDir, setStaffDir] = useState<StaffDirectoryOption[]>([]);
  const [designations, setDesignations] = useState<DesignationRecord[]>([]);
  const [leaves, setLeaves] = useState<StaffLeaveRecord[]>([]);
  const [policies, setPolicies] = useState<LeavePolicyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // Apply form state
  const todayStr = new Date().toISOString().slice(0, 10);
  const [selectedStaffKey, setSelectedStaffKey] = useState('');
  const [departmentInput, setDepartmentInput] = useState('');
  const [leaveType, setLeaveType] = useState(LEAVE_TYPES[0]);
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [reason, setReason] = useState('');
  const [applicationDate, setApplicationDate] = useState(todayStr);
  const [docFilename, setDocFilename] = useState('');
  const [docOriginalName, setDocOriginalName] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Register filters
  const [regSearch, setRegSearch] = useState('');
  const [regDesignation, setRegDesignation] = useState('All');
  const [regStaffType, setRegStaffType] = useState('All');
  const [regLeaveType, setRegLeaveType] = useState('All');
  const [regStatus, setRegStatus] = useState('All');
  const [regMonth, setRegMonth] = useState('');
  const [regYear, setRegYear] = useState(new Date().getFullYear().toString());
  const [regReportType, setRegReportType] = useState<
    'register' | 'daily' | 'monthly' | 'yearly' | 'approved' | 'pending' | 'rejected' | 'teaching' | 'non-teaching'
  >('register');
  const [regDailyDate, setRegDailyDate] = useState(todayStr);

  // Detail / Approval / Correction drawer
  const [detailLeave, setDetailLeave] = useState<StaffLeaveRecord | null>(null);
  const [detailAudit, setDetailAudit] = useState<StaffLeaveAuditRecord[]>([]);
  const [approvalRemarks, setApprovalRemarks] = useState('');
  const [approvalDate, setApprovalDate] = useState(todayStr);
  const [processingDecision, setProcessingDecision] = useState(false);

  // Admin correction form inside detail modal
  const [editingLeave, setEditingLeave] = useState(false);
  const [editForm, setEditForm] = useState({
    leave_type: LEAVE_TYPES[0],
    from_date: '',
    to_date: '',
    reason: '',
    status: 'Pending' as StaffLeaveStatus,
    approval_remarks: '',
    audit_note: '',
  });

  // Staff Leave History tab
  const [historyStaffKey, setHistoryStaffKey] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyData, setHistoryData] = useState<{
    staff: StaffDirectoryOption;
    summary: {
      total_applications: number;
      approved_leaves: number;
      approved_days: number;
      rejected_leaves: number;
      pending_leaves: number;
      cancelled_leaves: number;
    };
    leaves: StaffLeaveRecord[];
  } | null>(null);

  // Policy form (admin)
  const [policyType, setPolicyType] = useState(LEAVE_TYPES[0]);
  const [policyMaxDays, setPolicyMaxDays] = useState('');
  const [policyReqDoc, setPolicyReqDoc] = useState(false);
  const [policyNotes, setPolicyNotes] = useState('');

  const computedDays = useMemo(() => computeInclusiveDays(fromDate, toDate), [fromDate, toDate]);

  const selectedStaffOption = useMemo(
    () => staffDir.find((s) => `${s.staff_type}:${s.staff_id}` === selectedStaffKey) || null,
    [staffDir, selectedStaffKey]
  );

  useEffect(() => {
    if (selectedStaffOption) {
      setDepartmentInput(selectedStaffOption.department || '');
    }
  }, [selectedStaffOption]);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, dirRes, desRes, polRes] = await Promise.all([
        apiRequest<StaffLeaveDashboard>('/api/staff-leaves/dashboard'),
        apiRequest<{ staff: StaffDirectoryOption[] }>('/api/staff-leaves/staff-directory'),
        apiRequest<{ designations: DesignationRecord[] }>('/api/designations'),
        apiRequest<{ policies: LeavePolicyRecord[] }>('/api/leave-policies'),
      ]);
      setDashboard(dashRes);
      setStaffDir(dirRes.staff);
      setDesignations(desRes.designations);
      setPolicies(polRes.policies);

      if (dirRes.staff.length > 0) {
        const defaultKey = `${dirRes.staff[0].staff_type}:${dirRes.staff[0].staff_id}`;
        setSelectedStaffKey((prev) => prev || defaultKey);
        setHistoryStaffKey((prev) => prev || defaultKey);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Staff Leave Management data.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLeaves = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (subTab === 'register') {
        if (regSearch.trim()) params.set('search', regSearch.trim());
        if (regDesignation !== 'All') params.set('designation', regDesignation);
        if (regStaffType !== 'All') params.set('staff_type', regStaffType);
        if (regLeaveType !== 'All') params.set('leave_type', regLeaveType);
        if (regStatus !== 'All') params.set('status', regStatus);
        if (regMonth) params.set('month', regMonth);
        else if (regYear && /^\d{4}$/.test(regYear)) params.set('year', regYear);
      }
      const res = await apiRequest<{ leaves: StaffLeaveRecord[] }>(
        `/api/staff-leaves${params.toString() ? `?${params.toString()}` : ''}`
      );
      setLeaves(res.leaves);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load leave records.',
      });
    }
  }, [subTab, regSearch, regDesignation, regStaffType, regLeaveType, regStatus, regMonth, regYear]);

  const loadHistory = useCallback(async () => {
    if (!historyStaffKey) return;
    const [stType, stId] = historyStaffKey.split(':');
    if (!stType || !stId) return;
    try {
      const res = await apiRequest<{
        staff: StaffDirectoryOption;
        summary: {
          total_applications: number;
          approved_leaves: number;
          approved_days: number;
          rejected_leaves: number;
          pending_leaves: number;
          cancelled_leaves: number;
        };
        leaves: StaffLeaveRecord[];
      }>(`/api/staff-leaves/history/${stType}/${stId}`);
      setHistoryData(res);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load staff leave history.',
      });
    }
  }, [historyStaffKey]);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  useEffect(() => {
    if (subTab === 'history') {
      loadHistory();
    }
  }, [subTab, loadHistory]);

  const triggerPdfDownload = async (key: string, docType: string, params: Record<string, string | number | undefined>, filename: string) => {
    setDownloadingKey(key);
    setFeedback(null);
    try {
      const url = buildLeavePdfUrl(docType, params);
      await downloadAuthenticatedFile(url, filename);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate PDF document.',
      });
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleUploadSupportingDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('document', file);
      const res = await apiRequest<{ filename: string; originalName: string }>(
        '/api/staff-leaves/upload-doc',
        { method: 'POST', formData: fd }
      );
      setDocFilename(res.filename);
      setDocOriginalName(res.originalName);
      setFeedback({ type: 'success', text: `Document attached: ${res.originalName}` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to upload supporting document.',
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaffOption) {
      setFeedback({ type: 'error', text: 'Please select a staff member.' });
      return;
    }
    if (computedDays <= 0) {
      setFeedback({ type: 'error', text: 'Leave To Date must be on or after Leave From Date.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest('/api/staff-leaves', {
        method: 'POST',
        body: {
          staff_type: selectedStaffOption.staff_type,
          staff_id: selectedStaffOption.staff_id,
          department: departmentInput.trim() || selectedStaffOption.department,
          leave_type: leaveType,
          from_date: fromDate,
          to_date: toDate,
          reason: reason.trim(),
          application_date: applicationDate,
          supporting_doc_filename: docFilename,
          supporting_doc_original_name: docOriginalName,
        },
      });
      setReason('');
      setDocFilename('');
      setDocOriginalName('');
      setFeedback({
        type: 'success',
        text: 'Staff leave application submitted successfully (Status: Pending Principal Review).',
      });
      loadCore();
      loadLeaves();
      setSubTab(isAdmin ? 'approvals' : 'history');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit leave application.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openLeaveDetails = async (leaveId: number) => {
    setFeedback(null);
    setEditingLeave(false);
    try {
      const res = await apiRequest<{ leave: StaffLeaveRecord; audit: StaffLeaveAuditRecord[] }>(
        `/api/staff-leaves/${leaveId}`
      );
      setDetailLeave(res.leave);
      setDetailAudit(res.audit);
      setApprovalRemarks(res.leave.approval_remarks || '');
      setApprovalDate(res.leave.approval_date || todayStr);
      setEditForm({
        leave_type: res.leave.leave_type,
        from_date: res.leave.from_date,
        to_date: res.leave.to_date,
        reason: res.leave.reason,
        status: res.leave.status,
        approval_remarks: res.leave.approval_remarks || '',
        audit_note: '',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load leave application details.',
      });
    }
  };

  const handleDecision = async (decision: 'Approved' | 'Rejected') => {
    if (!detailLeave) return;
    setProcessingDecision(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/staff-leaves/${detailLeave.id}/decision`, {
        method: 'POST',
        body: {
          decision,
          approval_remarks: approvalRemarks.trim(),
          approval_date: approvalDate,
        },
      });
      setFeedback({
        type: 'success',
        text: `Leave application #${detailLeave.id} for ${detailLeave.staff_name} marked as ${decision}.`,
      });
      await openLeaveDetails(detailLeave.id);
      loadCore();
      loadLeaves();
      if (subTab === 'history') loadHistory();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to record decision.',
      });
    } finally {
      setProcessingDecision(false);
    }
  };

  const handleSaveCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailLeave) return;
    setProcessingDecision(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/staff-leaves/${detailLeave.id}`, {
        method: 'PUT',
        body: editForm,
      });
      setEditingLeave(false);
      setFeedback({
        type: 'success',
        text: 'Leave record corrected and recorded in the audit trail.',
      });
      await openLeaveDetails(detailLeave.id);
      loadCore();
      loadLeaves();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update leave record.',
      });
    } finally {
      setProcessingDecision(false);
    }
  };

  const handleCancelOwnLeave = async (leaveId: number) => {
    try {
      await apiRequest(`/api/staff-leaves/${leaveId}`, {
        method: 'PUT',
        body: { status: 'Cancelled' },
      });
      setFeedback({ type: 'success', text: 'Pending leave application cancelled.' });
      loadCore();
      loadLeaves();
      if (subTab === 'history') loadHistory();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel application.',
      });
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiRequest<{ policies: LeavePolicyRecord[] }>('/api/leave-policies', {
        method: 'POST',
        body: {
          leave_type: policyType,
          max_days_per_year: policyMaxDays.trim() === '' ? null : Number(policyMaxDays),
          requires_document: policyReqDoc,
          notes: policyNotes.trim(),
        },
      });
      setPolicies(res.policies);
      setPolicyMaxDays('');
      setPolicyNotes('');
      setPolicyReqDoc(false);
      setFeedback({ type: 'success', text: `Leave policy saved for ${policyType}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save leave policy.',
      });
    }
  };

  const handleDeletePolicy = async (id: number) => {
    try {
      await apiRequest(`/api/leave-policies/${id}`, { method: 'DELETE' });
      setPolicies((prev) => prev.filter((p) => p.id !== id));
      setFeedback({ type: 'success', text: 'Leave policy removed.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete policy.',
      });
    }
  };

  const pendingLeaves = useMemo(() => leaves.filter((l) => l.status === 'Pending'), [leaves]);
  const filteredHistoryStaff = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return staffDir;
    return staffDir.filter(
      (s) =>
        s.staff_name.toLowerCase().includes(q) ||
        s.staff_code.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q)
    );
  }, [staffDir, historySearch]);

  const registerPdfParams = useMemo(() => {
    const p: Record<string, string | undefined> = {};
    if (regDesignation !== 'All') p.designation = regDesignation;
    if (regStaffType !== 'All') p.staff_type = regStaffType;
    if (regLeaveType !== 'All') p.leave_type = regLeaveType;
    if (regStatus !== 'All') p.status = regStatus;
    if (regReportType === 'daily') p.date = regDailyDate;
    else if (regReportType === 'monthly') p.month = regMonth || todayStr.slice(0, 7);
    else if (regReportType === 'yearly') p.year = regYear || todayStr.slice(0, 4);
    else {
      if (regMonth) p.month = regMonth;
      else if (regYear) p.year = regYear;
    }
    return p;
  }, [regDesignation, regStaffType, regLeaveType, regStatus, regReportType, regDailyDate, regMonth, regYear, todayStr]);

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title="Staff Leave Management Report"
        subtitle="Sharnbasva Residential Public School, Shorapur · Official Staff Leave Record"
      />

      {/* Module Header & Sub-Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Staff Leave Management</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {isAdmin
              ? 'Manage teaching and non-teaching staff leave applications, Principal approvals, register, and official PDF orders'
              : 'Submit personal leave applications, track approval status, and download your official leave history'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(
            [
              { id: 'dashboard', label: 'Dashboard' },
              { id: 'apply', label: 'Apply Leave' },
              ...(isAdmin
                ? ([
                    { id: 'approvals', label: `Approvals (${pendingLeaves.length})` },
                    { id: 'register', label: 'Register & Reports' },
                  ] as const)
                : ([] as const)),
              { id: 'history', label: isAdmin ? 'Staff History' : 'My Leave History' },
              { id: 'policies', label: 'Leave Policies' },
            ] as Array<{
              id: 'dashboard' | 'apply' | 'approvals' | 'register' | 'history' | 'policies';
              label: string;
            }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubTab(t.id);
                setFeedback(null);
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                subTab === t.id ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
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

      {/* ==================== 1. DASHBOARD ==================== */}
      {subTab === 'dashboard' && (
        <div className="space-y-6">
          {loading || !dashboard ? (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Total Staff Members</p>
                  <p className="mt-1.5 text-2xl font-bold text-blue-900 tabular-nums">
                    {dashboard.totalStaff}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {isAdmin
                      ? `${dashboard.totalTeachers ?? 0} Teaching · ${dashboard.totalNonTeaching ?? 0} Non-Teaching`
                      : 'Linked faculty profile'}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Staff on Leave Today</p>
                  <p className="mt-1.5 text-2xl font-bold text-indigo-700 tabular-nums">
                    {dashboard.staffOnLeaveTodayCount}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Approved leave active today</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Pending Applications</p>
                  <p className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">
                    {dashboard.pendingApplications}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Awaiting Principal review</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Approved This Month</p>
                  <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
                    {dashboard.approvedLeavesThisMonth}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Current calendar month</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Rejected Applications</p>
                  <p className="mt-1.5 text-2xl font-bold text-rose-700 tabular-nums">
                    {dashboard.rejectedApplications}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Total declined requests</p>
                </div>
              </div>

              {/* Staff Currently on Approved Leave */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarCheck2 className="w-4 h-4 text-blue-700" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Staff Currently on Approved Leave ({todayStr})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => setSubTab('apply')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>New Leave Application</span>
                    </button>
                  </div>
                </div>

                {dashboard.staffOnLeaveToday.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No staff members are currently on approved leave today.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-5 py-3">Staff ID & Name</th>
                          <th className="px-5 py-3">Designation & Dept</th>
                          <th className="px-5 py-3">Leave Type</th>
                          <th className="px-5 py-3">Dates & Days</th>
                          <th className="px-5 py-3 text-right no-print">Order</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dashboard.staffOnLeaveToday.map((lv) => (
                          <tr key={lv.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3">
                              <p className="font-semibold text-slate-900">{lv.staff_name}</p>
                              <p className="text-xs font-mono text-slate-500">{lv.staff_code}</p>
                            </td>
                            <td className="px-5 py-3">
                              <p className="text-slate-800">{lv.designation}</p>
                              <p className="text-xs text-slate-500">{lv.department}</p>
                            </td>
                            <td className="px-5 py-3 text-slate-700">{lv.leave_type}</td>
                            <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums">
                              {lv.from_date} to {lv.to_date} ({lv.total_days}d)
                            </td>
                            <td className="px-5 py-3 text-right no-print">
                              <button
                                type="button"
                                onClick={() =>
                                  triggerPdfDownload(
                                    `order-${lv.id}`,
                                    'order',
                                    { leave_id: lv.id },
                                    `SBR_Approved_Leave_Order_${lv.staff_code}_${lv.id}.pdf`
                                  )
                                }
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Leave Order PDF</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 2. APPLY FOR LEAVE ==================== */}
      {subTab === 'apply' && (
        <form
          onSubmit={handleSubmitLeave}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 no-print"
        >
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-base font-bold text-slate-900">Staff Leave Application Form</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Connected directly to school staff directory. Leave duration is calculated automatically and overlapping dates are blocked.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Staff Member (Auto-links Staff ID & Designation)
              </label>
              <select
                required
                disabled={!isAdmin}
                value={selectedStaffKey}
                onChange={(e) => setSelectedStaffKey(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50"
              >
                {staffDir.map((s) => (
                  <option key={`${s.staff_type}:${s.staff_id}`} value={`${s.staff_type}:${s.staff_id}`}>
                    [{s.staff_code}] {s.staff_name} — {s.designation} ({s.staff_type === 'teaching' ? 'Teaching' : 'Non-Teaching'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Staff ID</label>
              <input
                type="text"
                readOnly
                value={selectedStaffOption?.staff_code || '—'}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Designation</label>
              <input
                type="text"
                readOnly
                value={selectedStaffOption?.designation || '—'}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Department</label>
              <input
                type="text"
                value={departmentInput}
                onChange={(e) => setDepartmentInput(e.target.value)}
                placeholder="e.g. Primary School / High School / Office"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Leave Type</label>
              <select
                required
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {LEAVE_TYPES.map((lt) => (
                  <option key={lt} value={lt}>
                    {lt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Application Date</label>
              <input
                type="date"
                required
                value={applicationDate}
                onChange={(e) => setApplicationDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Leave From Date</label>
              <input
                type="date"
                required
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Leave To Date</label>
              <input
                type="date"
                required
                min={fromDate}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Total Leave Days (Auto-Calculated)
              </label>
              <div className="px-3.5 py-2 text-sm font-bold text-blue-900 bg-blue-50 border border-blue-200 rounded-lg tabular-nums">
                {computedDays > 0 ? `${computedDays} Day${computedDays === 1 ? '' : 's'}` : 'Invalid date range'}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Reason for Leave</label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="State the reason for requesting leave..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingDoc ? 'Uploading...' : 'Attach Supporting Document (Optional)'}</span>
                <input
                  type="file"
                  accept=".pdf,image/jpeg,image/png,image/webp"
                  onChange={handleUploadSupportingDoc}
                  className="hidden"
                />
              </label>
              {docOriginalName && (
                <span className="text-xs text-emerald-700 font-medium">
                  Attached: {docOriginalName}
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || computedDays <= 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>{submitting ? 'Submitting...' : 'Submit Leave Application'}</span>
            </button>
          </div>
        </form>
      )}

      {/* ==================== 3. APPROVALS & PENDING (ADMIN) ==================== */}
      {subTab === 'approvals' && isAdmin && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Leave Applications Queue ({leaves.length} total · {pendingLeaves.length} pending)
                </h3>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() =>
                    triggerPdfDownload('pending-pdf', 'pending', {}, `SBR_Pending_Leave_Applications_${todayStr}.pdf`)
                  }
                  disabled={downloadingKey === 'pending-pdf'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Pending Leaves PDF</span>
                </button>
              </div>
            </div>

            {leaves.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No staff leave applications have been submitted yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Staff</th>
                      <th className="px-4 py-3">Leave Type</th>
                      <th className="px-4 py-3">Dates & Days</th>
                      <th className="px-4 py-3">Applied</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right no-print">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaves.map((lv) => (
                      <tr key={lv.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{lv.staff_name}</p>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono">{lv.staff_code}</span> · {lv.designation}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{lv.leave_type}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {lv.from_date} → {lv.to_date} ({lv.total_days}d)
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                          {lv.application_date}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className={statusTextClass(lv.status)}>{lv.status}</span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap no-print space-x-2">
                          <button
                            type="button"
                            onClick={() => openLeaveDetails(lv.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{lv.status === 'Pending' ? 'Review / Decide' : 'Details'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              triggerPdfDownload(
                                `app-${lv.id}`,
                                lv.status === 'Approved' ? 'order' : 'application',
                                { leave_id: lv.id },
                                `SBR_${lv.status === 'Approved' ? 'Leave_Order' : 'Leave_Application'}_${lv.staff_code}_${lv.id}.pdf`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{lv.status === 'Approved' ? 'Order PDF' : 'App PDF'}</span>
                          </button>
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

      {/* ==================== 4. LEAVE REGISTER & REPORTS (ADMIN) ==================== */}
      {subTab === 'register' && isAdmin && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  placeholder="Search staff name, ID, reason..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <select
                value={regStaffType}
                onChange={(e) => setRegStaffType(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All Staff Categories</option>
                <option value="teaching">Teaching Staff</option>
                <option value="non_teaching">Non-Teaching Staff</option>
              </select>
              <select
                value={regDesignation}
                onChange={(e) => setRegDesignation(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All Designations</option>
                {designations.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                value={regLeaveType}
                onChange={(e) => setRegLeaveType(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All Leave Types</option>
                {LEAVE_TYPES.map((lt) => (
                  <option key={lt} value={lt}>
                    {lt}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                value={regStatus}
                onChange={(e) => setRegStatus(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All Approval Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
                <option value="Cancelled">Cancelled</option>
              </select>
              <input
                type="month"
                value={regMonth}
                onChange={(e) => setRegMonth(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
              />
              <input
                type="text"
                maxLength={4}
                value={regYear}
                onChange={(e) => setRegYear(e.target.value.replace(/\D/g, ''))}
                placeholder="Year (e.g. 2026)"
                className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  setRegSearch('');
                  setRegDesignation('All');
                  setRegStaffType('All');
                  setRegLeaveType('All');
                  setRegStatus('All');
                  setRegMonth('');
                  setRegYear('');
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Clear Filters
              </button>
            </div>

            {/* Report PDF Export Strip */}
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-3">
              <select
                value={regReportType}
                onChange={(e) => setRegReportType(e.target.value as typeof regReportType)}
                className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg"
              >
                <option value="register">Complete Staff Leave Register</option>
                <option value="daily">Daily Staff Leave Report</option>
                <option value="monthly">Monthly Staff Leave Report</option>
                <option value="yearly">Yearly Staff Leave Report</option>
                <option value="approved">Approved Leave Register</option>
                <option value="pending">Pending Leave Applications</option>
                <option value="rejected">Rejected Leave Applications</option>
                <option value="teaching">Teaching Staff Leave Report</option>
                <option value="non-teaching">Non-Teaching Staff Leave Report</option>
              </select>
              {regReportType === 'daily' && (
                <input
                  type="date"
                  value={regDailyDate}
                  onChange={(e) => setRegDailyDate(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg tabular-nums"
                />
              )}
              <button
                type="button"
                disabled={downloadingKey === 'register-pdf'}
                onClick={() =>
                  triggerPdfDownload(
                    'register-pdf',
                    regReportType,
                    registerPdfParams,
                    `SBR_Staff_Leave_${regReportType}_${todayStr}.pdf`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingKey === 'register-pdf' ? 'Generating PDF...' : 'Download Report PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Register</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4 text-blue-700" />
                <span>Central Staff Leave Register</span>
              </span>
              <span className="text-slate-500 tabular-nums">{leaves.length} Record(s)</span>
            </div>
            {leaves.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No leave records match the current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Staff ID & Name</th>
                      <th className="px-4 py-3">Designation</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Leave Type</th>
                      <th className="px-4 py-3">Period</th>
                      <th className="px-4 py-3 text-center">Days</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right no-print">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaves.map((lv) => (
                      <tr key={lv.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{lv.staff_name}</p>
                          <p className="text-xs font-mono text-slate-500">{lv.staff_code}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{lv.designation}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {lv.staff_type === 'teaching' ? 'Teaching' : 'Non-Teaching'}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{lv.leave_type}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {lv.from_date} to {lv.to_date}
                        </td>
                        <td className="px-4 py-3 text-center font-mono font-semibold tabular-nums">
                          {lv.total_days}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className={statusTextClass(lv.status)}>{lv.status}</span>
                        </td>
                        <td className="px-4 py-3 text-right no-print">
                          <button
                            type="button"
                            onClick={() => openLeaveDetails(lv.id)}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            View
                          </button>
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

      {/* ==================== 5. INDIVIDUAL STAFF LEAVE HISTORY ==================== */}
      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3 no-print">
            {isAdmin && (
              <>
                <div className="relative min-w-[200px] flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Filter staff list by name or ID..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <select
                  value={historyStaffKey}
                  onChange={(e) => setHistoryStaffKey(e.target.value)}
                  className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg min-w-[260px]"
                >
                  {filteredHistoryStaff.map((s) => (
                    <option key={`${s.staff_type}:${s.staff_id}`} value={`${s.staff_type}:${s.staff_id}`}>
                      [{s.staff_code}] {s.staff_name} ({s.designation})
                    </option>
                  ))}
                </select>
              </>
            )}

            {historyData && (
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={downloadingKey === 'history-pdf'}
                  onClick={() =>
                    triggerPdfDownload(
                      'history-pdf',
                      'history',
                      {
                        staff_type: historyData.staff.staff_type,
                        staff_id: historyData.staff.staff_id,
                      },
                      `SBR_Leave_History_${historyData.staff.staff_code}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingKey === 'history-pdf' ? 'Generating...' : 'Download Statement PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>
            )}
          </div>

          {historyData && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Total Leave Applications</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {historyData.summary.total_applications}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Approved Leaves</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                    {historyData.summary.approved_leaves}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {historyData.summary.approved_days} approved day(s)
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Pending Leaves</p>
                  <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                    {historyData.summary.pending_leaves}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Rejected Leaves</p>
                  <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
                    {historyData.summary.rejected_leaves}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {historyData.staff.staff_name} ({historyData.staff.staff_code})
                    </p>
                    <p className="text-xs text-slate-500">
                      {historyData.staff.designation} · {historyData.staff.department}
                    </p>
                  </div>
                  <History className="w-4 h-4 text-blue-700" />
                </div>
                {historyData.leaves.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No leave applications recorded for this staff member.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3">Leave Type</th>
                          <th className="px-4 py-3">Dates</th>
                          <th className="px-4 py-3 text-center">Days</th>
                          <th className="px-4 py-3">Reason</th>
                          <th className="px-4 py-3">Status & Remarks</th>
                          <th className="px-4 py-3 text-right no-print">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {historyData.leaves.map((lv) => (
                          <tr key={lv.id}>
                            <td className="px-4 py-3 font-medium text-slate-900">{lv.leave_type}</td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                              {lv.from_date} to {lv.to_date}
                            </td>
                            <td className="px-4 py-3 text-center font-mono font-semibold tabular-nums">
                              {lv.total_days}
                            </td>
                            <td className="px-4 py-3 text-slate-700 max-w-xs">{lv.reason}</td>
                            <td className="px-4 py-3 text-xs">
                              <span className={statusTextClass(lv.status)}>{lv.status}</span>
                              {lv.approval_remarks && (
                                <p className="text-slate-500 mt-0.5">{lv.approval_remarks}</p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap no-print space-x-2">
                              <button
                                type="button"
                                onClick={() =>
                                  triggerPdfDownload(
                                    `hist-doc-${lv.id}`,
                                    lv.status === 'Approved' ? 'order' : 'application',
                                    { leave_id: lv.id },
                                    `SBR_${lv.status === 'Approved' ? 'Leave_Order' : 'Leave_Application'}_${lv.staff_code}_${lv.id}.pdf`
                                  )
                                }
                                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                              >
                                {lv.status === 'Approved' ? 'Order PDF' : 'App PDF'}
                              </button>
                              {!isAdmin && lv.status === 'Pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleCancelOwnLeave(lv.id)}
                                  className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                                >
                                  Cancel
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
            </>
          )}
        </div>
      )}

      {/* ==================== 6. LEAVE POLICIES (CONFIGURABLE, NO INVENTED BALANCES) ==================== */}
      {subTab === 'policies' && (
        <div className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={handleSavePolicy}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print"
            >
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-blue-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Configure School Leave Policy (Principal / Administrator)
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Leave Type</label>
                  <select
                    value={policyType}
                    onChange={(e) => setPolicyType(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {LEAVE_TYPES.map((lt) => (
                      <option key={lt} value={lt}>
                        {lt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Annual Limit (Days, optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={policyMaxDays}
                    onChange={(e) => setPolicyMaxDays(e.target.value)}
                    placeholder="Leave blank if open"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Policy Guidelines / Notes
                  </label>
                  <input
                    type="text"
                    value={policyNotes}
                    onChange={(e) => setPolicyNotes(e.target.value)}
                    placeholder="e.g. Medical certificate required for leave exceeding 2 days"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyReqDoc}
                    onChange={(e) => setPolicyReqDoc(e.target.checked)}
                  />
                  <span>Supporting document recommended / required</span>
                </label>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Save Policy
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Active School Leave Policies</h3>
              <p className="text-xs text-slate-500">
                Leave entitlements are never auto-invented; only official policies configured by the Principal are displayed below.
              </p>
            </div>
            {policies.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No annual leave limits or policies have been configured by the administrator yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Leave Type</th>
                      <th className="px-5 py-3">Annual Limit</th>
                      <th className="px-5 py-3">Supporting Doc</th>
                      <th className="px-5 py-3">Policy Notes</th>
                      {isAdmin && <th className="px-5 py-3 text-right no-print">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {policies.map((p) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3 font-semibold text-slate-900">{p.leave_type}</td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums">
                          {p.max_days_per_year !== null ? `${p.max_days_per_year} days/year` : 'Not capped'}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-600">
                          {p.requires_document ? 'Required' : 'Optional'}
                        </td>
                        <td className="px-5 py-3 text-slate-600">{p.notes || '—'}</td>
                        {isAdmin && (
                          <td className="px-5 py-3 text-right no-print">
                            <button
                              type="button"
                              onClick={() => handleDeletePolicy(p.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== APPLICATION DETAIL / APPROVAL / AUDIT MODAL ==================== */}
      {detailLeave && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          onClick={() => setDetailLeave(null)}
        >
          <div
            className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Leave Application #{detailLeave.id} — {detailLeave.staff_name}
                </h3>
                <p className="text-xs text-slate-500">
                  {detailLeave.staff_code} · {detailLeave.designation} · {detailLeave.department}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailLeave(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500 block">Leave Type</span>
                  <span className="font-bold text-slate-900">{detailLeave.leave_type}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Period</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {detailLeave.from_date} → {detailLeave.to_date}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Total Days</span>
                  <span className="font-bold text-blue-900 tabular-nums">{detailLeave.total_days} Day(s)</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Applied On</span>
                  <span className="font-mono text-slate-800">{detailLeave.application_date}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Current Status</span>
                  <span className={statusTextClass(detailLeave.status)}>{detailLeave.status}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Supporting Document</span>
                  {detailLeave.supporting_doc_filename ? (
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedFile(
                          `/api/files/leave-docs/${detailLeave.supporting_doc_filename}`,
                          detailLeave.supporting_doc_original_name || detailLeave.supporting_doc_filename
                        )
                      }
                      className="text-blue-700 font-semibold hover:underline cursor-pointer"
                    >
                      Download ({detailLeave.supporting_doc_original_name})
                    </button>
                  ) : (
                    <span className="text-slate-500">None</span>
                  )}
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <span className="text-slate-500 block">Reason</span>
                  <p className="text-sm text-slate-900 mt-0.5">{detailLeave.reason}</p>
                </div>
              </div>

              {/* PDF Export buttons for this leave */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    triggerPdfDownload(
                      `modal-app-${detailLeave.id}`,
                      'application',
                      { leave_id: detailLeave.id },
                      `SBR_Leave_Application_${detailLeave.staff_code}_${detailLeave.id}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Application PDF</span>
                </button>
                {detailLeave.status === 'Approved' && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerPdfDownload(
                        `modal-order-${detailLeave.id}`,
                        'order',
                        { leave_id: detailLeave.id },
                        `SBR_Approved_Leave_Order_${detailLeave.staff_code}_${detailLeave.id}.pdf`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Approved Leave Order PDF</span>
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingLeave((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg ml-auto cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>{editingLeave ? 'Cancel Correction' : 'Correct Record (Audit Logged)'}</span>
                  </button>
                )}
              </div>

              {/* Principal Approval Panel */}
              {isAdmin && !editingLeave && (
                <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
                  <p className="text-xs font-bold text-slate-800">Principal / Administrator Decision</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Approval / Decision Date
                      </label>
                      <input
                        type="date"
                        value={approvalDate}
                        onChange={(e) => setApprovalDate(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Approval / Rejection Remarks
                      </label>
                      <input
                        type="text"
                        value={approvalRemarks}
                        onChange={(e) => setApprovalRemarks(e.target.value)}
                        placeholder="Add official Principal remarks..."
                        className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={processingDecision}
                      onClick={() => handleDecision('Approved')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve Leave</span>
                    </button>
                    <button
                      type="button"
                      disabled={processingDecision}
                      onClick={() => handleDecision('Rejected')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject Leave</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Admin Correction Form with Mandatory Audit Trail */}
              {isAdmin && editingLeave && (
                <form
                  onSubmit={handleSaveCorrection}
                  className="border border-blue-200 bg-blue-50/40 rounded-xl p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-blue-900">
                    Correct Leave Record (Logged in Permanent Audit Trail)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Leave Type</label>
                      <select
                        value={editForm.leave_type}
                        onChange={(e) => setEditForm({ ...editForm, leave_type: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        {LEAVE_TYPES.map((lt) => (
                          <option key={lt} value={lt}>
                            {lt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">From Date</label>
                      <input
                        type="date"
                        required
                        value={editForm.from_date}
                        onChange={(e) => setEditForm({ ...editForm, from_date: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">To Date</label>
                      <input
                        type="date"
                        required
                        value={editForm.to_date}
                        onChange={(e) => setEditForm({ ...editForm, to_date: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Status</label>
                      <select
                        value={editForm.status}
                        onChange={(e) =>
                          setEditForm({ ...editForm, status: e.target.value as StaffLeaveStatus })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="Pending">Pending</option>
                        <option value="Approved">Approved</option>
                        <option value="Rejected">Rejected</option>
                        <option value="Cancelled">Cancelled</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Audit Reason for Correction
                      </label>
                      <input
                        type="text"
                        required
                        value={editForm.audit_note}
                        onChange={(e) => setEditForm({ ...editForm, audit_note: e.target.value })}
                        placeholder="e.g. Adjusted return date on staff request"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={processingDecision}
                      className="px-4 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Save Corrected Record
                    </button>
                  </div>
                </form>
              )}

              {/* Audit Trail */}
              <div>
                <p className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-blue-700" />
                  <span>Approval & Modification Audit Trail</span>
                </p>
                {detailAudit.length === 0 ? (
                  <p className="text-xs text-slate-500">No audit history entries yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                    {detailAudit.map((a) => (
                      <div key={a.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {a.action}{' '}
                            {a.previous_status ? `(${a.previous_status} → ${a.new_status})` : `(${a.new_status})`}
                          </p>
                          <p className="text-slate-600 mt-0.5">{a.details}</p>
                        </div>
                        <div className="text-right text-slate-500 shrink-0">
                          <p className="font-medium text-slate-700">{a.actor_name}</p>
                          <p className="font-mono text-[11px]">{a.created_at.slice(0, 16)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
