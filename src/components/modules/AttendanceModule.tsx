import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ClipboardCheck, Clock, Save, XCircle } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  AttendanceRecord,
  AttendanceStatus,
  AuthUser,
  SchoolClass,
  StaffAttendanceStatus,
  StudentAttendanceSummary,
  TeacherAttendanceEntry,
  TeacherAttendanceSummary,
} from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

interface DailyEntryRow {
  student_id: number;
  student_code: string;
  student_name: string;
  roll_number: number;
  status: AttendanceStatus;
  remarks: string;
  is_marked: number;
}

interface DailySummaryRow {
  date: string;
  present: number;
  absent: number;
  leave: number;
  total: number;
}

export function AttendanceModule({ user }: { user: AuthUser }) {
  if (user.role === 'student') {
    return <StudentAttendanceView />;
  }
  return <StaffAttendanceView user={user} />;
}

function StudentAttendanceView() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [showAllMonths, setShowAllMonths] = useState(true);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [summary, setSummary] = useState({
    present: 0,
    absent: 0,
    leave: 0,
    total: 0,
    percentage: 100,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMyAttendance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = showAllMonths ? '' : `?month=${encodeURIComponent(month)}`;
      const res = await apiRequest<{
        records: AttendanceRecord[];
        summary: { present: number; absent: number; leave: number; total: number; percentage: number };
      }>(`/api/attendance/my${qs}`);
      setRecords(res.records);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance.');
    } finally {
      setLoading(false);
    }
  }, [month, showAllMonths]);

  useEffect(() => {
    loadMyAttendance();
  }, [loadMyAttendance]);

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title="Student Attendance Report"
        subtitle={showAllMonths ? 'All Recorded Days' : `Month: ${month}`}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">My Attendance Record</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Personal daily attendance status and calculated attendance percentage
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setShowAllMonths(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                showAllMonths ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Recorded Days
            </button>
            <button
              type="button"
              onClick={() => setShowAllMonths(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !showAllMonths ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Filter by Month
            </button>
          </div>
          {!showAllMonths && (
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
            />
          )}
          <PrintPdfButtons
            reportType="student-attendance"
            params={{
              subtype: 'individual',
              month: showAllMonths ? undefined : month,
            }}
            filename="SBR_My_Attendance_Report.pdf"
            compact
            onError={(msg) => setError(msg)}
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800 no-print">
          {error}
        </div>
      )}

      {/* Attendance KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Attendance Percentage</p>
          <p className="mt-1.5 text-2xl font-bold text-blue-900 tabular-nums">
            {summary.percentage}%
          </p>
          <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${
                summary.percentage >= 75 ? 'bg-emerald-600' : 'bg-amber-600'
              }`}
              style={{ width: `${Math.min(100, summary.percentage)}%` }}
            />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Days Present</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
            {summary.present}
          </p>
          <p className="text-xs text-slate-500 mt-1">Out of {summary.total} recorded days</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Days Absent</p>
          <p className="mt-1.5 text-2xl font-bold text-rose-700 tabular-nums">{summary.absent}</p>
          <p className="text-xs text-slate-500 mt-1">Unexcused / Absent</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Approved Leave</p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700 tabular-nums">{summary.leave}</p>
          <p className="text-xs text-slate-500 mt-1">Medical / Permitted Leave</p>
        </div>
      </div>

      {/* Attendance Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900">Daily Attendance Ledger</h3>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No attendance entries recorded for the selected period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs text-slate-800 tabular-nums">
                      {rec.date}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold text-xs ${
                          rec.status === 'Present'
                            ? 'text-emerald-700'
                            : rec.status === 'Leave'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {rec.status === 'Present' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : rec.status === 'Leave' ? (
                          <Clock className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{rec.status}</span>
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-600">{rec.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function StaffAttendanceView({ user }: { user: AuthUser }) {
  const isAdmin = user.role === 'admin';
  const [tab, setTab] = useState<'mark' | 'monthly' | 'mark-teachers' | 'teacher-reports'>('mark');
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedMonth, setSelectedMonth] = useState(new Date().toISOString().slice(0, 7));
  const [studentReportSubtype, setStudentReportSubtype] = useState<
    'monthly' | 'daily' | 'absent' | 'percentage'
  >('monthly');

  // Student attendance data
  const [entries, setEntries] = useState<DailyEntryRow[]>([]);
  const [monthlyStudents, setMonthlyStudents] = useState<StudentAttendanceSummary[]>([]);
  const [dailySummary, setDailySummary] = useState<DailySummaryRow[]>([]);

  // Teacher attendance data (Admin only)
  const [teacherDate, setTeacherDate] = useState(new Date().toISOString().slice(0, 10));
  const [teacherMonth, setTeacherMonth] = useState(new Date().toISOString().slice(0, 7));
  const [teacherEntries, setTeacherEntries] = useState<TeacherAttendanceEntry[]>([]);
  const [teacherSummary, setTeacherSummary] = useState<TeacherAttendanceSummary[]>([]);
  const [teacherReportSubtype, setTeacherReportSubtype] = useState<
    'monthly' | 'daily' | 'absent' | 'summary'
  >('monthly');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<{ classes: SchoolClass[] }>('/api/classes')
      .then((res) => {
        setClasses(res.classes);
        if (res.classes.length > 0) {
          setSelectedClassId(res.classes[0].id);
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load classes.' });
        setLoading(false);
      });
  }, []);

  const loadDaily = useCallback(async () => {
    if (!selectedClassId) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ rows: DailyEntryRow[] }>(
        `/api/attendance/daily?class_id=${selectedClassId}&date=${encodeURIComponent(selectedDate)}`
      );
      setEntries(res.rows);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load roll call.' });
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, selectedDate]);

  const loadMonthly = useCallback(async () => {
    if (!selectedClassId) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        students: StudentAttendanceSummary[];
        dailySummary: DailySummaryRow[];
      }>(`/api/attendance/report?class_id=${selectedClassId}&month=${encodeURIComponent(selectedMonth)}`);
      setMonthlyStudents(res.students);
      setDailySummary(res.dailySummary);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load monthly report.' });
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, selectedMonth]);

  const loadTeacherDaily = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ rows: TeacherAttendanceEntry[] }>(
        `/api/teacher-attendance/daily?date=${encodeURIComponent(teacherDate)}`
      );
      setTeacherEntries(res.rows);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load teacher attendance.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, teacherDate]);

  const loadTeacherMonthly = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ teachers: TeacherAttendanceSummary[] }>(
        `/api/teacher-attendance/report?month=${encodeURIComponent(teacherMonth)}`
      );
      setTeacherSummary(res.teachers);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load teacher attendance report.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, teacherMonth]);

  useEffect(() => {
    if (tab === 'mark') {
      loadDaily();
    } else if (tab === 'monthly') {
      loadMonthly();
    } else if (tab === 'mark-teachers') {
      loadTeacherDaily();
    } else if (tab === 'teacher-reports') {
      loadTeacherMonthly();
    }
  }, [tab, loadDaily, loadMonthly, loadTeacherDaily, loadTeacherMonthly]);

  const updateRowStatus = (studentId: number, status: AttendanceStatus) => {
    setEntries((prev) =>
      prev.map((row) => (row.student_id === studentId ? { ...row, status } : row))
    );
  };

  const updateRowRemarks = (studentId: number, remarks: string) => {
    setEntries((prev) =>
      prev.map((row) => (row.student_id === studentId ? { ...row, remarks } : row))
    );
  };

  const markAllAs = (status: AttendanceStatus) => {
    setEntries((prev) => prev.map((row) => ({ ...row, status })));
  };

  const handleSaveAttendance = async () => {
    if (!selectedClassId || entries.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest('/api/attendance/bulk', {
        method: 'POST',
        body: {
          class_id: selectedClassId,
          date: selectedDate,
          entries: entries.map((e) => ({
            student_id: e.student_id,
            status: e.status,
            remarks: e.remarks,
          })),
        },
      });
      setFeedback({
        type: 'success',
        text: `Attendance saved for ${entries.length} students on ${selectedDate}.`,
      });
      loadDaily();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save attendance.',
      });
    } finally {
      setSaving(false);
    }
  };

  const updateTeacherRowStatus = (teacherId: number, status: StaffAttendanceStatus) => {
    setTeacherEntries((prev) =>
      prev.map((row) => (row.teacher_id === teacherId ? { ...row, status } : row))
    );
  };

  const updateTeacherRowRemarks = (teacherId: number, remarks: string) => {
    setTeacherEntries((prev) =>
      prev.map((row) => (row.teacher_id === teacherId ? { ...row, remarks } : row))
    );
  };

  const handleSaveTeacherAttendance = async () => {
    if (teacherEntries.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest('/api/teacher-attendance/bulk', {
        method: 'POST',
        body: {
          date: teacherDate,
          entries: teacherEntries.map((row) => ({
            teacher_id: row.teacher_id,
            status: row.status,
            remarks: row.remarks,
          })),
        },
      });
      setFeedback({
        type: 'success',
        text: `Teacher attendance saved for ${teacherEntries.length} staff members on ${teacherDate}.`,
      });
      loadTeacherDaily();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save teacher attendance.',
      });
    } finally {
      setSaving(false);
    }
  };

  const presentCount = entries.filter((e) => e.status === 'Present').length;
  const absentCount = entries.filter((e) => e.status === 'Absent').length;
  const leaveCount = entries.filter((e) => e.status === 'Leave').length;

  const tPresentCount = teacherEntries.filter((e) => e.status === 'Present').length;
  const tAbsentCount = teacherEntries.filter((e) => e.status === 'Absent').length;
  const tHalfDayCount = teacherEntries.filter((e) => e.status === 'Half Day').length;
  const tLeaveCount = teacherEntries.filter((e) => e.status === 'Leave').length;

  const activeClass = classes.find((c) => c.id === selectedClassId);

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title={
          tab === 'mark-teachers' || tab === 'teacher-reports'
            ? 'Teaching Staff Attendance Report'
            : 'Student Attendance Report'
        }
        subtitle={
          tab === 'mark'
            ? `${activeClass ? `${activeClass.name} - Section ${activeClass.section}` : ''} · Date: ${selectedDate}`
            : tab === 'monthly'
            ? `${activeClass ? `${activeClass.name} - Section ${activeClass.section}` : ''} · Month: ${selectedMonth}`
            : tab === 'mark-teachers'
            ? `Daily Register · Date: ${teacherDate}`
            : `Monthly Teacher Attendance Summary · ${teacherMonth}`
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Attendance Management & Reports</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {user.role === 'teacher'
              ? 'Record daily student attendance, view monthly percentages, and download PDF registers'
              : 'Manage student and teaching staff attendance with daily, monthly, absent, and percentage PDF exports'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('mark')}
            className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'mark' ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Student Roll Call
          </button>
          <button
            type="button"
            onClick={() => setTab('monthly')}
            className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'monthly'
                ? 'bg-white text-blue-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Student Reports
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setTab('mark-teachers')}
                className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'mark-teachers'
                    ? 'bg-white text-blue-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Teacher Attendance
              </button>
              <button
                type="button"
                onClick={() => setTab('teacher-reports')}
                className={`px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'teacher-reports'
                    ? 'bg-white text-blue-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Teacher Reports
              </button>
            </>
          )}
        </div>
      </div>

      {/* Controls Bar */}
      {(tab === 'mark' || tab === 'monthly') && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-4 no-print">
          <div className="min-w-[200px] flex-1">
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Class & Section
            </label>
            <select
              value={selectedClassId || ''}
              onChange={(e) => setSelectedClassId(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-600 outline-none"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} - Section {c.section} ({c.room_no || 'Main Block'})
                </option>
              ))}
            </select>
          </div>

          {tab === 'mark' ? (
            <>
              <div className="min-w-[170px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Attendance Date
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums focus:border-blue-600 outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <PrintPdfButtons
                  reportType="student-attendance"
                  params={{
                    subtype: 'daily',
                    class_id: selectedClassId || undefined,
                    date: selectedDate,
                  }}
                  filename={`SBR_Student_Attendance_${selectedDate}.pdf`}
                  pdfLabel="Daily PDF"
                  printLabel="Print"
                  compact
                  onError={(msg) => setFeedback({ type: 'error', text: msg })}
                />
                <button
                  type="button"
                  onClick={() => markAllAs('Present')}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  disabled={saving || entries.length === 0}
                  onClick={handleSaveAttendance}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Attendance'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-[160px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Report Month
                </label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums focus:border-blue-600 outline-none"
                />
              </div>
              <div className="min-w-[180px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  PDF Export Type
                </label>
                <select
                  value={studentReportSubtype}
                  onChange={(e) =>
                    setStudentReportSubtype(
                      e.target.value as 'monthly' | 'daily' | 'absent' | 'percentage'
                    )
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="monthly">Monthly Attendance Report</option>
                  <option value="percentage">Attendance Percentage Sheet</option>
                  <option value="absent">Absent Students List</option>
                  <option value="daily">Daily Register ({selectedDate})</option>
                </select>
              </div>
              <div className="ml-auto">
                <PrintPdfButtons
                  reportType="student-attendance"
                  params={{
                    subtype: studentReportSubtype,
                    class_id: selectedClassId || undefined,
                    month: selectedMonth,
                    date: selectedDate,
                  }}
                  filename={`SBR_Student_Attendance_${studentReportSubtype}_${selectedMonth}.pdf`}
                  onError={(msg) => setFeedback({ type: 'error', text: msg })}
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* Teacher Attendance Controls Bar */}
      {isAdmin && (tab === 'mark-teachers' || tab === 'teacher-reports') && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-4 no-print">
          {tab === 'mark-teachers' ? (
            <>
              <div className="min-w-[180px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Attendance Date
                </label>
                <input
                  type="date"
                  value={teacherDate}
                  onChange={(e) => setTeacherDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <PrintPdfButtons
                  reportType="teacher-attendance"
                  params={{ subtype: 'daily', date: teacherDate }}
                  filename={`SBR_Teacher_Attendance_${teacherDate}.pdf`}
                  pdfLabel="Daily PDF"
                  printLabel="Print"
                  compact
                  onError={(msg) => setFeedback({ type: 'error', text: msg })}
                />
                <button
                  type="button"
                  onClick={() =>
                    setTeacherEntries((prev) => prev.map((r) => ({ ...r, status: 'Present' })))
                  }
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  disabled={saving || teacherEntries.length === 0}
                  onClick={handleSaveTeacherAttendance}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Teacher Attendance'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-[170px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Report Month
                </label>
                <input
                  type="month"
                  value={teacherMonth}
                  onChange={(e) => setTeacherMonth(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div className="min-w-[200px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Teacher Report Type
                </label>
                <select
                  value={teacherReportSubtype}
                  onChange={(e) =>
                    setTeacherReportSubtype(
                      e.target.value as 'monthly' | 'daily' | 'absent' | 'summary'
                    )
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="monthly">Monthly Attendance Report</option>
                  <option value="summary">Attendance Summary Sheet</option>
                  <option value="absent">Absent Teachers List</option>
                  <option value="daily">Daily Register ({teacherDate})</option>
                </select>
              </div>
              <div className="ml-auto">
                <PrintPdfButtons
                  reportType="teacher-attendance"
                  params={{
                    subtype: teacherReportSubtype,
                    month: teacherMonth,
                    date: teacherDate,
                  }}
                  filename={`SBR_Teacher_Attendance_${teacherReportSubtype}_${teacherMonth}.pdf`}
                  onError={(msg) => setFeedback({ type: 'error', text: msg })}
                />
              </div>
            </>
          )}
        </div>
      )}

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

      {/* ==================== MARK STUDENT ATTENDANCE ==================== */}
      {tab === 'mark' &&
        (classes.length === 0 && !loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            No classes are assigned to your account yet. Contact the school administrator.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-blue-700" />
                <span>Roll Call for {selectedDate}</span>
              </span>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-emerald-700 font-semibold">Present: {presentCount}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-rose-700 font-semibold">Absent: {absentCount}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-amber-700 font-semibold">Leave: {leaveCount}</span>
              </div>
            </div>

            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : entries.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No students are currently enrolled in this class.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3 w-20">Roll</th>
                      <th className="px-5 py-3">Student Name & ID</th>
                      <th className="px-5 py-3">Attendance Status</th>
                      <th className="px-5 py-3">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entries.map((row) => (
                      <tr key={row.student_id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono font-semibold text-slate-700 tabular-nums">
                          #{row.roll_number}
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">{row.student_name}</p>
                          <p className="text-xs font-mono text-slate-500">{row.student_code}</p>
                        </td>
                        <td className="px-5 py-3">
                          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg no-print">
                            {(['Present', 'Absent', 'Leave'] as const).map((status) => {
                              const active = row.status === status;
                              const activeStyles =
                                status === 'Present'
                                  ? 'bg-emerald-600 text-white'
                                  : status === 'Absent'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-amber-600 text-white';
                              return (
                                <button
                                  key={status}
                                  type="button"
                                  onClick={() => updateRowStatus(row.student_id, status)}
                                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                    active ? activeStyles : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {status}
                                </button>
                              );
                            })}
                          </div>
                          <span className="print-only font-semibold">{row.status}</span>
                        </td>
                        <td className="px-5 py-3">
                          <input
                            type="text"
                            value={row.remarks}
                            onChange={(e) => updateRowRemarks(row.student_id, e.target.value)}
                            placeholder="Optional note..."
                            className="w-full min-w-[160px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:border-blue-600 outline-none no-print"
                          />
                          <span className="print-only">{row.remarks || '—'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}

      {/* ==================== STUDENT MONTHLY REPORTS ==================== */}
      {tab === 'monthly' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Monthly Student Attendance Percentage ({selectedMonth})
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                {monthlyStudents.length} Students
              </span>
            </div>
            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : monthlyStudents.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No students found in this class.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Roll</th>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3 text-right">Present</th>
                      <th className="px-5 py-3 text-right">Absent</th>
                      <th className="px-5 py-3 text-right">Leave</th>
                      <th className="px-5 py-3 text-right">Total Days</th>
                      <th className="px-5 py-3 text-right">Percentage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {monthlyStudents.map((st) => (
                      <tr key={st.student_id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono text-xs text-slate-600">
                          #{st.roll_number}
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-slate-900">{st.full_name}</p>
                          <p className="text-xs font-mono text-slate-500">{st.student_code}</p>
                        </td>
                        <td className="px-5 py-3 text-right font-medium text-emerald-700">
                          {st.present_days}
                        </td>
                        <td className="px-5 py-3 text-right font-medium text-rose-700">
                          {st.absent_days}
                        </td>
                        <td className="px-5 py-3 text-right font-medium text-amber-700">
                          {st.leave_days}
                        </td>
                        <td className="px-5 py-3 text-right text-slate-700">{st.total_days}</td>
                        <td className="px-5 py-3 text-right font-bold text-blue-900">
                          {st.total_days > 0 ? `${st.percentage}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Daily Class Attendance Breakdown ({selectedMonth})
              </h3>
            </div>
            {dailySummary.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No attendance days recorded in {selectedMonth} yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3 text-right">Present</th>
                      <th className="px-5 py-3 text-right">Absent</th>
                      <th className="px-5 py-3 text-right">Leave</th>
                      <th className="px-5 py-3 text-right">Attendance Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {dailySummary.map((d) => {
                      const pct = d.total > 0 ? ((d.present / d.total) * 100).toFixed(1) : '0.0';
                      return (
                        <tr key={d.date} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3 font-mono text-xs text-slate-800">{d.date}</td>
                          <td className="px-5 py-3 text-right text-emerald-700 font-medium">
                            {d.present}
                          </td>
                          <td className="px-5 py-3 text-right text-rose-700 font-medium">
                            {d.absent}
                          </td>
                          <td className="px-5 py-3 text-right text-amber-700 font-medium">
                            {d.leave}
                          </td>
                          <td className="px-5 py-3 text-right font-bold text-blue-900">{pct}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MARK TEACHER ATTENDANCE (ADMIN) ==================== */}
      {isAdmin && tab === 'mark-teachers' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              Teaching Staff Attendance Register — {teacherDate}
            </span>
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span className="text-emerald-700 font-semibold">Present: {tPresentCount}</span>
              <span className="text-rose-700 font-semibold">Absent: {tAbsentCount}</span>
              <span className="text-indigo-700 font-semibold">Half Day: {tHalfDayCount}</span>
              <span className="text-amber-700 font-semibold">Leave: {tLeaveCount}</span>
            </div>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : teacherEntries.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No teaching staff records found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-5 py-3">Staff ID</th>
                    <th className="px-5 py-3">Staff Name & Designation</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teacherEntries.map((row) => (
                    <tr key={row.teacher_id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-900">
                        {row.teacher_code}
                      </td>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{row.full_name}</p>
                        <p className="text-xs text-slate-500">{row.designation || 'Teacher'}</p>
                      </td>
                      <td className="px-5 py-3">
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg no-print">
                          {(['Present', 'Absent', 'Half Day', 'Leave'] as const).map((status) => {
                            const active = row.status === status;
                            const activeStyles =
                              status === 'Present'
                                ? 'bg-emerald-600 text-white'
                                : status === 'Absent'
                                ? 'bg-rose-600 text-white'
                                : status === 'Half Day'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-amber-600 text-white';
                            return (
                              <button
                                key={status}
                                type="button"
                                onClick={() => updateTeacherRowStatus(row.teacher_id, status)}
                                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                  active ? activeStyles : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {status}
                              </button>
                            );
                          })}
                        </div>
                        <span className="print-only font-semibold">{row.status}</span>
                      </td>
                      <td className="px-5 py-3">
                        <input
                          type="text"
                          value={row.remarks}
                          onChange={(e) => updateTeacherRowRemarks(row.teacher_id, e.target.value)}
                          placeholder="Optional note..."
                          className="w-full min-w-[150px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-md no-print"
                        />
                        <span className="print-only">{row.remarks || '—'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ==================== TEACHER ATTENDANCE REPORTS (ADMIN) ==================== */}
      {isAdmin && tab === 'teacher-reports' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Teaching Staff Attendance Summary ({teacherMonth})
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {teacherSummary.length} Staff
            </span>
          </div>
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : teacherSummary.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No teacher attendance records found for {teacherMonth}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Staff ID</th>
                    <th className="px-4 py-3">Name & Designation</th>
                    <th className="px-4 py-3 text-right">Present</th>
                    <th className="px-4 py-3 text-right">Half Day</th>
                    <th className="px-4 py-3 text-right">Absent</th>
                    <th className="px-4 py-3 text-right">Leave</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Rate %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {teacherSummary.map((row) => (
                    <tr key={row.teacher_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs text-blue-900">
                        {row.teacher_code}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{row.full_name}</p>
                        <p className="text-xs text-slate-500">{row.designation || 'Teacher'}</p>
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                        {row.present_days}
                      </td>
                      <td className="px-4 py-3 text-right text-indigo-700 font-medium">
                        {row.half_days}
                      </td>
                      <td className="px-4 py-3 text-right text-rose-700 font-medium">
                        {row.absent_days}
                      </td>
                      <td className="px-4 py-3 text-right text-amber-700 font-medium">
                        {row.leave_days}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700">{row.total_days}</td>
                      <td className="px-4 py-3 text-right font-bold text-blue-900">
                        {row.total_days > 0 ? `${row.percentage}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
