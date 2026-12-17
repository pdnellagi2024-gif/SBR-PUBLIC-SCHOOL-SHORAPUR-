import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  LayoutDashboard,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  apiRequest,
  buildBatchHallTicketsPdfUrl,
  buildHallTicketPdfUrl,
  downloadAuthenticatedFile,
} from '../../lib/api';
import type {
  AuthUser,
  HallTicketCandidateStudent,
  HallTicketDashboardData,
  HallTicketExam,
  HallTicketRecord,
  HallTicketTimetableRow,
  SchoolClass,
  SchoolInfo,
} from '../../types/school';
import { OfficialSchoolHeader, SchoolEmblem } from '../SchoolArtwork';

type HallTicketSubTab = 'dashboard' | 'exams' | 'generate' | 'records';

const EXAM_TYPES = [
  'Unit Test',
  'First Terminal Examination',
  'Second Terminal Examination',
  'Mid-Term Examination',
  'Annual Examination',
  'Preparatory Examination',
  'Final Examination',
  'Other',
];

const DEFAULT_INSTRUCTIONS = [
  '1. Students must bring this Hall Ticket to every examination session.',
  '2. Report to the examination hall at least 15 minutes before the scheduled start time.',
  '3. Carry your own blue/black pens, pencils, eraser, and geometry box. Borrowing is not permitted.',
  '4. Electronic gadgets, calculators (unless permitted), and unfair means are strictly prohibited.',
  '5. Maintain complete discipline inside the examination hall and follow the invigilator’s instructions.',
].join('\n');

function computeDayName(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[dt.getUTCDay()] || '';
}

function formatDisplayDate(iso?: string | null): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

interface OfficialHallTicketCardProps {
  ticket: HallTicketRecord;
  schoolInfo: SchoolInfo | null;
}

function OfficialHallTicketCard({ ticket, schoolInfo }: OfficialHallTicketCardProps) {
  const schoolAddress =
    schoolInfo?.address ||
    'Sharnbasva Residential Public School, Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India';
  const schoolPhone = schoolInfo?.phone || '7795315210';
  const schoolMotto = schoolInfo?.motto || 'Quality Education, Strong Values, Bright Futures.';
  const instructionLines = (ticket.instructions || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div className="hall-ticket-print-page bg-white border-2 border-blue-900 rounded-lg p-4 sm:p-6 text-slate-900 max-w-[820px] mx-auto">
      {/* Official School Letterhead */}
      <div className="border-b-2 border-blue-900 pb-3 mb-3">
        <div className="max-w-3xl mx-auto">
          <OfficialSchoolHeader className="w-full" />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 px-1">
          <div className="flex items-center gap-2">
            <SchoolEmblem className="w-8 h-8 shrink-0" />
            <div>
              <p className="font-bold text-blue-950 text-xs">
                {schoolInfo?.full_name || 'SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR'}
              </p>
              <p className="text-[11px] text-slate-600">{schoolAddress}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-semibold text-blue-900 italic">{schoolMotto}</p>
            <p className="text-[11px] text-slate-600 tabular-nums">Contact: {schoolPhone}</p>
          </div>
        </div>
      </div>

      {/* Document Title Banner */}
      <div className="bg-blue-950 text-white text-center py-2 px-3 rounded">
        <h3 className="text-sm sm:text-base font-extrabold tracking-wide uppercase">
          EXAMINATION HALL TICKET
        </h3>
        <p className="text-xs text-blue-100 mt-0.5">
          {ticket.exam_name} ({ticket.exam_type}) · Academic Year {ticket.academic_year}
        </p>
      </div>

      {/* Ticket Meta Bar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded px-3 py-1.5">
        <span>
          <strong className="text-slate-700">Hall Ticket No:</strong>{' '}
          <span className="font-mono font-bold text-blue-950">{ticket.hall_ticket_number}</span>
        </span>
        <span>
          <strong className="text-slate-700">Issue Date:</strong>{' '}
          <span className="tabular-nums">{formatDisplayDate(ticket.issue_date)}</span>
        </span>
        <span>
          <strong className="text-slate-700">Exam Dates:</strong>{' '}
          <span className="tabular-nums">
            {formatDisplayDate(ticket.start_date)} to {formatDisplayDate(ticket.end_date)}
          </span>
        </span>
      </div>

      {/* Student Details & Photograph Box */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
        <div className="sm:col-span-9 border border-slate-300 rounded overflow-hidden">
          <table className="w-full text-xs">
            <tbody className="divide-y divide-slate-200">
              <tr>
                <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700 w-36">
                  Student Name
                </td>
                <td className="px-2.5 py-1.5 font-bold text-slate-950 uppercase">
                  {ticket.student_name}
                </td>
                <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700 w-28">
                  Roll Number
                </td>
                <td className="px-2.5 py-1.5 font-bold text-blue-950 tabular-nums">
                  {ticket.current_roll_number || ticket.roll_number_snapshot}
                </td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700">
                  Admission No.
                </td>
                <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900">
                  {ticket.admission_number || ticket.student_code}
                </td>
                <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700">
                  Class & Section
                </td>
                <td className="px-2.5 py-1.5 font-semibold text-slate-900">
                  {ticket.class_name} - {ticket.section}
                </td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700">
                  Father’s Name
                </td>
                <td className="px-2.5 py-1.5 text-slate-900">{ticket.father_name || '—'}</td>
                <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700">
                  Mother’s Name
                </td>
                <td className="px-2.5 py-1.5 text-slate-900">{ticket.mother_name || '—'}</td>
              </tr>
              {ticket.exam_center ? (
                <tr>
                  <td className="px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-700">
                    Exam Centre
                  </td>
                  <td colSpan={3} className="px-2.5 py-1.5 text-slate-900 font-medium">
                    {ticket.exam_center}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="sm:col-span-3 flex flex-col items-center justify-center">
          <div className="w-28 h-32 border-2 border-slate-400 rounded bg-slate-50 flex items-center justify-center overflow-hidden">
            {ticket.photo_url ? (
              <img
                src={ticket.photo_url}
                alt={`${ticket.student_name} photograph`}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-[10px] text-slate-500 text-center px-2 leading-snug">
                Affix Passport Size Photograph
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Subject-wise Examination Timetable */}
      <div className="mt-4">
        <h4 className="text-xs font-bold text-blue-950 uppercase tracking-wide mb-1.5">
          Subject-Wise Examination Timetable
        </h4>
        <div className="overflow-x-auto border border-slate-300 rounded">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-blue-950 text-white text-left">
                <th className="px-2 py-1.5 font-semibold w-10">Sl.</th>
                <th className="px-2 py-1.5 font-semibold">Subject</th>
                <th className="px-2 py-1.5 font-semibold">Code</th>
                <th className="px-2 py-1.5 font-semibold">Date</th>
                <th className="px-2 py-1.5 font-semibold">Day</th>
                <th className="px-2 py-1.5 font-semibold">Time</th>
                <th className="px-2 py-1.5 font-semibold text-right">Max Marks</th>
                <th className="px-2 py-1.5 font-semibold text-center w-24">Invigilator Sign</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {ticket.timetable.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-3 text-center text-slate-500">
                    Timetable not available.
                  </td>
                </tr>
              ) : (
                ticket.timetable.map((row, idx) => (
                  <tr key={`${row.subject_name}-${idx}`} className={idx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                    <td className="px-2 py-1.5 tabular-nums text-slate-600">{idx + 1}</td>
                    <td className="px-2 py-1.5 font-semibold text-slate-900">{row.subject_name}</td>
                    <td className="px-2 py-1.5 font-mono text-slate-600">{row.subject_code || '—'}</td>
                    <td className="px-2 py-1.5 tabular-nums">{formatDisplayDate(row.exam_date)}</td>
                    <td className="px-2 py-1.5">{row.exam_day || computeDayName(row.exam_date) || '—'}</td>
                    <td className="px-2 py-1.5 tabular-nums whitespace-nowrap">
                      {row.start_time} – {row.end_time}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-medium">{row.max_marks}</td>
                    <td className="px-2 py-1.5" />
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Examination Instructions */}
      {instructionLines.length > 0 && (
        <div className="mt-3.5 border border-slate-200 bg-slate-50/70 rounded p-3">
          <h4 className="text-[11px] font-bold text-blue-950 uppercase tracking-wide mb-1">
            Examination Instructions
          </h4>
          <ul className="space-y-0.5 text-[11px] text-slate-700 leading-relaxed">
            {instructionLines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Official Blank Signature Section (Never fake/generated signatures) */}
      <div className="mt-8 pt-4 grid grid-cols-3 gap-6 text-center text-xs">
        <div>
          <div className="border-b border-slate-500 h-8 mb-1.5" />
          <p className="font-semibold text-slate-800">Student Signature</p>
        </div>
        <div>
          <div className="border-b border-slate-500 h-8 mb-1.5" />
          <p className="font-semibold text-slate-800">Class Teacher</p>
        </div>
        <div>
          <div className="border-b border-slate-500 h-8 mb-1.5" />
          <p className="font-semibold text-slate-800">Headmaster & Seal</p>
        </div>
      </div>
    </div>
  );
}

export function HallTicketModule({ user }: { user: AuthUser }) {
  const isStudent = user.role === 'student';

  const [subTab, setSubTab] = useState<HallTicketSubTab>('dashboard');
  const [schoolInfo, setSchoolInfo] = useState<SchoolInfo | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [dashboard, setDashboard] = useState<HallTicketDashboardData | null>(null);
  const [exams, setExams] = useState<HallTicketExam[]>([]);
  const [records, setRecords] = useState<HallTicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Exam form state
  const [showExamForm, setShowExamForm] = useState(false);
  const [editingExamId, setEditingExamId] = useState<number | null>(null);
  const [examForm, setExamForm] = useState({
    exam_name: '',
    academic_year: '2026-2027',
    exam_type: 'Mid-Term Examination',
    class_id: '',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    issue_date: new Date().toISOString().slice(0, 10),
    exam_center: 'Sharnbasva Residential Public School, Hasnapur, Shorapur',
    instructions: DEFAULT_INSTRUCTIONS,
  });
  const [savingExam, setSavingExam] = useState(false);
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<number | null>(null);

  // Timetable editor state
  const [timetableExamId, setTimetableExamId] = useState<number | null>(null);
  const [timetableRows, setTimetableRows] = useState<HallTicketTimetableRow[]>([]);
  const [timetableLoading, setTimetableLoading] = useState(false);
  const [savingTimetable, setSavingTimetable] = useState(false);

  // Generation workspace state
  const [genExamId, setGenExamId] = useState<string>('');
  const [genMode, setGenMode] = useState<'all' | 'selected' | 'individual'>('all');
  const [genStudents, setGenStudents] = useState<HallTicketCandidateStudent[]>([]);
  const [genSubjectCount, setGenSubjectCount] = useState<number>(0);
  const [genLoading, setGenLoading] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [individualStudentId, setIndividualStudentId] = useState<string>('');
  const [rollEdits, setRollEdits] = useState<Record<number, string>>({});
  const [savingRollId, setSavingRollId] = useState<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genIssues, setGenIssues] = useState<
    Array<{ student_id: number; student_name: string; reason: string }>
  >([]);

  // Generated hall tickets management filters & selection
  const [recordSearch, setRecordSearch] = useState('');
  const [recordExamFilter, setRecordExamFilter] = useState('');
  const [recordClassFilter, setRecordClassFilter] = useState('All');
  const [recordSectionFilter, setRecordSectionFilter] = useState('All');
  const [selectedTicketIds, setSelectedTicketIds] = useState<number[]>([]);
  const [confirmDeleteTicketId, setConfirmDeleteTicketId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Preview & Print state
  const [previewTicket, setPreviewTicket] = useState<HallTicketRecord | null>(null);
  const [printTickets, setPrintTickets] = useState<HallTicketRecord[]>([]);

  const canManage = useMemo(() => {
    if (dashboard) return dashboard.canManage;
    if (user.role === 'admin') return true;
    const desig = (user.designation || '').toLowerCase();
    return (
      user.role === 'teacher' &&
      (desig.includes('principal') || desig.includes('headmaster') || desig.includes('examination'))
    );
  }, [dashboard, user]);

  const loadCoreData = useCallback(async () => {
    setLoading(true);
    try {
      const aboutRes = await apiRequest<{ schoolInfo: SchoolInfo }>('/api/about');
      setSchoolInfo(aboutRes.schoolInfo);

      if (isStudent) {
        const recRes = await apiRequest<{ records: HallTicketRecord[] }>('/api/hall-tickets/records');
        setRecords(recRes.records);
      } else {
        const [dashRes, examsRes, classesRes, recRes] = await Promise.all([
          apiRequest<HallTicketDashboardData>('/api/hall-tickets/dashboard'),
          apiRequest<{ exams: HallTicketExam[] }>('/api/hall-tickets/exams'),
          apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
          apiRequest<{ records: HallTicketRecord[] }>('/api/hall-tickets/records'),
        ]);
        setDashboard(dashRes);
        setExams(examsRes.exams);
        setClasses(classesRes.classes);
        setRecords(recRes.records);

        if (!genExamId && examsRes.exams.length > 0) {
          setGenExamId(String(examsRes.exams[0].id));
        }
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Hall Ticket module data.',
      });
    } finally {
      setLoading(false);
    }
  }, [isStudent, genExamId]);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  const loadGenerationStudents = useCallback(async (examIdStr: string) => {
    if (!examIdStr) {
      setGenStudents([]);
      setGenSubjectCount(0);
      return;
    }
    setGenLoading(true);
    setGenIssues([]);
    try {
      const res = await apiRequest<{
        exam: HallTicketExam;
        subjectCount: number;
        students: HallTicketCandidateStudent[];
      }>(`/api/hall-tickets/exams/${examIdStr}/students`);
      setGenStudents(res.students);
      setGenSubjectCount(res.subjectCount);
      setSelectedStudentIds(res.students.filter((s) => s.is_eligible).map((s) => s.id));
      const rolls: Record<number, string> = {};
      for (const s of res.students) {
        rolls[s.id] = s.roll_number > 0 ? String(s.roll_number) : '';
      }
      setRollEdits(rolls);
      if (res.students.length > 0) {
        setIndividualStudentId(String(res.students[0].id));
      } else {
        setIndividualStudentId('');
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to fetch class students.',
      });
    } finally {
      setGenLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isStudent && subTab === 'generate' && genExamId) {
      loadGenerationStudents(genExamId);
    }
  }, [isStudent, subTab, genExamId, loadGenerationStudents]);

  const openTimetableEditor = async (examId: number) => {
    setTimetableExamId(examId);
    setTimetableLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        entries: HallTicketTimetableRow[];
        timetableVersion: number;
        outdatedHallTickets: number;
      }>(`/api/hall-tickets/exams/${examId}/timetable`);
      if (res.entries.length > 0) {
        setTimetableRows(res.entries);
      } else {
        const ex = exams.find((e) => e.id === examId);
        const startDt = ex?.start_date || new Date().toISOString().slice(0, 10);
        setTimetableRows([
          {
            subject_name: '',
            subject_code: '',
            exam_date: startDt,
            exam_day: computeDayName(startDt),
            start_time: '10:00 AM',
            end_time: '01:00 PM',
            max_marks: 100,
          },
        ]);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load examination timetable.',
      });
    } finally {
      setTimetableLoading(false);
    }
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExam(true);
    setFeedback(null);
    try {
      if (editingExamId) {
        await apiRequest(`/api/hall-tickets/exams/${editingExamId}`, {
          method: 'PUT',
          body: {
            ...examForm,
            class_id: Number(examForm.class_id),
          },
        });
        setFeedback({ type: 'success', text: 'Examination updated successfully.' });
      } else {
        const created = await apiRequest<{ exam: HallTicketExam }>('/api/hall-tickets/exams', {
          method: 'POST',
          body: {
            ...examForm,
            class_id: Number(examForm.class_id),
          },
        });
        setFeedback({
          type: 'success',
          text: `Examination "${created.exam.exam_name}" created. Now enter its subject-wise timetable below.`,
        });
        setGenExamId(String(created.exam.id));
        setTimetableExamId(created.exam.id);
        setTimetableRows([
          {
            subject_name: '',
            subject_code: '',
            exam_date: created.exam.start_date,
            exam_day: computeDayName(created.exam.start_date),
            start_time: '10:00 AM',
            end_time: '01:00 PM',
            max_marks: 100,
          },
        ]);
      }
      setShowExamForm(false);
      setEditingExamId(null);
      await loadCoreData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save examination.',
      });
    } finally {
      setSavingExam(false);
    }
  };

  const handleDeleteExam = async (examId: number) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/hall-tickets/exams/${examId}`, { method: 'DELETE' });
      setConfirmDeleteExamId(null);
      if (timetableExamId === examId) setTimetableExamId(null);
      if (genExamId === String(examId)) setGenExamId('');
      setFeedback({ type: 'success', text: 'Examination and its hall tickets were removed.' });
      await loadCoreData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete examination.',
      });
    }
  };

  const handleSaveTimetable = async () => {
    if (!timetableExamId) return;
    const validRows = timetableRows.filter((r) => r.subject_name.trim() !== '');
    if (validRows.length === 0) {
      setFeedback({ type: 'error', text: 'Please add at least one subject row before saving.' });
      return;
    }
    setSavingTimetable(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        entries: HallTicketTimetableRow[];
        timetableVersion: number;
        affectedHallTickets: number;
      }>(`/api/hall-tickets/exams/${timetableExamId}/timetable`, {
        method: 'PUT',
        body: { entries: validRows },
      });
      setTimetableRows(res.entries);
      setFeedback({
        type: res.affectedHallTickets > 0 ? 'info' : 'success',
        text:
          res.affectedHallTickets > 0
            ? `Timetable saved (${res.entries.length} subjects). ${res.affectedHallTickets} previously generated hall ticket(s) are now flagged for regeneration.`
            : `Examination timetable saved with ${res.entries.length} subject(s). You can now generate Hall Tickets.`,
      });
      await loadCoreData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save timetable.',
      });
    } finally {
      setSavingTimetable(false);
    }
  };

  const handleSaveRollNumber = async (studentId: number) => {
    const raw = (rollEdits[studentId] || '').trim();
    const num = Number(raw);
    if (!Number.isInteger(num) || num < 1) {
      setFeedback({ type: 'error', text: 'Please enter a valid positive whole roll number.' });
      return;
    }
    setSavingRollId(studentId);
    setFeedback(null);
    try {
      await apiRequest(`/api/hall-tickets/students/${studentId}/roll-number`, {
        method: 'PUT',
        body: { roll_number: num },
      });
      setFeedback({ type: 'success', text: `Roll number updated to ${num} in student database.` });
      await loadGenerationStudents(genExamId);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update roll number.',
      });
    } finally {
      setSavingRollId(null);
    }
  };

  const handleGenerateHallTickets = async (regenerate: boolean) => {
    if (!genExamId) {
      setFeedback({ type: 'error', text: 'Please select an Examination first.' });
      return;
    }
    let studentIds: number[] = [];
    if (genMode === 'individual') {
      if (!individualStudentId) {
        setFeedback({ type: 'error', text: 'Please select a student.' });
        return;
      }
      studentIds = [Number(individualStudentId)];
    } else if (genMode === 'selected') {
      if (selectedStudentIds.length === 0) {
        setFeedback({ type: 'error', text: 'Please select at least one student from the list.' });
        return;
      }
      studentIds = selectedStudentIds;
    }

    setGenerating(true);
    setFeedback(null);
    setGenIssues([]);
    try {
      const res = await apiRequest<{
        generatedCount: number;
        regeneratedCount: number;
        skippedExistingCount: number;
        issueCount: number;
        issues: Array<{ student_id: number; student_name: string; reason: string }>;
        ticketIds: number[];
      }>('/api/hall-tickets/generate', {
        method: 'POST',
        body: {
          ht_exam_id: Number(genExamId),
          mode: genMode,
          student_ids: studentIds,
          regenerate,
        },
      });
      setGenIssues(res.issues || []);
      const parts: string[] = [];
      if (res.generatedCount > 0) parts.push(`${res.generatedCount} generated`);
      if (res.regeneratedCount > 0) parts.push(`${res.regeneratedCount} regenerated`);
      if (res.skippedExistingCount > 0)
        parts.push(`${res.skippedExistingCount} already existed (duplicates prevented)`);
      if (res.issueCount > 0) parts.push(`${res.issueCount} skipped due to validation issues`);
      setFeedback({
        type: 'success',
        text: `Hall ticket processing completed: ${parts.join(', ')}.`,
      });
      await Promise.all([loadCoreData(), loadGenerationStudents(genExamId)]);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate hall tickets.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateSingleTicket = async (ticket: HallTicketRecord) => {
    setFeedback(null);
    try {
      await apiRequest('/api/hall-tickets/generate', {
        method: 'POST',
        body: {
          ht_exam_id: ticket.ht_exam_id,
          mode: 'individual',
          student_ids: [ticket.student_id],
          regenerate: true,
        },
      });
      setFeedback({
        type: 'success',
        text: `Hall ticket ${ticket.hall_ticket_number} regenerated cleanly with latest data.`,
      });
      await loadCoreData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to regenerate hall ticket.',
      });
    }
  };

  const handleDeleteTicket = async (ticketId: number) => {
    try {
      await apiRequest(`/api/hall-tickets/records/${ticketId}`, { method: 'DELETE' });
      setConfirmDeleteTicketId(null);
      setSelectedTicketIds((prev) => prev.filter((id) => id !== ticketId));
      setFeedback({ type: 'success', text: 'Hall ticket record deleted.' });
      await loadCoreData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete hall ticket.',
      });
    }
  };

  const handleDownloadSinglePdf = async (ticket: HallTicketRecord) => {
    const key = `single-${ticket.id}`;
    setDownloadingId(key);
    setFeedback(null);
    try {
      const url = buildHallTicketPdfUrl(ticket.id);
      const fname = `SBR_Hall_Ticket_${ticket.admission_number || ticket.student_code}_${ticket.exam_name}.pdf`;
      await downloadAuthenticatedFile(url, fname);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to download Hall Ticket PDF.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadBatchPdf = async (params: {
    ids?: number[];
    ht_exam_id?: number;
    label: string;
  }) => {
    const key = params.ht_exam_id ? `exam-${params.ht_exam_id}` : 'batch-selected';
    setDownloadingId(key);
    setFeedback(null);
    try {
      const url = buildBatchHallTicketsPdfUrl({
        ids: params.ids && params.ids.length > 0 ? params.ids.join(',') : undefined,
        ht_exam_id: params.ht_exam_id,
      });
      await downloadAuthenticatedFile(url, `SBR_Hall_Tickets_${params.label}.pdf`);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to download batch Hall Tickets PDF.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const triggerDirectPrint = (ticketsToPrint: HallTicketRecord[]) => {
    if (ticketsToPrint.length === 0) {
      setFeedback({ type: 'error', text: 'No hall tickets selected to print.' });
      return;
    }
    setPrintTickets(ticketsToPrint);
    setTimeout(() => {
      window.print();
    }, 250);
  };

  const uniqueClassNames = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => set.add(r.class_name));
    return ['All', ...Array.from(set)];
  }, [records]);

  const uniqueSections = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => {
      if (recordClassFilter === 'All' || r.class_name === recordClassFilter) {
        set.add(r.section);
      }
    });
    return ['All', ...Array.from(set)];
  }, [records, recordClassFilter]);

  const filteredRecords = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    return records.filter((r) => {
      if (recordExamFilter && String(r.ht_exam_id) !== recordExamFilter) return false;
      if (recordClassFilter !== 'All' && r.class_name !== recordClassFilter) return false;
      if (recordSectionFilter !== 'All' && r.section !== recordSectionFilter) return false;
      if (q) {
        const hay = `${r.student_name} ${r.admission_number} ${r.student_code} ${r.hall_ticket_number} ${r.exam_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, recordExamFilter, recordClassFilter, recordSectionFilter, recordSearch]);

  // ==================== STUDENT SELF-SERVICE HALL TICKET VIEW ====================
  if (isStudent) {
    return (
      <div className="space-y-6">
        <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">My Examination Hall Tickets</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              View, download PDF, or print your official issued hall tickets
            </p>
          </div>
          <button
            type="button"
            onClick={loadCoreData}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg self-start cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`no-print p-3.5 rounded-lg border text-sm ${
              feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {loading ? (
          <div className="no-print h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
        ) : records.length === 0 ? (
          <div className="no-print bg-white border border-slate-200 rounded-xl p-10 text-center">
            <Ticket className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-900">No Hall Tickets Issued Yet</h3>
            <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
              Your examination hall ticket will appear here automatically once issued by the school
              examination office.
            </p>
          </div>
        ) : (
          <div className="no-print space-y-6">
            {records.map((ticket) => (
              <div key={ticket.id} className="space-y-3">
                <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">{ticket.exam_name}</p>
                    <p className="text-xs text-slate-500">
                      {ticket.hall_ticket_number} · {formatDisplayDate(ticket.start_date)} to{' '}
                      {formatDisplayDate(ticket.end_date)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={downloadingId === `single-${ticket.id}`}
                      onClick={() => handleDownloadSinglePdf(ticket)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {downloadingId === `single-${ticket.id}` ? 'Downloading...' : 'Download PDF'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerDirectPrint([ticket])}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print</span>
                    </button>
                  </div>
                </div>
                <OfficialHallTicketCard ticket={ticket} schoolInfo={schoolInfo} />
              </div>
            ))}
          </div>
        )}

        {/* Print-only container */}
        <div className="print-only space-y-6">
          {printTickets.map((t) => (
            <OfficialHallTicketCard key={t.id} ticket={t} schoolInfo={schoolInfo} />
          ))}
        </div>
      </div>
    );
  }

  // ==================== ADMIN / PRINCIPAL / TEACHER HALL TICKET CONSOLE ====================
  const activeTimetableExam = exams.find((e) => e.id === timetableExamId) || null;
  const selectedGenExam = exams.find((e) => String(e.id) === genExamId) || null;

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Hall Ticket Generation</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Setup examinations, enter subject-wise timetables, validate students from existing
              records, and generate official A4 hall tickets
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setSubTab('exams');
                  setEditingExamId(null);
                  setExamForm({
                    exam_name: '',
                    academic_year: '2026-2027',
                    exam_type: 'Mid-Term Examination',
                    class_id: classes[0] ? String(classes[0].id) : '',
                    start_date: new Date().toISOString().slice(0, 10),
                    end_date: new Date().toISOString().slice(0, 10),
                    issue_date: new Date().toISOString().slice(0, 10),
                    exam_center: 'Sharnbasva Residential Public School, Hasnapur, Shorapur',
                    instructions: DEFAULT_INSTRUCTIONS,
                  });
                  setShowExamForm(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Create New Examination</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadCoreData}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: 'dashboard' as const, label: 'Dashboard', icon: LayoutDashboard },
            { id: 'exams' as const, label: 'Exams & Timetable', icon: ClipboardList },
            ...(canManage
              ? [{ id: 'generate' as const, label: 'Generate Hall Tickets', icon: Ticket }]
              : []),
            {
              id: 'records' as const,
              label: `Generated Hall Tickets (${records.length})`,
              icon: Users,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-950 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-lg border text-sm flex items-start justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : feedback.type === 'info'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ==================== SUB-TAB A: DASHBOARD ==================== */}
        {subTab === 'dashboard' && (
          <div className="space-y-6">
            {loading || !dashboard ? (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Total Active Students</p>
                    <p className="mt-1 text-2xl font-bold text-blue-950 tabular-nums">
                      {dashboard.summary.totalStudents}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Across {dashboard.summary.totalClasses} classes
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Hall Tickets Generated</p>
                    <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                      {dashboard.summary.totalGenerated}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Across {dashboard.summary.totalExams} exam(s)
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Pending Hall Tickets</p>
                    <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                      {dashboard.summary.totalPending}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">Not yet generated</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <p className="text-xs font-medium text-slate-500">Latest Examination</p>
                    <p className="mt-1 text-sm font-bold text-slate-900 truncate">
                      {dashboard.summary.latestExamName || 'No exam configured'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {dashboard.summary.latestExamDates || 'Create an examination to begin'}
                    </p>
                  </div>
                </div>

                {/* Quick Actions Bar */}
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-bold text-slate-900 mb-3">Quick Actions</h3>
                  <div className="flex flex-wrap gap-2.5">
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSubTab('exams');
                            setEditingExamId(null);
                            setExamForm({
                              exam_name: '',
                              academic_year: '2026-2027',
                              exam_type: 'Mid-Term Examination',
                              class_id: classes[0] ? String(classes[0].id) : '',
                              start_date: new Date().toISOString().slice(0, 10),
                              end_date: new Date().toISOString().slice(0, 10),
                              issue_date: new Date().toISOString().slice(0, 10),
                              exam_center: 'Sharnbasva Residential Public School, Hasnapur, Shorapur',
                              instructions: DEFAULT_INSTRUCTIONS,
                            });
                            setShowExamForm(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create Examination</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubTab('generate')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <Ticket className="w-3.5 h-3.5" />
                          <span>Generate Hall Tickets</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setSubTab('records')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Generated Hall Tickets</span>
                    </button>
                    {records.length > 0 && (
                      <button
                        type="button"
                        onClick={() => triggerDirectPrint(records)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print All Generated ({records.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Class-wise Hall Ticket Status */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      Class-Wise Hall Ticket Status
                    </h3>
                    <span className="text-xs text-slate-500">
                      Connected directly to existing Students & Classes database
                    </span>
                  </div>
                  {dashboard.classStatus.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      No hall ticket examinations created yet. Click “Create New Examination” to set
                      up an exam and its timetable.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                            <th className="px-4 py-3">Examination</th>
                            <th className="px-4 py-3">Class & Section</th>
                            <th className="px-4 py-3">Exam Dates</th>
                            <th className="px-4 py-3 text-center">Subjects</th>
                            <th className="px-4 py-3 text-center">Eligible</th>
                            <th className="px-4 py-3 text-center">Generated</th>
                            <th className="px-4 py-3 text-center">Pending</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {dashboard.classStatus.map((row) => (
                            <tr key={row.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-slate-900">{row.exam_name}</p>
                                <p className="text-xs text-slate-500">
                                  {row.exam_type} · {row.academic_year}
                                </p>
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-800">
                                {row.class_name} - {row.section}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {formatDisplayDate(row.start_date)} to {formatDisplayDate(row.end_date)}
                              </td>
                              <td className="px-4 py-3 text-center tabular-nums">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                                    (row.subject_count || 0) > 0
                                      ? 'bg-blue-50 text-blue-800'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {row.subject_count || 0}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-center tabular-nums font-medium">
                                {row.eligible_students || 0}
                              </td>
                              <td className="px-4 py-3 text-center tabular-nums font-semibold text-emerald-700">
                                {row.generated_count || 0}
                              </td>
                              <td className="px-4 py-3 text-center tabular-nums font-semibold text-amber-700">
                                {row.pending_count || 0}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {canManage && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setGenExamId(String(row.id));
                                        setSubTab('generate');
                                      }}
                                      className="px-2.5 py-1 text-xs font-semibold bg-blue-50 text-blue-800 hover:bg-blue-100 rounded cursor-pointer"
                                    >
                                      Generate
                                    </button>
                                  )}
                                  {(row.generated_count || 0) > 0 && (
                                    <button
                                      type="button"
                                      disabled={downloadingId === `exam-${row.id}`}
                                      onClick={() =>
                                        handleDownloadBatchPdf({
                                          ht_exam_id: row.id,
                                          label: `${row.class_name}_${row.section}_${row.exam_name}`,
                                        })
                                      }
                                      className="px-2.5 py-1 text-xs font-semibold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 rounded cursor-pointer"
                                    >
                                      {downloadingId === `exam-${row.id}` ? 'PDF...' : 'Class PDF'}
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
              </>
            )}
          </div>
        )}

        {/* ==================== SUB-TAB B & E: EXAMS & TIMETABLE ==================== */}
        {subTab === 'exams' && (
          <div className="space-y-6">
            {showExamForm && canManage && (
              <form
                onSubmit={handleSaveExam}
                className="bg-white border border-blue-200 rounded-xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <h3 className="text-base font-bold text-slate-900">
                    {editingExamId ? 'Edit Examination Setup' : 'Create New Examination'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExamForm(false);
                      setEditingExamId(null);
                    }}
                    className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                    aria-label="Close form"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Examination Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. First Terminal Examination 2026"
                      value={examForm.exam_name}
                      onChange={(e) => setExamForm({ ...examForm, exam_name: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Examination Type *
                    </label>
                    <select
                      value={examForm.exam_type}
                      onChange={(e) => setExamForm({ ...examForm, exam_type: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {EXAM_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Academic Year *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="2026-2027"
                      value={examForm.academic_year}
                      onChange={(e) => setExamForm({ ...examForm, academic_year: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Class & Section *
                    </label>
                    <select
                      required
                      value={examForm.class_id}
                      onChange={(e) => setExamForm({ ...examForm, class_id: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Class & Section</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} - Section {c.section} ({c.student_count ?? 0} students)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Exam Start Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={examForm.start_date}
                      onChange={(e) => setExamForm({ ...examForm, start_date: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Exam End Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={examForm.end_date}
                      onChange={(e) => setExamForm({ ...examForm, end_date: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Hall Ticket Issue Date
                    </label>
                    <input
                      type="date"
                      value={examForm.issue_date}
                      onChange={(e) => setExamForm({ ...examForm, issue_date: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Examination Centre (Optional)
                    </label>
                    <input
                      type="text"
                      value={examForm.exam_center}
                      onChange={(e) => setExamForm({ ...examForm, exam_center: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Examination Instructions (Printed on Hall Ticket — one per line)
                  </label>
                  <textarea
                    rows={4}
                    value={examForm.instructions}
                    onChange={(e) => setExamForm({ ...examForm, instructions: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExamForm(false);
                      setEditingExamId(null);
                    }}
                    className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingExam}
                    className="inline-flex items-center gap-2 px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{savingExam ? 'Saving...' : editingExamId ? 'Update Exam' : 'Save Examination'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Examinations List */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Configured Examinations ({exams.length})
                </h3>
                <span className="text-xs text-slate-500">
                  Select “Timetable” to add or edit subjects before generating Hall Tickets
                </span>
              </div>
              {exams.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No examinations configured yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {exams.map((ex) => (
                    <div
                      key={ex.id}
                      className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900">{ex.exam_name}</h4>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-800">
                            {ex.class_name} - {ex.section}
                          </span>
                          <span className="text-xs text-slate-500">
                            {ex.exam_type} · {ex.academic_year}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1 tabular-nums">
                          Dates: {formatDisplayDate(ex.start_date)} to {formatDisplayDate(ex.end_date)}{' '}
                          · Subjects: <strong>{ex.subject_count || 0}</strong> · Generated:{' '}
                          <strong>{ex.generated_count || 0}</strong> / {ex.eligible_students || 0}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openTimetableEditor(ex.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                          <span>Timetable ({ex.subject_count || 0})</span>
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setGenExamId(String(ex.id));
                                setSubTab('generate');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              <Ticket className="w-3.5 h-3.5" />
                              <span>Generate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExamId(ex.id);
                                setExamForm({
                                  exam_name: ex.exam_name,
                                  academic_year: ex.academic_year,
                                  exam_type: ex.exam_type,
                                  class_id: String(ex.class_id),
                                  start_date: ex.start_date,
                                  end_date: ex.end_date,
                                  issue_date: ex.issue_date || new Date().toISOString().slice(0, 10),
                                  exam_center: ex.exam_center || '',
                                  instructions: ex.instructions || DEFAULT_INSTRUCTIONS,
                                });
                                setShowExamForm(true);
                              }}
                              className="p-1.5 text-slate-600 hover:text-blue-800 rounded cursor-pointer"
                              aria-label="Edit examination"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            {confirmDeleteExamId === ex.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteExam(ex.id)}
                                  className="px-2 py-1 text-xs font-semibold bg-rose-600 text-white rounded cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteExamId(null)}
                                  className="px-2 py-1 text-xs text-slate-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteExamId(ex.id)}
                                className="p-1.5 text-slate-500 hover:text-rose-700 rounded cursor-pointer"
                                aria-label="Delete examination"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Subject-wise Timetable Editor */}
            {activeTimetableExam && (
              <div className="bg-white border-2 border-blue-200 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Subject-Wise Timetable: {activeTimetableExam.exam_name} (
                      {activeTimetableExam.class_name} - {activeTimetableExam.section})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Updating the timetable automatically flags existing hall tickets so you can
                      regenerate them cleanly without duplicates.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTimetableExamId(null)}
                    className="p-1 text-slate-500 hover:text-slate-900 self-start cursor-pointer"
                    aria-label="Close timetable editor"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {timetableLoading ? (
                  <div className="h-32 bg-slate-50 rounded-lg animate-pulse" />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-600">
                            <th className="px-2 py-2">Subject Name *</th>
                            <th className="px-2 py-2">Code (Opt)</th>
                            <th className="px-2 py-2">Exam Date *</th>
                            <th className="px-2 py-2">Day</th>
                            <th className="px-2 py-2">Start Time *</th>
                            <th className="px-2 py-2">End Time *</th>
                            <th className="px-2 py-2 w-24">Max Marks *</th>
                            {canManage && <th className="px-2 py-2 w-10" />}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {timetableRows.map((row, idx) => (
                            <tr key={idx}>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  placeholder="e.g. Mathematics"
                                  value={row.subject_name}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = { ...next[idx], subject_name: e.target.value };
                                    setTimetableRows(next);
                                  }}
                                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  placeholder="MAT101"
                                  value={row.subject_code}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = { ...next[idx], subject_code: e.target.value };
                                    setTimetableRows(next);
                                  }}
                                  className="w-24 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="date"
                                  disabled={!canManage}
                                  value={row.exam_date}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = {
                                      ...next[idx],
                                      exam_date: e.target.value,
                                      exam_day: computeDayName(e.target.value),
                                    };
                                    setTimetableRows(next);
                                  }}
                                  className="px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  value={row.exam_day}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = { ...next[idx], exam_day: e.target.value };
                                    setTimetableRows(next);
                                  }}
                                  className="w-24 px-2 py-1.5 border border-slate-200 bg-slate-50 rounded text-xs"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  placeholder="10:00 AM"
                                  value={row.start_time}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = { ...next[idx], start_time: e.target.value };
                                    setTimetableRows(next);
                                  }}
                                  className="w-24 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="text"
                                  disabled={!canManage}
                                  placeholder="01:00 PM"
                                  value={row.end_time}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = { ...next[idx], end_time: e.target.value };
                                    setTimetableRows(next);
                                  }}
                                  className="w-24 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              <td className="p-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={1000}
                                  disabled={!canManage}
                                  value={row.max_marks}
                                  onChange={(e) => {
                                    const next = [...timetableRows];
                                    next[idx] = {
                                      ...next[idx],
                                      max_marks: Number(e.target.value) || 100,
                                    };
                                    setTimetableRows(next);
                                  }}
                                  className="w-20 px-2 py-1.5 border border-slate-300 rounded text-xs"
                                />
                              </td>
                              {canManage && (
                                <td className="p-1.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setTimetableRows(timetableRows.filter((_, i) => i !== idx))
                                    }
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    aria-label="Remove subject row"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {canManage && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            const lastDate =
                              timetableRows[timetableRows.length - 1]?.exam_date ||
                              activeTimetableExam.start_date;
                            setTimetableRows([
                              ...timetableRows,
                              {
                                subject_name: '',
                                subject_code: '',
                                exam_date: lastDate,
                                exam_day: computeDayName(lastDate),
                                start_time: '10:00 AM',
                                end_time: '01:00 PM',
                                max_marks: 100,
                              },
                            ]);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Subject Row</span>
                        </button>

                        <button
                          type="button"
                          disabled={savingTimetable}
                          onClick={handleSaveTimetable}
                          className="inline-flex items-center gap-2 px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
                        >
                          <Save className="w-4 h-4" />
                          <span>{savingTimetable ? 'Saving Timetable...' : 'Save Exam Timetable'}</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== SUB-TAB C, F & H: GENERATE HALL TICKETS ==================== */}
        {subTab === 'generate' && canManage && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    1. Select Examination (Class & Section)
                  </label>
                  <select
                    value={genExamId}
                    onChange={(e) => setGenExamId(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Examination...</option>
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.exam_name} — {ex.class_name} - {ex.section} ({ex.subject_count || 0}{' '}
                        subjects)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    2. Student Selection Mode
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'all' as const, label: 'All Students in Class' },
                      { id: 'selected' as const, label: 'Selected Students' },
                      { id: 'individual' as const, label: 'Individual Student' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setGenMode(m.id)}
                        className={`px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                          genMode === m.id
                            ? 'bg-blue-950 text-white border-blue-950'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {genMode === 'individual' && genStudents.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Choose Individual Student
                  </label>
                  <select
                    value={individualStudentId}
                    onChange={(e) => setIndividualStudentId(e.target.value)}
                    className="w-full sm:max-w-md px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {genStudents.map((st) => (
                      <option key={st.id} value={st.id}>
                        Roll #{st.roll_number || '—'} · {st.full_name} ({st.admission_number})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedGenExam && genSubjectCount === 0 && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>
                      Timetable has not been entered for <strong>{selectedGenExam.exam_name}</strong>.
                      Hall ticket generation requires a subject-wise timetable first.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSubTab('exams');
                      openTimetableEditor(selectedGenExam.id);
                    }}
                    className="px-3 py-1.5 bg-amber-800 text-white font-semibold rounded cursor-pointer"
                  >
                    Enter Timetable Now
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={generating || !genExamId || genSubjectCount === 0}
                  onClick={() => handleGenerateHallTickets(false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <Ticket className="w-4 h-4" />
                  <span>{generating ? 'Generating...' : 'Generate Hall Tickets'}</span>
                </button>
                <button
                  type="button"
                  disabled={generating || !genExamId || genSubjectCount === 0}
                  onClick={() => handleGenerateHallTickets(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Regenerate Existing (Update In Place)</span>
                </button>
              </div>
            </div>

            {genIssues.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1.5">
                <p className="text-xs font-bold text-amber-900">
                  Validation Skipped Students ({genIssues.length})
                </p>
                <ul className="text-xs text-amber-800 space-y-1">
                  {genIssues.map((iss) => (
                    <li key={iss.student_id}>
                      <strong>{iss.student_name}:</strong> {iss.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Existing Students Validation & Roll Number Assignment Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Students in Selected Class ({genStudents.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Fetched automatically from the existing Students database. Assign any missing
                    roll numbers directly below.
                  </p>
                </div>
                {genMode === 'selected' && genStudents.length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedStudentIds(genStudents.filter((s) => s.is_eligible).map((s) => s.id))
                      }
                      className="text-blue-700 font-semibold hover:underline cursor-pointer"
                    >
                      Select Eligible
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedStudentIds([])}
                      className="text-slate-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {genLoading ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Loading class students...
                </div>
              ) : !genExamId ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Select an examination above to load its students.
                </div>
              ) : genStudents.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No students are currently enrolled in this class/section.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                        {genMode === 'selected' && <th className="px-3 py-3 w-10">Pick</th>}
                        <th className="px-3 py-3">Admission No.</th>
                        <th className="px-3 py-3">Student Name</th>
                        <th className="px-3 py-3">Father’s Name</th>
                        <th className="px-3 py-3">Roll Number</th>
                        <th className="px-3 py-3">Validation & Ticket Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {genStudents.map((st) => (
                        <tr key={st.id} className="hover:bg-slate-50/70">
                          {genMode === 'selected' && (
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={selectedStudentIds.includes(st.id)}
                                disabled={!st.is_eligible}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedStudentIds((prev) => [...prev, st.id]);
                                  } else {
                                    setSelectedStudentIds((prev) => prev.filter((id) => id !== st.id));
                                  }
                                }}
                                className="w-4 h-4 rounded border-slate-300"
                              />
                            </td>
                          )}
                          <td className="px-3 py-2.5 font-mono text-xs text-slate-700">
                            {st.admission_number}
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {st.full_name}
                            <span className="block text-[11px] font-normal text-slate-500">
                              Status: {st.status}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 text-xs">
                            {st.father_name || '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                value={rollEdits[st.id] ?? ''}
                                onChange={(e) =>
                                  setRollEdits((prev) => ({ ...prev, [st.id]: e.target.value }))
                                }
                                placeholder="Roll #"
                                className="w-20 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums"
                              />
                              {String(st.roll_number || '') !== (rollEdits[st.id] ?? '') && (
                                <button
                                  type="button"
                                  disabled={savingRollId === st.id}
                                  onClick={() => handleSaveRollNumber(st.id)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-blue-700 text-white rounded cursor-pointer"
                                >
                                  {savingRollId === st.id ? '...' : 'Save'}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            {st.validation_errors.length > 0 ? (
                              <div className="space-y-0.5 text-rose-700">
                                {st.validation_errors.map((err, i) => (
                                  <p key={i} className="flex items-center gap-1">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{err}</span>
                                  </p>
                                ))}
                              </div>
                            ) : st.hall_ticket_id ? (
                              <div className="space-y-0.5">
                                <p className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Generated ({st.hall_ticket_number})</span>
                                </p>
                                {st.needs_regeneration && (
                                  <p className="text-amber-700 font-medium">
                                    Timetable/roll changed — click “Regenerate Existing” to update
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Ready to Generate</span>
                              </p>
                            )}
                            {st.validation_warnings.length > 0 && (
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                Note: {st.validation_warnings.join('; ')}
                              </p>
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

        {/* ==================== SUB-TAB G: GENERATED HALL TICKETS MANAGEMENT ==================== */}
        {subTab === 'records' && (
          <div className="space-y-4">
            {/* Search & Filters */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={recordSearch}
                    onChange={(e) => setRecordSearch(e.target.value)}
                    placeholder="Search name, admission no., HT no..."
                    className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <select
                  value={recordExamFilter}
                  onChange={(e) => setRecordExamFilter(e.target.value)}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Examinations</option>
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.exam_name} ({ex.class_name}-{ex.section})
                    </option>
                  ))}
                </select>
                <select
                  value={recordClassFilter}
                  onChange={(e) => {
                    setRecordClassFilter(e.target.value);
                    setRecordSectionFilter('All');
                  }}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {uniqueClassNames.map((cn) => (
                    <option key={cn} value={cn}>
                      {cn === 'All' ? 'All Classes' : cn}
                    </option>
                  ))}
                </select>
                <select
                  value={recordSectionFilter}
                  onChange={(e) => setRecordSectionFilter(e.target.value)}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {uniqueSections.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec === 'All' ? 'All Sections' : `Section ${sec}`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Batch PDF / Multi-Print Bar */}
              {filteredRecords.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span>
                      Showing <strong>{filteredRecords.length}</strong> hall ticket(s)
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTicketIds(filteredRecords.map((r) => r.id))}
                      className="text-blue-700 font-semibold hover:underline cursor-pointer"
                    >
                      Select All Shown
                    </button>
                    {selectedTicketIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedTicketIds([])}
                        className="text-slate-500 hover:underline cursor-pointer"
                      >
                        Clear ({selectedTicketIds.length})
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={downloadingId === 'batch-selected'}
                      onClick={() => {
                        const ids =
                          selectedTicketIds.length > 0
                            ? selectedTicketIds
                            : filteredRecords.map((r) => r.id);
                        handleDownloadBatchPdf({
                          ids,
                          label: `${ids.length}_Tickets`,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {downloadingId === 'batch-selected'
                          ? 'Preparing PDF...'
                          : selectedTicketIds.length > 0
                          ? `Download Selected PDF (${selectedTicketIds.length})`
                          : `Download All Shown PDF (${filteredRecords.length})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const toPrint =
                          selectedTicketIds.length > 0
                            ? filteredRecords.filter((r) => selectedTicketIds.includes(r.id))
                            : filteredRecords;
                        triggerDirectPrint(toPrint);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>
                        {selectedTicketIds.length > 0
                          ? `Print Selected (${selectedTicketIds.length})`
                          : `Print All Shown (${filteredRecords.length})`}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Records Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {filteredRecords.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No generated hall tickets match the current search or filters.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-600">
                        <th className="px-3 py-3 w-10">Pick</th>
                        <th className="px-3 py-3">Hall Ticket No.</th>
                        <th className="px-3 py-3">Student</th>
                        <th className="px-3 py-3">Class & Roll</th>
                        <th className="px-3 py-3">Examination</th>
                        <th className="px-3 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRecords.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedTicketIds.includes(rec.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedTicketIds((prev) => [...prev, rec.id]);
                                } else {
                                  setSelectedTicketIds((prev) => prev.filter((id) => id !== rec.id));
                                }
                              }}
                              className="w-4 h-4 rounded border-slate-300"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs font-semibold text-blue-950">
                            {rec.hall_ticket_number}
                            {rec.needs_regeneration && (
                              <span className="block text-[11px] font-sans font-semibold text-amber-700 mt-0.5">
                                Update available
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-slate-900">{rec.student_name}</p>
                            <p className="text-xs text-slate-500 font-mono">
                              Adm: {rec.admission_number || rec.student_code}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            <p className="font-semibold text-slate-800">
                              {rec.class_name} - {rec.section}
                            </p>
                            <p className="text-slate-500 tabular-nums">
                              Roll #{rec.current_roll_number || rec.roll_number_snapshot}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            <p className="font-semibold text-slate-800">{rec.exam_name}</p>
                            <p className="text-slate-500 tabular-nums">
                              {formatDisplayDate(rec.start_date)} to {formatDisplayDate(rec.end_date)}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewTicket(rec)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                disabled={downloadingId === `single-${rec.id}`}
                                onClick={() => handleDownloadSinglePdf(rec)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>{downloadingId === `single-${rec.id}` ? '...' : 'PDF'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => triggerDirectPrint([rec])}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-900 text-white rounded cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Print</span>
                              </button>
                              {canManage && rec.needs_regeneration && (
                                <button
                                  type="button"
                                  onClick={() => handleRegenerateSingleTicket(rec)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Regenerate</span>
                                </button>
                              )}
                              {canManage &&
                                (confirmDeleteTicketId === rec.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteTicket(rec.id)}
                                      className="px-2 py-1 text-xs font-semibold bg-rose-600 text-white rounded cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTicketId(null)}
                                      className="px-1.5 py-1 text-xs text-slate-600 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTicketId(rec.id)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    aria-label="Delete hall ticket"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                ))}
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
        )}
      </div>

      {/* Preview Modal */}
      {previewTicket && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/60 overflow-y-auto p-3 sm:p-6 flex items-start justify-center"
          onClick={() => setPreviewTicket(null)}
        >
          <div
            className="bg-slate-100 rounded-xl max-w-4xl w-full p-4 sm:p-6 space-y-4 my-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">
                Official Hall Ticket Preview — {previewTicket.student_name}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingId === `single-${previewTicket.id}`}
                  onClick={() => handleDownloadSinglePdf(previewTicket)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerDirectPrint([previewTicket])}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTicket(null)}
                  className="p-2 text-slate-600 hover:text-slate-900 cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <OfficialHallTicketCard ticket={previewTicket} schoolInfo={schoolInfo} />
          </div>
        </div>
      )}

      {/* Print-Only Container (1 A4 Hall Ticket per Page) */}
      <div className="print-only">
        {printTickets.map((t) => (
          <OfficialHallTicketCard key={t.id} ticket={t} schoolInfo={schoolInfo} />
        ))}
      </div>
    </div>
  );
}
