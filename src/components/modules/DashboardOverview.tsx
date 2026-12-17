import React, { useEffect, useState } from 'react';
import {
  Award,
  Bell,
  Briefcase,
  Building2,
  Bus,
  CalendarCheck2,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  FileText,
  GraduationCap,
  Images,
  IndianRupee,
  Library,
  MessageCircle,
  Printer,
  ShieldCheck,
  Star,
  Ticket,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, NotificationRecord, SchoolClass } from '../../types/school';

interface DashboardOverviewProps {
  user: AuthUser;
  onNavigate: (moduleId: string) => void;
}

export function DashboardOverview({ user, onNavigate }: DashboardOverviewProps) {
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ summary: Record<string, unknown> }>('/api/dashboard/summary'),
      apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications'),
      apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
    ])
      .then(([sRes, nRes, cRes]) => {
        if (!active) return;
        setSummary(sRes.summary);
        setNotifications(nRes.notifications.slice(0, 4));
        setClasses(cRes.classes);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <section className="bg-blue-950 text-white rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-blue-200">
            SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR · Quality Education, Strong Values,
            Bright Futures.
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">
            Welcome, {user.name}
          </h2>
          <p className="mt-1 text-xs text-blue-200 font-mono">
            ID: {user.code}
            {user.role === 'student' && user.className ? ` · ${user.className} · Roll #${user.rollNumber}` : ''}
            {user.role === 'teacher' && user.subjectSpecialization ? ` · Department of ${user.subjectSpecialization}` : ''}
            {user.role === 'admin' ? ' · Full School Administration Access' : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onNavigate(
              user.role === 'student'
                ? 'results'
                : user.role === 'teacher'
                ? 'attendance'
                : 'admin-people'
            )
          }
          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white text-blue-950 hover:bg-blue-50 text-xs font-bold rounded-lg transition-colors whitespace-nowrap self-start sm:self-center cursor-pointer"
        >
          <span>
            {user.role === 'student'
              ? 'View My Report Card'
              : user.role === 'teacher'
              ? 'Mark Today’s Attendance'
              : 'Manage Accounts & Classes'}
          </span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </section>

      {/* Role-Specific Live Metrics */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : user.role === 'student' && summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Attendance Rate</p>
            <p className="mt-1.5 text-2xl font-bold text-blue-900 tabular-nums">
              {String(summary.attendancePercentage ?? 0)}%
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {String(summary.presentDays ?? 0)} / {String(summary.totalAttendanceDays ?? 0)} days present
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">School Notices</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {notifications.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">Recent announcements</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Upcoming Exam Papers</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {String(summary.upcomingExams ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">Scheduled assessments</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Latest Result</p>
            <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
              {summary.latestResult
                ? `${(summary.latestResult as { percentage: number; grade: string }).percentage}% (${
                    (summary.latestResult as { grade: string }).grade
                  })`
                : 'Pending'}
            </p>
            <p className="text-xs text-slate-500 mt-1 truncate">
              {summary.latestResult
                ? (summary.latestResult as { exam_name: string }).exam_name
                : 'No results yet'}
            </p>
          </div>
        </div>
      ) : user.role === 'teacher' && summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Assigned Classes</p>
            <p className="mt-1.5 text-2xl font-bold text-blue-900 tabular-nums">
              {String(summary.assignedClassesCount ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">Authorized sections</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Assigned Students</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {String(summary.assignedStudents ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">Enrolled in your classes</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">School Notices</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {notifications.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">Latest circulars & updates</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Study Resources</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {String(summary.materialsCount ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">Available PDF notes</p>
          </div>
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Total Students</p>
            <p className="mt-1.5 text-2xl font-bold text-blue-900 tabular-nums">
              {String(summary.totalStudents ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Across {String(summary.totalClasses ?? 0)} classes
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Teaching & Support Staff</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {String(summary.totalTeachers ?? 0)}
              <span className="text-sm font-semibold text-slate-500 ml-1.5">
                + {String(summary.totalNonTeachingStaff ?? 0)} NT
              </span>
            </p>
            <p className="text-xs text-slate-500 mt-1">Teaching & non-teaching staff</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Latest Attendance Rate</p>
            <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
              {summary.todayAttendanceRate !== null && summary.todayAttendanceRate !== undefined
                ? `${String(summary.todayAttendanceRate)}%`
                : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">Most recent school day</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Library & Exams</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
              {String(summary.totalMaterials ?? 0)} PDFs · {String(summary.upcomingExams ?? 0)} Exams
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {String(summary.totalGallery ?? 0)} gallery photos
            </p>
          </div>
        </div>
      ) : null}

      {/* Admin 12-Category Control Center */}
      {user.role === 'admin' && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Administration Control Center (13 Management Modules)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete manual editing, record management, WhatsApp communication, and account recovery
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              {
                num: '01',
                id: 'about',
                label: 'School Information',
                desc: 'Name, poster, logo, Vision & Mission, facilities, achievements',
                icon: Building2,
              },
              {
                num: '02',
                id: 'students-list',
                label: 'Student Management',
                desc: 'All Classes 1st–10th, search, filter, edit & CSV/PDF export',
                icon: Users,
              },
              {
                num: '03',
                id: 'admin-people',
                label: 'Teaching Staff Management',
                desc: 'Teacher profiles, designations, assigned classes & accounts',
                icon: Users,
              },
              {
                num: '04',
                id: 'non-teaching-staff',
                label: 'Non-Teaching Staff',
                desc: 'Office, transport, security & support staff records & duties',
                icon: Briefcase,
              },
              {
                num: '05',
                id: 'classes',
                label: 'Class & Section Management',
                desc: 'Manage Montessori to Class 10 sections & class teachers',
                icon: GraduationCap,
              },
              {
                num: '06',
                id: 'attendance',
                label: 'Attendance Management',
                desc: 'Daily attendance register, monthly summaries & reports',
                icon: ClipboardCheck,
              },
              {
                num: '07',
                id: 'examinations',
                label: 'Examination Management',
                desc: 'Exam schedules, subject dates & examination notices',
                icon: FileText,
              },
              {
                num: '08',
                id: 'results',
                label: 'Results Management',
                desc: 'Marks entry, grades, printable marks sheets & PDF download',
                icon: Award,
              },
              {
                num: '09',
                id: 'fees',
                label: 'Fee Management',
                desc: 'Student fee dues, receipts, payment tracking & summaries',
                icon: IndianRupee,
              },
              {
                num: '10',
                id: 'notifications',
                label: 'Notifications Management',
                desc: 'Publish, edit & delete school notices and circulars',
                icon: Bell,
              },
              {
                num: '11',
                id: 'whatsapp',
                label: 'WhatsApp Communication',
                desc: 'Official Click-to-Chat templates, groups & delivery log',
                icon: MessageCircle,
              },
              {
                num: '12',
                id: 'accounts',
                label: 'Account & Password Management',
                desc: 'Forgot-password recovery codes, status & admin audit logs',
                icon: ShieldCheck,
              },
              {
                num: '13',
                id: 'transport',
                label: 'Transport Management',
                desc: 'Buses, routes, student boarding, transport fees, fuel, maintenance & reports',
                icon: Bus,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 truncate">{item.label}</p>
                      <span className="text-[10px] font-mono font-bold text-slate-400 shrink-0">
                        {item.num}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100">
            <p className="text-xs font-semibold text-slate-500 mb-2.5">Additional School Tools</p>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'star-of-the-week', label: 'Star of the Week', icon: Star },
                { id: 'cloud-storage', label: 'Google Account & Cloud Storage', icon: Cloud },
                { id: 'admission', label: 'New Admission Form', icon: UserPlus },
                { id: 'hall-ticket', label: 'Hall Tickets', icon: Ticket },
                { id: 'timetable', label: 'Timetable', icon: CalendarDays },
                { id: 'study-materials', label: 'Study Materials', icon: Library },
                { id: 'staff-leave', label: 'Staff Leave', icon: CalendarCheck2 },
                { id: 'gallery', label: 'Gallery', icon: Images },
                { id: 'reports-center', label: 'Print & PDF Center', icon: Printer },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onNavigate(tool.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      tool.id === 'cloud-storage'
                        ? 'border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-900'
                        : 'border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 text-blue-700" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Two-Column Workspace Highlights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Quick Actions / Assigned Classes (Student & Teacher) */}
        {user.role !== 'admin' && (
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {user.role === 'teacher' ? 'Your Assigned Classes & Actions' : 'Quick Portal Actions'}
            </h3>

            {user.role === 'teacher' && classes.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {classes.map((c) => (
                  <div key={c.id} className="px-4 py-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {c.name} - Section {c.section}
                      </p>
                      <p className="text-xs text-slate-500">
                        {c.room_no} · {c.student_count ?? 0} students
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('attendance')}
                      className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      Take Attendance
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {[
                ...(user.role === 'teacher'
                  ? [
                      { id: 'students-list', label: 'Students List', icon: Users },
                      { id: 'classes', label: 'Classes', icon: GraduationCap },
                      { id: 'staff-leave', label: 'My Staff Leave', icon: CalendarCheck2 },
                    ]
                  : [{ id: 'fees', label: 'Fee Status', icon: IndianRupee }]),
                { id: 'hall-ticket', label: 'Hall Ticket', icon: Ticket },
                { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
                { id: 'timetable', label: 'Timetable', icon: CalendarDays },
                { id: 'examinations', label: 'Examinations', icon: FileText },
                { id: 'results', label: 'Results & Marks', icon: Award },
                { id: 'study-materials', label: 'Study Materials', icon: Library },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    className="flex items-center gap-2.5 p-3.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-blue-700 shrink-0" />
                    <span className="text-sm font-semibold text-slate-800">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Recent Notifications */}
        <section
          className={`${
            user.role === 'admin' ? 'lg:col-span-12' : 'lg:col-span-6'
          } bg-white border border-slate-200 rounded-xl p-6`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-700" />
              <span>Latest School Notices</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              View All
            </button>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            {notifications.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">No announcements at this time.</p>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className="py-3.5">
                  <p className="text-xs text-slate-500 tabular-nums">
                    <span className="font-semibold text-blue-700">{n.category}</span> ·{' '}
                    {n.created_at.slice(0, 10)}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">{n.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
