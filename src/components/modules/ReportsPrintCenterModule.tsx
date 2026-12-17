import React, { useEffect, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { apiRequest, buildPdfUrl, downloadAuthenticatedFile } from '../../lib/api';
import type {
  NonTeachingStaffRecord,
  SchoolClass,
  StudentRecord,
  TeacherRecord,
} from '../../types/school';
import { OfficialSchoolHeader } from '../SchoolArtwork';

interface ReportDefinition {
  id: string;
  number: number;
  title: string;
  description: string;
  category: 'Students' | 'Teachers' | 'Examinations & Timetables' | 'Non-Teaching Staff';
  needsClass?: boolean;
  needsStudent?: boolean;
  needsTeacher?: boolean;
  needsStaff?: boolean;
  needsDateRange?: boolean;
  needsMonth?: boolean;
  needsStudentAttSubtype?: boolean;
  needsTeacherAttSubtype?: boolean;
  needsNtAttSubtype?: boolean;
}

const ALL_16_REPORTS: ReportDefinition[] = [
  {
    id: 'students-details',
    number: 1,
    title: 'Students Details',
    description: 'Detailed student register with admission, parent, DOB, contact & status columns.',
    category: 'Students',
    needsClass: true,
  },
  {
    id: 'students-list',
    number: 2,
    title: 'Complete Students List',
    description: 'School-wide ordered directory of all enrolled students (Montessori to Class 10).',
    category: 'Students',
  },
  {
    id: 'class-students',
    number: 3,
    title: 'Class-wise Students List',
    description: 'Official roster for any selected class and section.',
    category: 'Students',
    needsClass: true,
  },
  {
    id: 'student-profile',
    number: 4,
    title: 'Individual Student Profile',
    description: 'Complete personal, parent, academic, attendance & results profile with photo.',
    category: 'Students',
    needsStudent: true,
  },
  {
    id: 'student-attendance',
    number: 5,
    title: 'Student Attendance Reports',
    description: 'Daily, Class-wise, Monthly, Individual, Absent list & Percentage reports.',
    category: 'Students',
    needsClass: true,
    needsStudent: true,
    needsMonth: true,
    needsDateRange: true,
    needsStudentAttSubtype: true,
  },
  {
    id: 'teacher-details',
    number: 6,
    title: 'Teacher Details',
    description: 'Individual faculty profile or detailed faculty register with designations.',
    category: 'Teachers',
    needsTeacher: true,
  },
  {
    id: 'teachers-list',
    number: 7,
    title: 'Complete Teacher List',
    description: 'Complete list of all teaching staff, designations, subjects & assigned classes.',
    category: 'Teachers',
  },
  {
    id: 'teacher-attendance',
    number: 8,
    title: 'Teacher Attendance Reports',
    description: 'Daily register, Monthly report, Individual report, Absent teachers & Summary.',
    category: 'Teachers',
    needsTeacher: true,
    needsMonth: true,
    needsDateRange: true,
    needsTeacherAttSubtype: true,
  },
  {
    id: 'exam-results',
    number: 9,
    title: 'Examination Results',
    description: 'Consolidated class-wise or school-wide examination result statements.',
    category: 'Examinations & Timetables',
    needsClass: true,
  },
  {
    id: 'marks-card',
    number: 10,
    title: 'Marks Cards',
    description: 'Official individual Statement of Marks with subject grades & signature lines.',
    category: 'Examinations & Timetables',
    needsStudent: true,
  },
  {
    id: 'class-timetable',
    number: 11,
    title: 'Class-wise Timetables',
    description: 'Monday to Saturday period schedule with timings, subjects, teachers & breaks.',
    category: 'Examinations & Timetables',
    needsClass: true,
  },
  {
    id: 'exam-timetable',
    number: 12,
    title: 'Examination Timetables',
    description: 'Scheduled examination dates, timings, maximum marks & hall numbers.',
    category: 'Examinations & Timetables',
    needsClass: true,
  },
  {
    id: 'admission-record',
    number: 13,
    title: 'Admission Records',
    description: 'Printable official Student Admission Form with photograph and signature block.',
    category: 'Students',
    needsStudent: true,
  },
  {
    id: 'non-teaching-staff',
    number: 14,
    title: 'Non-Teaching Staff Details',
    description: 'Complete non-teaching staff register or individual staff profile.',
    category: 'Non-Teaching Staff',
    needsStaff: true,
  },
  {
    id: 'non-teaching-attendance',
    number: 15,
    title: 'Non-Teaching Staff Attendance Reports',
    description: 'Daily register, Monthly report, Individual & Staff-wise attendance reports.',
    category: 'Non-Teaching Staff',
    needsStaff: true,
    needsMonth: true,
    needsDateRange: true,
    needsNtAttSubtype: true,
  },
  {
    id: 'work-assigned',
    number: 16,
    title: 'Work Assigned Reports',
    description: 'Tasks and duties assigned to non-teaching staff with deadlines & status.',
    category: 'Non-Teaching Staff',
    needsStaff: true,
    needsDateRange: true,
  },
];

export function ReportsPrintCenterModule() {
  const [selectedReport, setSelectedReport] = useState<ReportDefinition>(ALL_16_REPORTS[0]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherRecord[]>([]);
  const [ntStaff, setNtStaff] = useState<NonTeachingStaffRecord[]>([]);

  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [staffId, setStaffId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [subtype, setSubtype] = useState('monthly');

  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
      apiRequest<{ students: StudentRecord[] }>('/api/students'),
      apiRequest<{ teachers: TeacherRecord[] }>('/api/teachers'),
      apiRequest<{ staff: NonTeachingStaffRecord[] }>('/api/non-teaching-staff'),
    ])
      .then(([c, s, t, nt]) => {
        setClasses(c.classes);
        setStudents(s.students);
        setTeachers(t.teachers);
        setNtStaff(nt.staff);
        if (s.students.length > 0) setStudentId(String(s.students[0].id));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load filter options.'));
  }, []);

  const buildCurrentParams = () => ({
    class_id: selectedReport.needsClass && classId ? classId : undefined,
    student_id: selectedReport.needsStudent && studentId ? studentId : undefined,
    teacher_id: selectedReport.needsTeacher && teacherId ? teacherId : undefined,
    staff_id: selectedReport.needsStaff && staffId ? staffId : undefined,
    date: date || undefined,
    month: selectedReport.needsMonth ? month : undefined,
    from: selectedReport.needsDateRange && fromDate ? fromDate : undefined,
    to: selectedReport.needsDateRange && toDate ? toDate : undefined,
    subtype:
      selectedReport.needsStudentAttSubtype ||
      selectedReport.needsTeacherAttSubtype ||
      selectedReport.needsNtAttSubtype
        ? subtype
        : undefined,
  });

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const url = buildPdfUrl(selectedReport.id, buildCurrentParams());
      await downloadAuthenticatedFile(
        url,
        `SBR_${selectedReport.id}_${new Date().toISOString().slice(0, 10)}.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate PDF document.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Official Print &amp; PDF Center
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Generate formatted A4 PDF documents with the official school letterhead on every page, clear
          tables, dates, and page numbers
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800 no-print">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: All 16 Report Selector */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Select Document Type (16 Official Reports)
            </h2>
          </div>
          <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
            {ALL_16_REPORTS.map((rep) => {
              const active = selectedReport.id === rep.id;
              return (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => {
                    setSelectedReport(rep);
                    setError(null);
                  }}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                    active ? 'bg-blue-50 border-l-4 border-l-blue-700' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xs font-mono font-bold text-blue-700 mt-0.5 tabular-nums w-5 shrink-0">
                    {String(rep.number).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <p className={`text-sm font-bold ${active ? 'text-blue-900' : 'text-slate-900'}`}>
                      {rep.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 leading-snug">{rep.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Letterhead Preview & Filter Controls */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {/* Official Header Preview */}
          <div className="rounded-lg border border-slate-200 p-3 bg-white">
            <OfficialSchoolHeader />
            <div className="mt-2 pt-2 border-t border-blue-900 flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase tracking-wide text-slate-900">
                {selectedReport.title}
              </p>
              <p className="text-[11px] text-slate-500">
                Official letterhead embedded on every PDF page
              </p>
            </div>
          </div>

          {/* Dynamic Filter Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 no-print">
            {selectedReport.needsClass && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Class / Section
                </label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} – Section {c.section}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedReport.needsStudent && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Student
                </label>
                <select
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- Select Student --</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.admission_number || s.student_code} — {s.full_name} ({s.class_name}-{s.section})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedReport.needsTeacher && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Teacher (Optional)
                </label>
                <select
                  value={teacherId}
                  onChange={(e) => setTeacherId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Teachers</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.teacher_code} — {t.full_name} ({t.designation})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedReport.needsStaff && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Non-Teaching Staff (Optional)
                </label>
                <select
                  value={staffId}
                  onChange={(e) => setStaffId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Non-Teaching Staff</option>
                  {ntStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.staff_code} — {s.full_name} ({s.designation})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedReport.needsStudentAttSubtype && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Attendance Report Type
                </label>
                <select
                  value={subtype}
                  onChange={(e) => setSubtype(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="daily">Daily Attendance Register</option>
                  <option value="class-wise">Class-wise Attendance Register</option>
                  <option value="monthly">Monthly Attendance Report</option>
                  <option value="individual">Individual Student Attendance Report</option>
                  <option value="absent">Absent Students List</option>
                  <option value="percentage">Attendance Percentage Report</option>
                </select>
              </div>
            )}

            {selectedReport.needsTeacherAttSubtype && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Teacher Attendance Report Type
                </label>
                <select
                  value={subtype}
                  onChange={(e) => setSubtype(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="daily">Daily Teacher Attendance Register</option>
                  <option value="monthly">Monthly Teacher Attendance Report</option>
                  <option value="individual">Individual Teacher Attendance Report</option>
                  <option value="absent">Absent Teachers List</option>
                  <option value="summary">Teacher Attendance Summary</option>
                </select>
              </div>
            )}

            {selectedReport.needsNtAttSubtype && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Staff Attendance Report Type
                </label>
                <select
                  value={subtype}
                  onChange={(e) => setSubtype(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="daily">Daily Staff Attendance Register</option>
                  <option value="monthly">Monthly Staff Attendance Report</option>
                  <option value="individual">Individual Staff Attendance Report</option>
                  <option value="staff-wise">Staff-Wise Summary Report</option>
                </select>
              </div>
            )}

            {selectedReport.needsMonth && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Specific Date (for Daily Register)
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Month</label>
                  <input
                    type="month"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </>
            )}

            {selectedReport.needsDateRange && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    From Date (Optional Range)
                  </label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    To Date (Optional Range)
                  </label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-3 no-print">
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Generating Official PDF...' : 'Download Official PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-semibold cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Page</span>
            </button>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2.5 no-print">
            <FileText className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <p>
              Every generated PDF includes the official Sharnbasva Residential Public School
              letterhead at the top of every page, formatted headers and tables, generation date, and
              automatic page numbering (Page X of Y).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
