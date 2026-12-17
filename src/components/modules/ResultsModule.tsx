import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Download, Plus, Printer, Search, Trash2, XCircle } from 'lucide-react';
import { apiRequest, buildPdfUrl, downloadAuthenticatedFile } from '../../lib/api';
import type {
  AuthUser,
  ResultRecord,
  SchoolClass,
  StudentRecord,
  SubjectMark,
} from '../../types/school';
import { OfficialSchoolHeader, SchoolEmblem } from '../SchoolArtwork';
import { PrintPdfButtons } from '../PrintToolbar';

const DEFAULT_SUBJECTS: SubjectMark[] = [
  { subject: 'Mathematics', maxMarks: 100, obtainedMarks: 0 },
  { subject: 'Science', maxMarks: 100, obtainedMarks: 0 },
  { subject: 'English', maxMarks: 100, obtainedMarks: 0 },
  { subject: 'Social Science', maxMarks: 100, obtainedMarks: 0 },
  { subject: 'Kannada', maxMarks: 100, obtainedMarks: 0 },
];

export function ResultsModule({ user }: { user: AuthUser }) {
  const canEdit = user.role === 'teacher' || user.role === 'admin';
  const [results, setResults] = useState<ResultRecord[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [filterClassId, setFilterClassId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [printingResultId, setPrintingResultId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Entry form state
  const [formClassId, setFormClassId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [examName, setExamName] = useState('First Term Assessment 2026');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [subjects, setSubjects] = useState<SubjectMark[]>(DEFAULT_SUBJECTS);
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintingResultId(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  useEffect(() => {
    if (canEdit) {
      apiRequest<{ classes: SchoolClass[] }>('/api/classes')
        .then((res) => {
          setClasses(res.classes);
          if (res.classes.length > 0) {
            setFormClassId(String(res.classes[0].id));
          }
        })
        .catch(() => {});
    }
  }, [canEdit]);

  useEffect(() => {
    if (canEdit && formClassId) {
      apiRequest<{ students: StudentRecord[] }>(`/api/students?class_id=${formClassId}`)
        .then((res) => {
          setStudents(res.students);
          if (res.students.length > 0) {
            setSelectedStudentId(String(res.students[0].id));
          } else {
            setSelectedStudentId('');
          }
        })
        .catch(() => {});
    }
  }, [canEdit, formClassId]);

  const loadResults = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterClassId && canEdit) params.set('class_id', filterClassId);
      if (search.trim() && canEdit) params.set('search', search.trim());
      const res = await apiRequest<{ results: ResultRecord[] }>(`/api/results?${params.toString()}`);
      setResults(res.results);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load examination results.',
      });
    } finally {
      setLoading(false);
    }
  }, [filterClassId, search, canEdit]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const updateSubject = (index: number, field: keyof SubjectMark, value: string | number) => {
    setSubjects((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const addSubjectRow = () => {
    setSubjects((prev) => [...prev, { subject: '', maxMarks: 100, obtainedMarks: 0 }]);
  };

  const removeSubjectRow = (index: number) => {
    setSubjects((prev) => prev.filter((_, idx) => idx !== index));
  };

  const liveTotalMax = subjects.reduce((sum, s) => sum + (Number(s.maxMarks) || 0), 0);
  const liveTotalObt = subjects.reduce((sum, s) => sum + (Number(s.obtainedMarks) || 0), 0);
  const livePct = liveTotalMax > 0 ? ((liveTotalObt / liveTotalMax) * 100).toFixed(2) : '0.00';

  const handlePublishResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) {
      setFeedback({ type: 'error', text: 'Please select a student.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest('/api/results', {
        method: 'POST',
        body: {
          student_id: Number(selectedStudentId),
          exam_name: examName.trim(),
          academic_year: academicYear.trim(),
          subjects: subjects.map((s) => ({
            subject: s.subject.trim(),
            maxMarks: Number(s.maxMarks),
            obtainedMarks: Number(s.obtainedMarks),
          })),
          remarks: remarks.trim(),
        },
      });
      setShowForm(false);
      setRemarks('');
      setFeedback({ type: 'success', text: 'Student examination result saved and published.' });
      loadResults();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save examination result.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteResult = async (id: number) => {
    try {
      await apiRequest(`/api/results/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: 'Examination result deleted.' });
      loadResults();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete result.',
      });
    }
  };

  const handleDownloadMarksCardPdf = async (res: ResultRecord) => {
    setDownloadingId(res.id);
    setFeedback(null);
    try {
      const url = buildPdfUrl('marks-card', { result_id: res.id });
      const admOrCode = res.admission_number || res.student_code || String(res.student_id);
      const filename = `SBR_MarksSheet_${admOrCode}_${res.exam_name}.pdf`;
      await downloadAuthenticatedFile(url, filename);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to download Marks Sheet PDF.',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handlePrintSingleMarksCard = (resultId: number) => {
    setPrintingResultId(resultId);
    setTimeout(() => {
      window.print();
      // Fallback cleanup in case afterprint does not fire on some mobile browsers
      setTimeout(() => setPrintingResultId(null), 1200);
    }, 80);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {user.role === 'student' ? 'My Examination Results & Marks Sheet' : 'Examination Results & Marks Cards'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {user.role === 'student'
              ? 'Official subject-wise marks sheet with Download PDF and Direct Print support'
              : 'Enter and publish verified subject-wise examination results, download A4 Marks Sheet PDFs, or print directly'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && results.length > 0 && (
            <PrintPdfButtons
              reportType="exam-results"
              params={{ class_id: filterClassId || undefined }}
              filename={`SBR_Exam_Results_${new Date().toISOString().slice(0, 10)}.pdf`}
              pdfLabel="All Results PDF"
              printLabel="Print All"
              onError={(msg) => setFeedback({ type: 'error', text: msg })}
            />
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Close Form' : 'Enter / Publish Result'}</span>
            </button>
          )}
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

      {/* Teacher / Admin Marks Entry Form */}
      {canEdit && showForm && (
        <form
          onSubmit={handlePublishResult}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 no-print"
        >
          <h3 className="text-base font-bold text-slate-900">Enter or Update Student Marks</h3>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Class</label>
              <select
                value={formClassId}
                onChange={(e) => setFormClassId(e.target.value)}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Student</label>
              <select
                required
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    #{st.roll_number} {st.full_name} ({st.admission_number || st.student_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Examination Name
              </label>
              <input
                type="text"
                required
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Academic Year
              </label>
              <input
                type="text"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700">Subject-wise Marks</p>
              <button
                type="button"
                onClick={addSubjectRow}
                className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                + Add Subject Row
              </button>
            </div>

            <div className="space-y-2">
              {subjects.map((subj, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2.5 items-center">
                  <input
                    type="text"
                    required
                    placeholder="Subject name"
                    value={subj.subject}
                    onChange={(e) => updateSubject(idx, 'subject', e.target.value)}
                    className="col-span-6 sm:col-span-6 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="number"
                    required
                    min={1}
                    max={500}
                    placeholder="Max"
                    value={subj.maxMarks}
                    onChange={(e) => updateSubject(idx, 'maxMarks', Number(e.target.value))}
                    className="col-span-3 sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    max={subj.maxMarks}
                    placeholder="Obtained"
                    value={subj.obtainedMarks}
                    onChange={(e) => updateSubject(idx, 'obtainedMarks', Number(e.target.value))}
                    className="col-span-3 sm:col-span-3 px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={subjects.length <= 1}
                    onClick={() => removeSubjectRow(idx)}
                    className="col-span-12 sm:col-span-1 text-xs text-rose-600 hover:underline disabled:opacity-30 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
              <span>
                Preview Total: <strong className="text-slate-900">{liveTotalObt} / {liveTotalMax}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Preview Percentage: <strong className="text-blue-800">{livePct}%</strong>
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Teacher / Principal Remarks
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Commendable performance in Mathematics and Science."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {submitting ? 'Publishing...' : 'Publish Result'}
            </button>
          </div>
        </form>
      )}

      {/* Staff Search & Filter */}
      {canEdit && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3 no-print">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student name, admission number, ID, or examination..."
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
        </div>
      )}

      {/* Results Marks Sheets */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-56 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Award className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">No examination results published yet</p>
        </div>
      ) : (
        <div className="space-y-6">
          {results.map((res) => {
            const hideInPrint = printingResultId !== null && printingResultId !== res.id;
            return (
              <article
                key={res.id}
                className={`bg-white border border-slate-200 rounded-xl overflow-hidden print-marks-card ${
                  hideInPrint ? 'no-print' : ''
                }`}
                style={{ breakInside: 'avoid', pageBreakAfter: printingResultId === null ? 'always' : 'auto' }}
              >
                {/* Official School Letterhead Banner (Visible on screen & ALWAYS at top of printed marks sheet) */}
                <div className="bg-white px-4 pt-4 pb-2 border-b border-slate-200">
                  <OfficialSchoolHeader />
                </div>

                {/* Official Statement of Marks Sub-Header with Circular School Logo */}
                <div className="px-6 py-4 bg-blue-950 text-white flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <SchoolEmblem className="w-11 h-11 shrink-0" />
                    <div>
                      <p className="text-sm font-bold tracking-tight">OFFICIAL STATEMENT OF MARKS</p>
                      <p className="text-xs text-blue-200">
                        SBR Public School · Sharnbasva Residential Public School, Shorapur
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-sm font-bold">{res.exam_name}</p>
                    <p className="text-xs text-blue-200 tabular-nums">
                      Academic Year {res.academic_year}
                    </p>
                  </div>
                </div>

                {/* Action Bar: Clearly Visible Download PDF & Print Buttons */}
                <div className="px-6 py-3 bg-blue-50/70 border-b border-blue-100 flex flex-wrap items-center justify-between gap-3 no-print">
                  <span className="text-xs font-semibold text-blue-950">
                    Official A4 Marks Sheet Actions
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={downloadingId === res.id}
                      onClick={() => handleDownloadMarksCardPdf(res)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {downloadingId === res.id ? 'Generating PDF...' : 'Download PDF'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintSingleMarksCard(res.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 shrink-0" />
                      <span>Print Marks Sheet</span>
                    </button>
                  </div>
                </div>

                {/* Student Identity Metadata */}
                <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 block">Student Name</span>
                    <span className="font-bold text-slate-900 text-sm">{res.student_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Admission Number</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {res.admission_number || res.student_code}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Class & Section</span>
                    <span className="font-semibold text-slate-900">
                      {res.class_name} - Sec {res.section}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Roll Number</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      #{res.roll_number}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Final Result</span>
                    <span
                      className={`inline-flex items-center gap-1 font-bold text-sm ${
                        res.status === 'Pass' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {res.status === 'Pass' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      <span>
                        {res.status.toUpperCase()} · {res.grade}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Subject-wise Marks Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600 bg-slate-50/70">
                      <tr>
                        <th className="px-6 py-3">Subject</th>
                        <th className="px-6 py-3 text-right">Maximum Marks</th>
                        <th className="px-6 py-3 text-right">Obtained Marks</th>
                        <th className="px-6 py-3 text-right">Subject %</th>
                        <th className="px-6 py-3 text-right">Subject Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {res.subjects.map((sub, i) => {
                        const pct = sub.maxMarks > 0 ? (sub.obtainedMarks / sub.maxMarks) * 100 : 0;
                        const passSub = pct >= 35;
                        return (
                          <tr key={i}>
                            <td className="px-6 py-3 font-medium text-slate-900">{sub.subject}</td>
                            <td className="px-6 py-3 text-right font-mono text-slate-600">
                              {sub.maxMarks}
                            </td>
                            <td className="px-6 py-3 text-right font-mono font-semibold text-slate-900">
                              {sub.obtainedMarks}
                            </td>
                            <td className="px-6 py-3 text-right font-mono text-slate-700">
                              {pct.toFixed(1)}%
                            </td>
                            <td
                              className={`px-6 py-3 text-right text-xs font-semibold ${
                                passSub ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {passSub ? 'Pass' : 'Fail'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-blue-50/60 border-t-2 border-blue-200 font-bold text-slate-900 tabular-nums">
                      <tr>
                        <td className="px-6 py-3.5">Grand Total</td>
                        <td className="px-6 py-3.5 text-right font-mono">{res.total_max}</td>
                        <td className="px-6 py-3.5 text-right font-mono text-blue-900">
                          {res.total_obtained}
                        </td>
                        <td className="px-6 py-3.5 text-right font-mono text-blue-900">
                          {res.percentage}%
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          Grade {res.grade} ({res.status})
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Printable Signature Strip */}
                <div className="print-only px-6 pt-10 pb-4 grid grid-cols-3 gap-8 text-center text-xs font-semibold text-slate-700">
                  <div className="border-t border-slate-500 pt-1.5">Class Teacher</div>
                  <div className="border-t border-slate-500 pt-1.5">Coordinator</div>
                  <div className="border-t border-slate-500 pt-1.5">Headmaster</div>
                </div>

                {/* Footer Remarks & Admin Delete */}
                <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                  <div>
                    {res.remarks && (
                      <p>
                        <span className="font-semibold text-slate-800">Remarks: </span>
                        {res.remarks}
                      </p>
                    )}
                    <p className="text-slate-500 mt-0.5">
                      Verified by {res.published_by} · Updated {res.updated_at.slice(0, 10)}
                    </p>
                  </div>

                  {user.role === 'admin' && (
                    <div className="no-print">
                      {confirmDeleteId === res.id ? (
                        <div className="inline-flex items-center gap-2">
                          <span className="text-rose-700 font-semibold">Confirm delete?</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteResult(res.id)}
                            className="px-2.5 py-1 bg-rose-700 text-white rounded font-semibold cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 bg-slate-200 text-slate-700 rounded font-semibold cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(res.id)}
                          className="inline-flex items-center gap-1 text-rose-700 hover:underline font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Result</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
