import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  History,
  IndianRupee,
  Layers,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiRequest,
  buildFeeReceiptPdfUrl,
  downloadAuthenticatedFile,
  triggerNativePrint,
} from '../../lib/api';
import type { AuthUser, SchoolClass } from '../../types/school';

interface StudentFeeRow {
  student_id: number;
  student_code: string;
  admission_number: string;
  student_name: string;
  father_name: string;
  guardian_phone: string;
  roll_number: number;
  class_id: number;
  class_name: string;
  section: string;
  academic_year: string;
  total_annual_fee: number;
  total_paid: number;
  pending_balance: number;
  fee_status: 'Paid' | 'Partial' | 'Pending' | 'Unassigned';
  payment_count: number;
  last_payment_date: string;
  due_date: string;
  notes: string;
}

interface FeeSummary {
  studentCount: number;
  totalAnnualFee: number;
  totalPaid: number;
  totalPending: number;
  paidCount: number;
  partialCount: number;
  pendingCount: number;
}

interface FeePaymentRow {
  id: number;
  transaction_uid: string;
  receipt_no: string;
  student_id: number;
  student_code: string;
  admission_number: string;
  student_name: string;
  father_name: string;
  guardian_phone: string;
  class_id: number;
  class_name: string;
  section: string;
  academic_year: string;
  fee_category: string;
  amount: number;
  payment_date: string;
  payment_mode: string;
  reference_no: string;
  remarks: string;
  collected_by: string;
  created_at: string;
}

interface FeeAccountSnapshot {
  student_id: number;
  academic_year: string;
  total_annual_fee: number;
  total_paid: number;
  pending_balance: number;
  fee_status: 'Paid' | 'Partial' | 'Pending' | 'Unassigned';
}

interface FeeManagementModuleProps {
  user: AuthUser;
}

type FeeTab = 'students' | 'collect' | 'payments';

const ACADEMIC_YEARS = ['2026-2027', '2025-2026', '2027-2028'];

const FEE_CATEGORIES = [
  'Tuition Fee',
  'Hostel / Residential Fee',
  'Admission Fee',
  'Examination Fee',
  'Transport Fee',
  'Books & Uniform Fee',
  'Annual Development Fee',
  'Other',
];

const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card'] as const;

function makeIdempotencyKey(): string {
  return `fee_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatRupees(value: number): string {
  return `₹${Number(value || 0).toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  })}`;
}

function statusBadgeClass(status: string): string {
  if (status === 'Paid') return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  if (status === 'Partial') return 'bg-blue-50 text-blue-700 border border-blue-200';
  if (status === 'Pending') return 'bg-amber-50 text-amber-800 border border-amber-200';
  return 'bg-slate-100 text-slate-600 border border-slate-200';
}

export function FeeManagementModule({ user }: FeeManagementModuleProps) {
  const isAdmin = user.role === 'admin';
  const [activeTab, setActiveTab] = useState<FeeTab>('students');
  const [academicYear, setAcademicYear] = useState<string>('2026-2027');

  // Shared lists
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [studentRows, setStudentRows] = useState<StudentFeeRow[]>([]);
  const [allStudentOptions, setAllStudentOptions] = useState<StudentFeeRow[]>([]);
  const [summary, setSummary] = useState<FeeSummary>({
    studentCount: 0,
    totalAnnualFee: 0,
    totalPaid: 0,
    totalPending: 0,
    paidCount: 0,
    partialCount: 0,
    pendingCount: 0,
  });
  const [payments, setPayments] = useState<FeePaymentRow[]>([]);

  // Loading & feedback
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  // Tab 1 filters
  const [classFilter, setClassFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [search, setSearch] = useState<string>('');

  // Tab 3 filters
  const [paymentSearch, setPaymentSearch] = useState<string>('');
  const [paymentClassFilter, setPaymentClassFilter] = useState<string>('All');
  const [paymentModeFilter, setPaymentModeFilter] = useState<string>('All');
  const [paymentStudentFilter, setPaymentStudentFilter] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [confirmDeletePaymentId, setConfirmDeletePaymentId] = useState<number | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<number | null>(null);

  // Tab 2 Collect Fee form
  const [collectClassFilter, setCollectClassFilter] = useState<string>('All');
  const [collectStudentSearch, setCollectStudentSearch] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [feeCategory, setFeeCategory] = useState<string>('Tuition Fee');
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [inlineAnnualFee, setInlineAnnualFee] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState<string>('Cash');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [latestReceipt, setLatestReceipt] = useState<{
    payment: FeePaymentRow;
    account: FeeAccountSnapshot;
  } | null>(null);

  // Set individual Annual Fee modal
  const [editingAccountRow, setEditingAccountRow] = useState<StudentFeeRow | null>(null);
  const [accountAnnualFeeInput, setAccountAnnualFeeInput] = useState<string>('');
  const [accountDueDateInput, setAccountDueDateInput] = useState<string>('');
  const [accountNotesInput, setAccountNotesInput] = useState<string>('');
  const [savingAccount, setSavingAccount] = useState(false);

  // Bulk Assign Class Fee modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkClassId, setBulkClassId] = useState<string>('');
  const [bulkAnnualFee, setBulkAnnualFee] = useState<string>('');
  const [bulkDueDate, setBulkDueDate] = useState<string>('');
  const [bulkNotes, setBulkNotes] = useState<string>('');
  const [savingBulk, setSavingBulk] = useState(false);

  // Printable receipt modal (for quick print from Payment Records)
  const [previewReceipt, setPreviewReceipt] = useState<{
    payment: FeePaymentRow;
    annualFee: number;
    totalPaid: number;
    pendingBalance: number;
    feeStatus: string;
  } | null>(null);

  const loadClasses = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await apiRequest<{ classes: SchoolClass[] }>('/api/classes');
      setClasses(res.classes || []);
    } catch {
      // non-fatal
    }
  }, [isAdmin]);

  const loadStudentFees = useCallback(async () => {
    setLoadingStudents(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('academic_year', academicYear);
      if (isAdmin) {
        if (classFilter !== 'All') params.set('class_id', classFilter);
        if (statusFilter !== 'All') params.set('status', statusFilter);
        if (search.trim()) params.set('search', search.trim());
      }
      const res = await apiRequest<{
        academicYear: string;
        students: StudentFeeRow[];
        summary: FeeSummary;
      }>(`/api/fees/students?${params.toString()}`);

      setStudentRows(res.students || []);
      setSummary(
        res.summary || {
          studentCount: 0,
          totalAnnualFee: 0,
          totalPaid: 0,
          totalPending: 0,
          paidCount: 0,
          partialCount: 0,
          pendingCount: 0,
        }
      );

      if (isAdmin && classFilter === 'All' && statusFilter === 'All' && !search.trim()) {
        setAllStudentOptions(res.students || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student fee details.');
    } finally {
      setLoadingStudents(false);
    }
  }, [academicYear, isAdmin, classFilter, statusFilter, search]);

  const loadAllStudentOptions = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await apiRequest<{ students: StudentFeeRow[] }>(
        `/api/fees/students?academic_year=${encodeURIComponent(academicYear)}`
      );
      setAllStudentOptions(res.students || []);
    } catch {
      // non-fatal
    }
  }, [isAdmin, academicYear]);

  const loadPayments = useCallback(async () => {
    setLoadingPayments(true);
    try {
      const params = new URLSearchParams();
      params.set('academic_year', academicYear);
      if (isAdmin) {
        if (paymentStudentFilter) params.set('student_id', String(paymentStudentFilter.id));
        if (paymentClassFilter !== 'All') params.set('class_id', paymentClassFilter);
        if (paymentModeFilter !== 'All') params.set('payment_mode', paymentModeFilter);
        if (paymentSearch.trim()) params.set('search', paymentSearch.trim());
      }
      const res = await apiRequest<{ payments: FeePaymentRow[] }>(
        `/api/fees/payments?${params.toString()}`
      );
      setPayments(res.payments || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment records.');
    } finally {
      setLoadingPayments(false);
    }
  }, [
    academicYear,
    isAdmin,
    paymentStudentFilter,
    paymentClassFilter,
    paymentModeFilter,
    paymentSearch,
  ]);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    loadStudentFees();
  }, [loadStudentFees]);

  useEffect(() => {
    if (isAdmin) {
      loadAllStudentOptions();
    }
  }, [isAdmin, loadAllStudentOptions]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  // Reload fresh data whenever permanent cloud storage restores a snapshot
  useEffect(() => {
    const onRestored = () => {
      void loadStudentFees();
      void loadAllStudentOptions();
      void loadPayments();
    };
    window.addEventListener('sbr:cloud-restored', onRestored);
    return () => window.removeEventListener('sbr:cloud-restored', onRestored);
  }, [loadStudentFees, loadAllStudentOptions, loadPayments]);

  const studentMapById = useMemo(() => {
    const map = new Map<number, StudentFeeRow>();
    for (const s of allStudentOptions.length > 0 ? allStudentOptions : studentRows) {
      map.set(s.student_id, s);
    }
    return map;
  }, [allStudentOptions, studentRows]);

  const collectFilteredStudents = useMemo(() => {
    const source = allStudentOptions.length > 0 ? allStudentOptions : studentRows;
    const q = collectStudentSearch.trim().toLowerCase();
    return source.filter((s) => {
      if (collectClassFilter !== 'All' && String(s.class_id) !== collectClassFilter) return false;
      if (!q) return true;
      return (
        s.student_name.toLowerCase().includes(q) ||
        s.student_code.toLowerCase().includes(q) ||
        s.admission_number.toLowerCase().includes(q) ||
        s.class_name.toLowerCase().includes(q)
      );
    });
  }, [allStudentOptions, studentRows, collectClassFilter, collectStudentSearch]);

  const selectedStudent = useMemo(() => {
    const idNum = Number(selectedStudentId);
    if (!Number.isInteger(idNum) || idNum <= 0) return null;
    return studentMapById.get(idNum) || null;
  }, [selectedStudentId, studentMapById]);

  const openCollectForStudent = (row: StudentFeeRow) => {
    setSelectedStudentId(String(row.student_id));
    setCollectClassFilter(String(row.class_id));
    setCollectStudentSearch('');
    setInlineAnnualFee(row.total_annual_fee > 0 ? '' : '');
    setPaymentAmount(row.pending_balance > 0 ? String(row.pending_balance) : '');
    setReferenceNo('');
    setRemarks('');
    setDuplicateWarning(null);
    setLatestReceipt(null);
    setIdempotencyKey(makeIdempotencyKey());
    setError(null);
    setSuccess(null);
    setActiveTab('collect');
  };

  const openHistoryForStudent = (row: StudentFeeRow) => {
    setPaymentStudentFilter({ id: row.student_id, name: `${row.student_name} (${row.admission_number})` });
    setPaymentSearch('');
    setPaymentClassFilter('All');
    setPaymentModeFilter('All');
    setActiveTab('payments');
  };

  const openSetAnnualFeeModal = (row: StudentFeeRow) => {
    setEditingAccountRow(row);
    setAccountAnnualFeeInput(String(row.total_annual_fee || ''));
    setAccountDueDateInput(row.due_date || '');
    setAccountNotesInput(row.notes || '');
    setError(null);
    setSuccess(null);
  };

  const handleSaveAnnualFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccountRow) return;
    const feeNum = Number(accountAnnualFeeInput);
    if (!Number.isFinite(feeNum) || feeNum < 0) {
      setError('Annual fee must be a valid non-negative number.');
      return;
    }
    setSavingAccount(true);
    setError(null);
    try {
      await apiRequest('/api/fees/account', {
        method: 'PUT',
        body: {
          student_id: editingAccountRow.student_id,
          academic_year: academicYear,
          total_annual_fee: feeNum,
          due_date: accountDueDateInput,
          notes: accountNotesInput.trim(),
        },
      });
      setSuccess(
        `Updated annual fee for ${editingAccountRow.student_name} (${academicYear}) to ${formatRupees(feeNum)}.`
      );
      setEditingAccountRow(null);
      await Promise.all([loadStudentFees(), loadAllStudentOptions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save annual fee.');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleSaveBulkClassFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const classIdNum = Number(bulkClassId);
    const feeNum = Number(bulkAnnualFee);
    if (!Number.isInteger(classIdNum) || classIdNum <= 0) {
      setError('Please select a class.');
      return;
    }
    if (!Number.isFinite(feeNum) || feeNum <= 0) {
      setError('Annual fee amount must be greater than ₹0.');
      return;
    }
    setSavingBulk(true);
    setError(null);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/api/fees/bulk-assign', {
        method: 'POST',
        body: {
          class_id: classIdNum,
          academic_year: academicYear,
          total_annual_fee: feeNum,
          due_date: bulkDueDate,
          notes: bulkNotes.trim(),
        },
      });
      setSuccess(
        `Assigned ${formatRupees(feeNum)} annual fee (${academicYear}) to ${res.updatedCount} students. All existing payments were preserved.`
      );
      setShowBulkModal(false);
      setBulkAnnualFee('');
      setBulkNotes('');
      await Promise.all([loadStudentFees(), loadAllStudentOptions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign class fee.');
    } finally {
      setSavingBulk(false);
    }
  };

  const submitFeePayment = async (allowDuplicate = false) => {
    setError(null);
    setSuccess(null);
    setDuplicateWarning(null);

    const stuIdNum = Number(selectedStudentId);
    const amtNum = Number(paymentAmount);
    if (!Number.isInteger(stuIdNum) || stuIdNum <= 0) {
      setError('Please select a student before recording payment.');
      return;
    }
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setError('Please enter a valid fee payment amount greater than ₹0.');
      return;
    }

    setSubmittingPayment(true);
    try {
      const payload: Record<string, unknown> = {
        student_id: stuIdNum,
        academic_year: academicYear,
        fee_category: feeCategory,
        amount: amtNum,
        payment_date: paymentDate,
        payment_mode: paymentMode,
        reference_no: referenceNo.trim(),
        remarks: remarks.trim(),
        idempotency_key: allowDuplicate ? makeIdempotencyKey() : idempotencyKey,
        allow_duplicate: allowDuplicate,
      };
      if (inlineAnnualFee.trim() !== '') {
        const annualNum = Number(inlineAnnualFee);
        if (Number.isFinite(annualNum) && annualNum >= 0) {
          payload.total_annual_fee = annualNum;
        }
      }

      const res = await apiRequest<{
        success: boolean;
        payment: FeePaymentRow;
        account: FeeAccountSnapshot;
      }>('/api/fees/payments', {
        method: 'POST',
        body: payload,
      });

      setLatestReceipt({ payment: res.payment, account: res.account });
      setSuccess(
        `Payment of ${formatRupees(res.payment.amount)} saved permanently! Receipt #${res.payment.receipt_no} generated.`
      );
      // Reset payment inputs & generate a brand-new idempotency key for any subsequent payment
      setPaymentAmount('');
      setInlineAnnualFee('');
      setReferenceNo('');
      setRemarks('');
      setIdempotencyKey(makeIdempotencyKey());

      await Promise.all([loadStudentFees(), loadAllStudentOptions(), loadPayments()]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateWarning(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to save fee payment.');
      }
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleDownloadReceiptPdf = async (payment: FeePaymentRow) => {
    setDownloadingId(payment.id);
    setError(null);
    try {
      const filename = `Fee_Receipt_${payment.receipt_no}_${payment.student_code}.pdf`;
      await downloadAuthenticatedFile(buildFeeReceiptPdfUrl(payment.id), filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download PDF fee receipt.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleOpenPrintPreview = (payment: FeePaymentRow) => {
    const stu = studentMapById.get(payment.student_id);
    setPreviewReceipt({
      payment,
      annualFee: stu?.total_annual_fee ?? 0,
      totalPaid: stu?.total_paid ?? payment.amount,
      pendingBalance: stu?.pending_balance ?? 0,
      feeStatus: stu?.fee_status ?? 'Paid',
    });
  };

  const handleDeletePayment = async (paymentId: number) => {
    setDeletingPaymentId(paymentId);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/api/fees/payments/${paymentId}`, { method: 'DELETE' });
      setConfirmDeletePaymentId(null);
      setSuccess('Payment record deleted and student fee balance recalculated.');
      await Promise.all([loadStudentFees(), loadAllStudentOptions(), loadPayments()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete payment record.');
    } finally {
      setDeletingPaymentId(null);
    }
  };

  // ==================== STUDENT ROLE VIEW ====================
  if (!isAdmin) {
    const own = studentRows[0];
    return (
      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <IndianRupee className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">My Fee Status & Receipts</h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  View your annual fee summary, pending balance, and official payment receipts.
                </p>
              </div>
            </div>
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white font-medium"
            >
              {ACADEMIC_YEARS.map((yr) => (
                <option key={yr} value={yr}>
                  Academic Year {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs font-medium text-slate-500">Total Annual Fee</p>
              <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {formatRupees(own?.total_annual_fee ?? 0)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <p className="text-xs font-medium text-emerald-700">Total Paid</p>
              <p className="mt-1 text-lg font-bold text-emerald-900 tabular-nums">
                {formatRupees(own?.total_paid ?? 0)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-xs font-medium text-amber-800">Pending Balance</p>
              <p className="mt-1 text-lg font-bold text-amber-900 tabular-nums">
                {formatRupees(own?.pending_balance ?? 0)}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
              <p className="text-xs font-medium text-blue-700">Fee Status</p>
              <p className="mt-1 text-lg font-bold text-blue-950">{own?.fee_status ?? 'Unassigned'}</p>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
            {error}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Payment History ({payments.length})</h3>
          </div>
          {loadingPayments ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading payment history...</div>
          ) : payments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No fee payments recorded for Academic Year {academicYear} yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{p.fee_category}</span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-blue-50 text-blue-800">
                        {p.receipt_no}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        {p.payment_mode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Paid on {p.payment_date} · Txn ID: {p.transaction_uid}
                      {p.reference_no ? ` · Ref: ${p.reference_no}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-bold text-emerald-700 tabular-nums">
                      {formatRupees(p.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadReceiptPdf(p)}
                      disabled={downloadingId === p.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{downloadingId === p.id ? 'Downloading...' : 'PDF Receipt'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== ADMINISTRATOR FEE COLLECTION MODULE ====================
  return (
    <div className="space-y-5">
      {/* Header + Summary + 3-Tab Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <IndianRupee className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                Fee Collection & Student Ledger
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Track annual fees for all registered students, collect multi-installment payments
                with automatic balance calculation, and issue official PDF receipts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white font-semibold text-slate-800"
            >
              {ACADEMIC_YEARS.map((yr) => (
                <option key={yr} value={yr}>
                  AY {yr}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setShowBulkModal(true);
                setError(null);
                setSuccess(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Layers className="w-4 h-4 text-blue-700" />
              <span>Set Class Fee</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('collect');
                setDuplicateWarning(null);
                setError(null);
                setSuccess(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Collect Fee</span>
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          <div className="p-3 sm:p-4 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-[11px] sm:text-xs font-medium text-slate-500">Registered Students</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
              {summary.studentCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {summary.paidCount} Paid · {summary.partialCount} Partial · {summary.pendingCount} Pending
            </p>
          </div>
          <div className="p-3 sm:p-4 rounded-xl bg-blue-50/60 border border-blue-200">
            <p className="text-[11px] sm:text-xs font-medium text-blue-700">Total Annual Fee Billed</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-blue-950 tabular-nums">
              {formatRupees(summary.totalAnnualFee)}
            </p>
          </div>
          <div className="p-3 sm:p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
            <p className="text-[11px] sm:text-xs font-medium text-emerald-700">Total Fee Collected</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-emerald-900 tabular-nums">
              {formatRupees(summary.totalPaid)}
            </p>
          </div>
          <div className="p-3 sm:p-4 rounded-xl bg-amber-50/70 border border-amber-200">
            <p className="text-[11px] sm:text-xs font-medium text-amber-800">Total Pending Balance</p>
            <p className="mt-1 text-lg sm:text-xl font-bold text-amber-900 tabular-nums">
              {formatRupees(summary.totalPending)}
            </p>
          </div>
        </div>

        {/* 3 Primary Tabs */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => setActiveTab('students')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
              activeTab === 'students'
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Student Fee Details ({summary.studentCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('collect')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
              activeTab === 'collect'
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>Collect Fee</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
              activeTab === 'payments'
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Payment Records ({payments.length})</span>
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-start gap-2 no-print">
          <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* ==================== TAB 1: STUDENT FEE DETAILS ==================== */}
      {activeTab === 'students' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="p-4 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student name, admission no., or class..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="All">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name} - {c.section}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="All">All Fee Statuses</option>
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
              <option value="Pending">Pending</option>
              <option value="Unassigned">Unassigned (₹0 Annual Fee)</option>
            </select>
          </div>

          {loadingStudents ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Loading all student fee records...
            </div>
          ) : studentRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No students match the selected search or filters.
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="divide-y divide-slate-200 md:hidden">
                {studentRows.map((row) => (
                  <div key={row.student_id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {row.student_name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {row.admission_number} · {row.class_name}-{row.section} · AY{' '}
                          {row.academic_year}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-semibold shrink-0 ${statusBadgeClass(
                          row.fee_status
                        )}`}
                      >
                        {row.fee_status}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 rounded-lg p-2.5">
                      <div>
                        <span className="text-slate-500 block">Annual Fee</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatRupees(row.total_annual_fee)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Paid ({row.payment_count})</span>
                        <span className="font-bold text-emerald-700 tabular-nums">
                          {formatRupees(row.total_paid)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Pending</span>
                        <span className="font-bold text-amber-800 tabular-nums">
                          {formatRupees(row.pending_balance)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openCollectForStudent(row)}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Collect Fee
                      </button>
                      <button
                        type="button"
                        onClick={() => openSetAnnualFeeModal(row)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Set Fee</span>
                      </button>
                      {row.payment_count > 0 && (
                        <button
                          type="button"
                          onClick={() => openHistoryForStudent(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Receipts ({row.payment_count})</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Student & Admission No.</th>
                      <th className="py-3 px-4">Class</th>
                      <th className="py-3 px-4 text-right">Annual Fee</th>
                      <th className="py-3 px-4 text-right">Amount Paid</th>
                      <th className="py-3 px-4 text-right">Pending Balance</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {studentRows.map((row) => (
                      <tr key={row.student_id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{row.student_name}</p>
                          <p className="text-xs font-mono text-slate-500">
                            {row.admission_number}
                            {row.father_name ? ` · S/D/o ${row.father_name}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700">
                          {row.class_name}-{row.section}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                          {formatRupees(row.total_annual_fee)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          <span className="font-semibold text-emerald-700">
                            {formatRupees(row.total_paid)}
                          </span>
                          {row.payment_count > 0 && (
                            <span className="block text-[11px] text-slate-400">
                              {row.payment_count} payment{row.payment_count > 1 ? 's' : ''}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-amber-800 tabular-nums">
                          {formatRupees(row.pending_balance)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded text-xs font-semibold ${statusBadgeClass(
                              row.fee_status
                            )}`}
                          >
                            {row.fee_status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCollectForStudent(row)}
                              className="px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                            >
                              Collect Fee
                            </button>
                            <button
                              type="button"
                              onClick={() => openSetAnnualFeeModal(row)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                            >
                              Set Fee
                            </button>
                            <button
                              type="button"
                              onClick={() => openHistoryForStudent(row)}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                              title="View payment receipts"
                            >
                              <History className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 2: COLLECT FEE ==================== */}
      {activeTab === 'collect' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitFeePayment(false);
            }}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 no-print"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">Record New Fee Payment</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Every payment is stored as a separate receipt with a unique Transaction ID.
                Previous payments are never overwritten.
              </p>
            </div>

            {/* Student Selection Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Filter by Class
                </label>
                <select
                  value={collectClassFilter}
                  onChange={(e) => {
                    setCollectClassFilter(e.target.value);
                    setSelectedStudentId('');
                    setDuplicateWarning(null);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="All">All Classes ({allStudentOptions.length})</option>
                  {classes.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name} - {c.section}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quick Search Student
                </label>
                <input
                  type="text"
                  value={collectStudentSearch}
                  onChange={(e) => setCollectStudentSearch(e.target.value)}
                  placeholder="Type name or admission no..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Student *
                </label>
                <select
                  required
                  value={selectedStudentId}
                  onChange={(e) => {
                    setSelectedStudentId(e.target.value);
                    setDuplicateWarning(null);
                    setIdempotencyKey(makeIdempotencyKey());
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">-- Choose Student ({collectFilteredStudents.length}) --</option>
                  {collectFilteredStudents.map((s) => (
                    <option key={s.student_id} value={String(s.student_id)}>
                      {s.student_name} ({s.admission_number} · {s.class_name}-{s.section})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Live Selected Student Fee Balance Card */}
            {selectedStudent && (
              <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-blue-950">{selectedStudent.student_name}</p>
                    <p className="text-xs text-blue-800">
                      Admission No: {selectedStudent.admission_number} · Class:{' '}
                      {selectedStudent.class_name}-{selectedStudent.section} · AY {academicYear}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded text-xs font-semibold ${statusBadgeClass(
                      selectedStudent.fee_status
                    )}`}
                  >
                    {selectedStudent.fee_status}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-white rounded-lg p-2.5 border border-blue-100">
                    <span className="text-slate-500 block">Total Annual Fee</span>
                    <span className="text-sm font-bold text-slate-900 tabular-nums">
                      {formatRupees(selectedStudent.total_annual_fee)}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2.5 border border-emerald-100">
                    <span className="text-slate-500 block">
                      Paid So Far ({selectedStudent.payment_count} receipts)
                    </span>
                    <span className="text-sm font-bold text-emerald-700 tabular-nums">
                      {formatRupees(selectedStudent.total_paid)}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2.5 border border-amber-100">
                    <span className="text-slate-500 block">Pending Balance</span>
                    <span className="text-sm font-bold text-amber-800 tabular-nums">
                      {formatRupees(selectedStudent.pending_balance)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Payment Details */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fee Category *
                </label>
                <select
                  value={feeCategory}
                  onChange={(e) => setFeeCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {FEE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Amount Paying Now (₹) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  value={paymentAmount}
                  onChange={(e) => {
                    setPaymentAmount(e.target.value);
                    setDuplicateWarning(null);
                  }}
                  placeholder="Enter amount in ₹"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Payment Date *
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Payment Mode *
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Transaction / Reference No.
                  {paymentMode !== 'Cash' ? ' (Recommended)' : ' (Optional)'}
                </label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder={
                    paymentMode === 'UPI'
                      ? 'UPI UTR / Transaction ID'
                      : paymentMode === 'Cheque'
                      ? 'Cheque Number & Bank'
                      : 'Ref / Slip Number'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Set / Update Annual Fee (Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={inlineAnnualFee}
                  onChange={(e) => setInlineAnnualFee(e.target.value)}
                  placeholder={
                    selectedStudent && selectedStudent.total_annual_fee > 0
                      ? `Current: ₹${selectedStudent.total_annual_fee}`
                      : 'Leave blank or enter annual fee'
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Remarks / Notes
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. 1st Installment received from parent"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            {duplicateWarning && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-950 space-y-2.5">
                <p className="font-semibold">Duplicate Payment Protection Alert</p>
                <p className="text-xs sm:text-sm">{duplicateWarning}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submittingPayment}
                    onClick={() => void submitFeePayment(true)}
                    className="px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Yes, Record as Separate Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicateWarning(null)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={submittingPayment}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submittingPayment ? 'Saving Payment...' : 'Save Payment & Generate Receipt'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentAmount('');
                  setReferenceNo('');
                  setRemarks('');
                  setInlineAnnualFee('');
                  setDuplicateWarning(null);
                  setIdempotencyKey(makeIdempotencyKey());
                }}
                className="px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium cursor-pointer"
              >
                Reset Form
              </button>
            </div>
          </form>

          {/* Official Payment Receipt Confirmation Card */}
          {latestReceipt && (
            <div className="bg-white border-2 border-emerald-300 rounded-xl p-5 sm:p-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Official Fee Receipt Confirmed
                  </p>
                  <h4 className="text-lg font-extrabold text-slate-900 mt-0.5">
                    SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR
                  </h4>
                  <p className="text-xs text-slate-500">
                    Receipt No: <strong className="font-mono text-slate-900">{latestReceipt.payment.receipt_no}</strong> ·
                    Transaction ID: <strong className="font-mono text-slate-900">{latestReceipt.payment.transaction_uid}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 no-print">
                  <button
                    type="button"
                    onClick={() => void handleDownloadReceiptPdf(latestReceipt.payment)}
                    disabled={downloadingId === latestReceipt.payment.id}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {downloadingId === latestReceipt.payment.id
                        ? 'Generating PDF...'
                        : 'Download PDF Receipt'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerNativePrint(`Fee Receipt ${latestReceipt.payment.receipt_no}`)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Receipt</span>
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Student</span>
                  <span className="font-bold text-slate-900">
                    {latestReceipt.payment.student_name}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Admission No. & Class</span>
                  <span className="font-semibold text-slate-900">
                    {latestReceipt.payment.admission_number} · {latestReceipt.payment.class_name}-
                    {latestReceipt.payment.section}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Amount Received</span>
                  <span className="font-extrabold text-emerald-700 text-sm">
                    {formatRupees(latestReceipt.payment.amount)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Payment Mode & Date</span>
                  <span className="font-semibold text-slate-900">
                    {latestReceipt.payment.payment_mode} · {latestReceipt.payment.payment_date}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5 bg-slate-50 rounded-lg p-3 text-xs border border-slate-200">
                <div>
                  <span className="text-slate-500 block">Total Annual Fee</span>
                  <span className="font-bold text-slate-900">
                    {formatRupees(latestReceipt.account.total_annual_fee)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Total Paid (Cumulative)</span>
                  <span className="font-bold text-emerald-700">
                    {formatRupees(latestReceipt.account.total_paid)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Remaining Pending Balance</span>
                  <span className="font-bold text-amber-800">
                    {formatRupees(latestReceipt.account.pending_balance)} ({latestReceipt.account.fee_status})
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: PAYMENT RECORDS ==================== */}
      {activeTab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="p-4 border-b border-slate-200 space-y-3">
            {paymentStudentFilter && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                <span>
                  Showing payment receipts for: <strong>{paymentStudentFilter.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPaymentStudentFilter(null)}
                  className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Show All Students</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={paymentSearch}
                  onChange={(e) => setPaymentSearch(e.target.value)}
                  placeholder="Search receipt no., student, TXN ID, ref..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <select
                value={paymentClassFilter}
                onChange={(e) => setPaymentClassFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="All">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} - {c.section}
                  </option>
                ))}
              </select>
              <select
                value={paymentModeFilter}
                onChange={(e) => setPaymentModeFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="All">All Payment Modes</option>
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loadingPayments ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Loading payment records...
            </div>
          ) : payments.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">No payment receipts found.</p>
              <p className="text-xs text-slate-500 mt-1">
                Use the Collect Fee tab to record student fee payments and generate official receipts.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Payment Cards */}
              <div className="divide-y divide-slate-200 md:hidden">
                {payments.map((p) => (
                  <div key={p.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{p.student_name}</p>
                        <p className="text-xs text-slate-500">
                          {p.admission_number} · {p.class_name}-{p.section}
                        </p>
                      </div>
                      <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                        {formatRupees(p.amount)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 space-y-0.5 bg-slate-50 rounded-lg p-2.5">
                      <p>
                        <strong>Receipt:</strong> <span className="font-mono">{p.receipt_no}</span> ·{' '}
                        <strong>Date:</strong> {p.payment_date}
                      </p>
                      <p>
                        <strong>Category:</strong> {p.fee_category} · <strong>Mode:</strong>{' '}
                        {p.payment_mode}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        TXN: {p.transaction_uid}
                        {p.reference_no ? ` · Ref: ${p.reference_no}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDownloadReceiptPdf(p)}
                        disabled={downloadingId === p.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingId === p.id ? 'Downloading...' : 'PDF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenPrintPreview(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
                      </button>
                      {confirmDeletePaymentId === p.id ? (
                        <>
                          <button
                            type="button"
                            disabled={deletingPaymentId === p.id}
                            onClick={() => void handleDeletePayment(p.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePaymentId(null)}
                            className="px-2 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePaymentId(p.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Payment Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Receipt & TXN ID</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Student & Class</th>
                      <th className="py-3 px-4">Category & Mode</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-mono text-xs font-bold text-blue-900">{p.receipt_no}</p>
                          <p className="font-mono text-[11px] text-slate-500">{p.transaction_uid}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {p.payment_date}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{p.student_name}</p>
                          <p className="text-xs text-slate-500">
                            {p.admission_number} · {p.class_name}-{p.section}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-medium text-slate-800">{p.fee_category}</p>
                          <p className="text-slate-500">
                            {p.payment_mode}
                            {p.reference_no ? ` · Ref: ${p.reference_no}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-emerald-700 tabular-nums">
                          {formatRupees(p.amount)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDownloadReceiptPdf(p)}
                              disabled={downloadingId === p.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{downloadingId === p.id ? '...' : 'PDF'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenPrintPreview(p)}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                              title="Print receipt"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {confirmDeletePaymentId === p.id ? (
                              <button
                                type="button"
                                disabled={deletingPaymentId === p.id}
                                onClick={() => void handleDeletePayment(p.id)}
                                className="px-2 py-1 rounded bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePaymentId(p.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                title="Delete payment"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== MODAL: SET INDIVIDUAL STUDENT ANNUAL FEE ==================== */}
      {editingAccountRow && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSaveAnnualFee}
            className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Set Student Annual Fee</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingAccountRow.student_name} ({editingAccountRow.admission_number}) · AY{' '}
                  {academicYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccountRow(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex justify-between">
              <span className="text-slate-600">Already Paid ({editingAccountRow.payment_count} receipts):</span>
              <strong className="text-emerald-700">{formatRupees(editingAccountRow.total_paid)}</strong>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Total Annual Fee (₹) *
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={accountAnnualFeeInput}
                onChange={(e) => setAccountAnnualFeeInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
              <input
                type="date"
                value={accountDueDateInput}
                onChange={(e) => setAccountDueDateInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={accountNotesInput}
                onChange={(e) => setAccountNotesInput(e.target.value)}
                placeholder="e.g. Residential + Tuition Fee package"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingAccountRow(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAccount}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {savingAccount ? 'Saving...' : 'Save Annual Fee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: BULK ASSIGN CLASS ANNUAL FEE ==================== */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSaveBulkClassFee}
            className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Set Annual Fee for Entire Class</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assigns annual fee for Academic Year {academicYear} to every active student in the
                  class. Existing payments are preserved and balances recalculate automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Class *
              </label>
              <select
                required
                value={bulkClassId}
                onChange={(e) => setBulkClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">-- Choose Class --</option>
                {classes.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} - {c.section}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Total Annual Fee per Student (₹) *
              </label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={bulkAnnualFee}
                onChange={(e) => setBulkAnnualFee(e.target.value)}
                placeholder="e.g. 25000"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
              <input
                type="date"
                value={bulkDueDate}
                onChange={(e) => setBulkDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                placeholder="Optional note"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBulk}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {savingBulk ? 'Applying...' : 'Apply to Class'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: PRINTABLE RECEIPT PREVIEW ==================== */}
      {previewReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Official Fee Payment Receipt
                </p>
                <h3 className="text-base font-extrabold text-slate-900">
                  SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR
                </h3>
                <p className="text-xs text-slate-500">
                  Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka · Tel: 7795315210
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer no-print"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">Receipt Number</span>
                <span className="font-mono font-bold text-slate-900">
                  {previewReceipt.payment.receipt_no}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Payment Date</span>
                <span className="font-bold text-slate-900">
                  {previewReceipt.payment.payment_date}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Student Name</span>
                <span className="font-bold text-slate-900">
                  {previewReceipt.payment.student_name}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Admission No. & Class</span>
                <span className="font-semibold text-slate-900">
                  {previewReceipt.payment.admission_number} · {previewReceipt.payment.class_name}-
                  {previewReceipt.payment.section}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Fee Category</span>
                <span className="font-semibold text-slate-900">
                  {previewReceipt.payment.fee_category} ({previewReceipt.payment.academic_year})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Payment Mode & Ref</span>
                <span className="font-semibold text-slate-900">
                  {previewReceipt.payment.payment_mode}
                  {previewReceipt.payment.reference_no
                    ? ` (${previewReceipt.payment.reference_no})`
                    : ''}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-800">Amount Received</span>
              <span className="text-xl font-extrabold text-emerald-900 tabular-nums">
                {formatRupees(previewReceipt.payment.amount)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div>
                <span className="text-slate-500 block">Annual Fee</span>
                <span className="font-bold text-slate-900">
                  {formatRupees(previewReceipt.annualFee)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Total Paid</span>
                <span className="font-bold text-emerald-700">
                  {formatRupees(previewReceipt.totalPaid)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Pending Balance</span>
                <span className="font-bold text-amber-800">
                  {formatRupees(previewReceipt.pendingBalance)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => void handleDownloadReceiptPdf(previewReceipt.payment)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Official PDF</span>
              </button>
              <button
                type="button"
                onClick={() => triggerNativePrint(`Fee Receipt ${previewReceipt.payment.receipt_no}`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Now</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
