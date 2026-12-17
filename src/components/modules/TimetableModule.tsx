import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Coffee, Plus, Printer, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, DayOfWeek, SchoolClass, TimetableSlot } from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

const DAYS: DayOfWeek[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function TimetableModule({ user }: { user: AuthUser | null }) {
  const isAdmin = user?.role === 'admin';
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(null);
  const [activeDay, setActiveDay] = useState<DayOfWeek>('Monday');
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Admin add slot form
  const [dayOfWeek, setDayOfWeek] = useState<DayOfWeek>('Monday');
  const [periodNumber, setPeriodNumber] = useState(9);
  const [startTime, setStartTime] = useState('14:30');
  const [endTime, setEndTime] = useState('15:15');
  const [subject, setSubject] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [isBreak, setIsBreak] = useState(false);

  useEffect(() => {
    apiRequest<{ classes: SchoolClass[] }>('/api/classes')
      .then((res) => {
        setClasses(res.classes);
        if (user?.role === 'student' && user.classId) {
          setSelectedClassId(user.classId);
        } else if (res.classes.length > 0) {
          setSelectedClassId(res.classes[0].id);
        } else {
          setLoading(false);
        }
      })
      .catch(() => setLoading(false));
  }, [user]);

  const loadTimetable = useCallback(async () => {
    if (!selectedClassId) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ slots: TimetableSlot[] }>(
        `/api/timetables?class_id=${selectedClassId}`
      );
      setSlots(res.slots);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load timetable.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedClassId]);

  useEffect(() => {
    loadTimetable();
  }, [loadTimetable]);

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;
    setFeedback(null);
    try {
      await apiRequest('/api/timetables', {
        method: 'POST',
        body: {
          class_id: selectedClassId,
          day_of_week: dayOfWeek,
          period_number: Number(periodNumber),
          start_time: startTime,
          end_time: endTime,
          subject: subject.trim(),
          teacher_name: isBreak ? '' : teacherName.trim(),
          is_break: isBreak,
        },
      });
      setSubject('');
      setTeacherName('');
      setShowForm(false);
      setActiveDay(dayOfWeek);
      setFeedback({ type: 'success', text: 'Timetable period added.' });
      loadTimetable();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add slot.',
      });
    }
  };

  const handleDeleteSlot = async (id: number) => {
    try {
      await apiRequest(`/api/timetables/${id}`, { method: 'DELETE' });
      loadTimetable();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove slot.',
      });
    }
  };

  const daySlots = slots.filter((s) => s.day_of_week === activeDay);
  const activeClass = classes.find((c) => c.id === selectedClassId);

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title="Class-Wise Weekly Timetable"
        subtitle={
          activeClass
            ? `${activeClass.name} - Section ${activeClass.section} · ${activeDay}`
            : activeDay
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Class-Wise Weekly Timetable</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Monday to Saturday period schedule with subject faculty and break timings
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user?.role !== 'student' && classes.length > 0 && (
            <select
              value={selectedClassId || ''}
              onChange={(e) => setSelectedClassId(Number(e.target.value))}
              className="px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg font-medium focus:border-blue-600 outline-none"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} - Section {c.section}
                </option>
              ))}
            </select>
          )}

          {user ? (
            <PrintPdfButtons
              reportType="class-timetable"
              params={{ class_id: selectedClassId || undefined }}
              filename="SBR_Class_Timetable.pdf"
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
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Close' : 'Add Period'}</span>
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
          onSubmit={handleAddSlot}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">Add Timetable Period</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Day</label>
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value as DayOfWeek)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Period #</label>
              <input
                type="number"
                min={1}
                max={12}
                required
                value={periodNumber}
                onChange={(e) => setPeriodNumber(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Start Time</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">End Time</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {isBreak ? 'Break Label' : 'Subject Name'}
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={isBreak ? 'e.g. Afternoon Break' : 'e.g. Mathematics'}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            {!isBreak && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Teacher Name
                </label>
                <input
                  type="text"
                  required
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                  placeholder="e.g. Prof. Rajeshwari Deshmukh"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isBreak}
              onChange={(e) => setIsBreak(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>This slot is a break / recess timing</span>
          </label>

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
              Save Period
            </button>
          </div>
        </form>
      )}

      {/* Day Tabs (Monday to Saturday) */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
        {DAYS.map((day) => (
          <button
            key={day}
            type="button"
            onClick={() => setActiveDay(day)}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeDay === day
                ? 'bg-white text-blue-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {day}
          </button>
        ))}
      </div>

      {/* Timetable Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-blue-700" />
            <span>{activeDay} Schedule</span>
          </span>
          <span className="text-xs text-slate-500">
            {activeDay === 'Saturday' ? 'Half-Day Session' : 'Full Academic Day'}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : daySlots.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No periods scheduled for {activeDay}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-5 py-3 w-24">Slot</th>
                  <th className="px-5 py-3 w-40">Timing</th>
                  <th className="px-5 py-3">Subject / Activity</th>
                  <th className="px-5 py-3">Faculty</th>
                  {isAdmin && <th className="px-5 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {daySlots.map((slot) => (
                  <tr
                    key={slot.id}
                    className={slot.is_break ? 'bg-blue-50/60' : 'hover:bg-slate-50/70'}
                  >
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-600 tabular-nums">
                      {slot.is_break ? 'BREAK' : `P-${slot.period_number}`}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {slot.start_time} – {slot.end_time}
                    </td>
                    <td className="px-5 py-3.5">
                      {slot.is_break ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-blue-900">
                          <Coffee className="w-4 h-4 text-blue-700" />
                          <span>{slot.subject}</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-900">{slot.subject}</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      {slot.is_break ? '—' : slot.teacher_name}
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteSlot(slot.id)}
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
        )}
      </div>
    </div>
  );
}
