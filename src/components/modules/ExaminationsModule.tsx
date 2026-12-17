import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, FileText, Plus, Printer, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, ExaminationRecord, SchoolClass } from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

export function ExaminationsModule({ user }: { user: AuthUser | null }) {
  const isAdmin = user?.role === 'admin';
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [filterClassId, setFilterClassId] = useState('');
  const [items, setItems] = useState<ExaminationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Admin form
  const [examName, setExamName] = useState('Mid-Term Examination 2026');
  const [classId, setClassId] = useState('');
  const [subject, setSubject] = useState('');
  const [examDate, setExamDate] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('09:30');
  const [endTime, setEndTime] = useState('12:30');
  const [maxMarks, setMaxMarks] = useState(100);
  const [roomNo, setRoomNo] = useState('Hall A - 101');
  const [instructions, setInstructions] = useState(
    'Report to the examination hall 20 minutes early in full uniform with your School ID card.'
  );

  useEffect(() => {
    apiRequest<{ classes: SchoolClass[] }>('/api/classes')
      .then((res) => {
        setClasses(res.classes);
        if (res.classes.length > 0) {
          setClassId(String(res.classes[0].id));
          if (user?.role !== 'student') {
            setFilterClassId(String(res.classes[0].id));
          }
        }
      })
      .catch(() => {});
  }, [user]);

  const loadExams = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterClassId && user?.role !== 'student') {
        params.set('class_id', filterClassId);
      }
      const res = await apiRequest<{ examinations: ExaminationRecord[] }>(
        `/api/examinations?${params.toString()}`
      );
      setItems(res.examinations);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load examination schedule.',
      });
    } finally {
      setLoading(false);
    }
  }, [filterClassId, user]);

  useEffect(() => {
    loadExams();
  }, [loadExams]);

  const handleAddExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/examinations', {
        method: 'POST',
        body: {
          exam_name: examName.trim(),
          class_id: Number(classId),
          subject: subject.trim(),
          exam_date: examDate,
          start_time: startTime,
          end_time: endTime,
          max_marks: Number(maxMarks),
          room_no: roomNo.trim(),
          instructions: instructions.trim(),
        },
      });
      setSubject('');
      setShowForm(false);
      setFeedback({ type: 'success', text: 'Examination schedule entry added.' });
      loadExams();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save examination entry.',
      });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/examinations/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', text: 'Examination entry removed.' });
      loadExams();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete examination entry.',
      });
    }
  };

  // Group by exam_name for clean display
  const grouped = items.reduce<Record<string, ExaminationRecord[]>>((acc, item) => {
    const key = item.exam_name;
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead title="Official Examination Timetable" />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Examination Schedules</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Official class-wise and subject-wise examination timetable, hall numbers, and guidelines
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user?.role !== 'student' && classes.length > 0 && (
            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg font-medium"
            >
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} - Section {c.section}
                </option>
              ))}
            </select>
          )}

          {user ? (
            <PrintPdfButtons
              reportType="exam-timetable"
              params={{ class_id: filterClassId || undefined }}
              filename="SBR_Examination_Timetable.pdf"
              compact
              onError={(msg) => setFeedback({ type: 'error', text: msg })}
            />
          ) : (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Close' : 'Schedule Exam'}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {isAdmin && showForm && (
        <form
          onSubmit={handleAddExam}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">Add Subject Examination Paper</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Exam Name</label>
              <input
                type="text"
                required
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Class</label>
              <select
                required
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Subject</label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Science"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Date</label>
              <input
                type="date"
                required
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Start</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">End</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Max Marks</label>
              <input
                type="number"
                min={10}
                max={200}
                required
                value={maxMarks}
                onChange={(e) => setMaxMarks(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Room / Hall</label>
              <input
                type="text"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Examination Instructions
            </label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
              className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              Save Schedule
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-44 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : Object.keys(grouped).length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">No examination schedules published yet</p>
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([title, rows]) => (
            <section
              key={title}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-5 py-4 bg-blue-950 text-white flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold">{title}</h3>
                  <p className="text-xs text-blue-200 mt-0.5">
                    SBR Public School, Shorapur · Official Examination Cell
                  </p>
                </div>
                <span className="text-xs font-mono text-blue-200 tabular-nums">
                  {rows.length} Subject Paper(s)
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Class</th>
                      <th className="px-5 py-3">Subject</th>
                      <th className="px-5 py-3">Timings</th>
                      <th className="px-5 py-3 text-right">Max Marks</th>
                      <th className="px-5 py-3">Room / Hall</th>
                      {isAdmin && <th className="px-5 py-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                          {ex.exam_date}
                        </td>
                        <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                          {ex.class_name}
                        </td>
                        <td className="px-5 py-3 font-semibold text-slate-900">{ex.subject}</td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {ex.start_time} – {ex.end_time}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                          {ex.max_marks}
                        </td>
                        <td className="px-5 py-3 text-slate-600">{ex.room_no || 'Main Hall'}</td>
                        {isAdmin && (
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleDelete(ex.id)}
                              className="text-xs font-medium text-rose-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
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

              {rows[0]?.instructions && (
                <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
                  <AlertCircle className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-slate-900">Examination Instructions: </span>
                    <span>{rows[0].instructions}</span>
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
