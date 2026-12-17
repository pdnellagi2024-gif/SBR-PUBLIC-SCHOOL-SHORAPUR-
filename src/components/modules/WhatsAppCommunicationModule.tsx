import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  History,
  Info,
  MessageCircle,
  Search,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';

interface WhatsAppStudentRow {
  id: number;
  student_code: string;
  full_name: string;
  father_name: string;
  class_id: number;
  student_mobile: string;
  guardian_phone: string;
  status: string;
  class_name: string;
  section: string;
}

interface WhatsAppTeacherRow {
  id: number;
  teacher_code: string;
  full_name: string;
  designation: string;
  department: string;
  phone: string;
  email: string;
  status: string;
}

interface WhatsAppClassRow {
  id: number;
  name: string;
  section: string;
}

interface ResolvedRecipient {
  key: string;
  name: string;
  code: string;
  role: string;
  phone: string;
  class_name: string;
}

interface WhatsAppLogItem {
  id: number;
  title: string;
  message: string;
  recipient_group: string;
  class_name: string;
  recipient_count: number;
  status: 'Prepared' | 'Opened in WhatsApp' | 'Confirmed Sent';
  created_by: string;
  created_at: string;
  updated_at: string;
  recipients: Array<{
    name: string;
    role: string;
    phone: string;
    class_name: string;
  }>;
}

type RecipientGroupMode =
  | 'All Students'
  | 'All Teachers'
  | 'Selected Class'
  | 'Selected Teachers'
  | 'Individual Message';

interface MessageTemplate {
  key: string;
  label: string;
  title: string;
  body: string;
}

const WHATSAPP_TEMPLATES: MessageTemplate[] = [
  {
    key: 'school_announcement',
    label: 'School Announcements',
    title: 'Important School Announcement',
    body: 'Dear Parents & Students,\n\nGreetings from Sharnbasva Residential Public School, Shorapur.\n\n[Enter announcement details here]\n\nRegards,\nPrincipal & School Administration\nSBR Public School, Shorapur',
  },
  {
    key: 'exam_timetable',
    label: 'Examination Timetable',
    title: 'Examination Timetable Released',
    body: 'Dear Parents & Students,\n\nThe upcoming Examination Timetable for SBR Public School has been published on the School Portal. Please check exam dates, timings, and Hall Ticket instructions.\n\nRegards,\nExamination Cell, SBR Public School',
  },
  {
    key: 'exam_results',
    label: 'Examination Results',
    title: 'Examination Results Published',
    body: 'Dear Parents & Students,\n\nThe Examination Results are now available on the SBR Public School Portal. Students may sign in using their Student ID to view and download their official Marks Sheet.\n\nRegards,\nPrincipal, SBR Public School, Shorapur',
  },
  {
    key: 'holiday_announcement',
    label: 'Holiday Announcements',
    title: 'School Holiday Notice',
    body: 'Dear Parents, Students & Staff,\n\nPlease note that Sharnbasva Residential Public School, Shorapur will remain closed on [Date] on account of [Occasion]. Regular classes will resume on [Resume Date].\n\nRegards,\nSchool Administration',
  },
  {
    key: 'fee_reminder',
    label: 'Fee Reminders',
    title: 'School Fee Reminder',
    body: 'Dear Parent,\n\nThis is a gentle reminder from Sharnbasva Residential Public School, Shorapur regarding the pending school fee installment due by [Due Date]. Kindly ignore if already paid.\n\nRegards,\nAccounts Office, SBR Public School',
  },
  {
    key: 'meeting_announcement',
    label: 'Meeting Announcements',
    title: 'Parent-Teacher / Staff Meeting Notice',
    body: 'Dear Parents / Staff,\n\nA meeting has been scheduled at Sharnbasva Residential Public School, Shorapur on [Date] at [Time]. Your presence is kindly requested.\n\nRegards,\nPrincipal, SBR Public School',
  },
  {
    key: 'important_notice',
    label: 'Important School Notices',
    title: 'Important School Notice',
    body: 'Dear Parents & Students,\n\nKindly take note of the following important circular from SBR Public School, Shorapur:\n\n[Enter notice details]\n\nRegards,\nSchool Office (Contact: 7795315210)',
  },
  {
    key: 'emergency_info',
    label: 'Emergency Information',
    title: 'Urgent School Update',
    body: 'URGENT NOTICE — SBR PUBLIC SCHOOL, SHORAPUR\n\nDear Parents & Staff,\n\n[Enter urgent information here]\n\nFor immediate assistance, contact the school office at 7795315210.\n\nRegards,\nSchool Administration',
  },
];

function formatWhatsAppDigits(raw: string): string | null {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

function maskMobileNumber(raw: string): string {
  const digits = (raw || '').replace(/[^0-9]/g, '');
  if (digits.length < 6) return raw || 'Not available';
  const last10 = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return `${last10.slice(0, 2)}******${last10.slice(-2)}`;
}

function buildWhatsAppUrl(phone: string, text: string): string | null {
  const digits = formatWhatsAppDigits(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function WhatsAppCommunicationModule() {
  const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
  const [students, setStudents] = useState<WhatsAppStudentRow[]>([]);
  const [teachers, setTeachers] = useState<WhatsAppTeacherRow[]>([]);
  const [classes, setClasses] = useState<WhatsAppClassRow[]>([]);
  const [logs, setLogs] = useState<WhatsAppLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Compose state
  const [recipientGroup, setRecipientGroup] = useState<RecipientGroupMode>('Selected Class');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<number[]>([]);
  const [individualRole, setIndividualRole] = useState<'student' | 'teacher'>('student');
  const [individualSearch, setIndividualSearch] = useState('');
  const [individualKey, setIndividualKey] = useState<string>('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [activeLogId, setActiveLogId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recRes, logRes] = await Promise.all([
        apiRequest<{
          students: WhatsAppStudentRow[];
          teachers: WhatsAppTeacherRow[];
          classes: WhatsAppClassRow[];
        }>('/api/whatsapp/recipients'),
        apiRequest<{ logs: WhatsAppLogItem[] }>('/api/whatsapp/logs'),
      ]);
      setStudents(recRes.students || []);
      setTeachers(recRes.teachers || []);
      setClasses(recRes.classes || []);
      setLogs(logRes.logs || []);
      if (!selectedClassId && recRes.classes && recRes.classes.length > 0) {
        setSelectedClassId(String(recRes.classes[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load WhatsApp directory.');
    } finally {
      setLoading(false);
    }
  }, [selectedClassId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const applyTemplate = (tpl: MessageTemplate) => {
    setTitle(tpl.title);
    setMessage(tpl.body);
    setSuccess(null);
    setError(null);
  };

  const toggleTeacherSelection = (id: number) => {
    setSelectedTeacherIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const individualOptions = useMemo(() => {
    const q = individualSearch.trim().toLowerCase();
    if (individualRole === 'student') {
      return students
        .filter((s) => {
          if (!q) return true;
          return (
            s.full_name.toLowerCase().includes(q) ||
            s.student_code.toLowerCase().includes(q) ||
            (s.class_name || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 80);
    }
    return teachers
      .filter((t) => {
        if (!q) return true;
        return (
          t.full_name.toLowerCase().includes(q) ||
          t.teacher_code.toLowerCase().includes(q) ||
          (t.designation || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [individualRole, individualSearch, students, teachers]);

  const resolvedRecipients = useMemo((): {
    valid: ResolvedRecipient[];
    missingCount: number;
    classLabel: string;
  } => {
    const valid: ResolvedRecipient[] = [];
    let missingCount = 0;
    let classLabel = '';

    const pushStudent = (s: WhatsAppStudentRow) => {
      const phone = s.guardian_phone || s.student_mobile || '';
      if (formatWhatsAppDigits(phone)) {
        valid.push({
          key: `stu-${s.id}`,
          name: s.full_name,
          code: s.student_code,
          role: 'Student / Parent',
          phone,
          class_name: s.class_name ? `${s.class_name} - ${s.section}` : '',
        });
      } else {
        missingCount += 1;
      }
    };

    const pushTeacher = (t: WhatsAppTeacherRow) => {
      if (formatWhatsAppDigits(t.phone)) {
        valid.push({
          key: `tch-${t.id}`,
          name: t.full_name,
          code: t.teacher_code,
          role: t.designation || 'Teacher',
          phone: t.phone,
          class_name: t.department || 'Teaching Staff',
        });
      } else {
        missingCount += 1;
      }
    };

    if (recipientGroup === 'All Students') {
      students.forEach(pushStudent);
    } else if (recipientGroup === 'All Teachers') {
      teachers.forEach(pushTeacher);
    } else if (recipientGroup === 'Selected Class') {
      const cid = Number(selectedClassId);
      const cls = classes.find((c) => c.id === cid);
      classLabel = cls ? `${cls.name} - ${cls.section}` : '';
      students.filter((s) => s.class_id === cid).forEach(pushStudent);
    } else if (recipientGroup === 'Selected Teachers') {
      teachers.filter((t) => selectedTeacherIds.includes(t.id)).forEach(pushTeacher);
    } else if (recipientGroup === 'Individual Message') {
      if (individualKey.startsWith('stu-')) {
        const sid = Number(individualKey.replace('stu-', ''));
        const st = students.find((s) => s.id === sid);
        if (st) {
          classLabel = st.class_name ? `${st.class_name} - ${st.section}` : '';
          pushStudent(st);
        }
      } else if (individualKey.startsWith('tch-')) {
        const tid = Number(individualKey.replace('tch-', ''));
        const tc = teachers.find((t) => t.id === tid);
        if (tc) pushTeacher(tc);
      }
    }

    return { valid, missingCount, classLabel };
  }, [recipientGroup, students, teachers, classes, selectedClassId, selectedTeacherIds, individualKey]);

  const formattedMessageText = useMemo(() => {
    const cleanTitle = title.trim();
    const cleanBody = message.trim();
    if (!cleanTitle && !cleanBody) return '';
    return cleanTitle ? `*${cleanTitle}*\n\n${cleanBody}` : cleanBody;
  }, [title, message]);

  const handleSavePreparedLog = async (
    initialStatus: 'Prepared' | 'Opened in WhatsApp' = 'Prepared'
  ) => {
    setError(null);
    setSuccess(null);
    if (!title.trim() || !message.trim()) {
      setError('Please enter both a Message Title and Message Content.');
      return null;
    }
    if (resolvedRecipients.valid.length === 0) {
      setError(
        'No recipients with valid 10-digit mobile numbers are selected. Please update mobile numbers in Student or Teaching Staff Management first.'
      );
      return null;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{ id: number; status: string }>('/api/whatsapp/logs', {
        method: 'POST',
        body: {
          title: title.trim(),
          message: message.trim(),
          recipient_group: recipientGroup,
          class_name: resolvedRecipients.classLabel,
          status: initialStatus,
          recipients: resolvedRecipients.valid.map((r) => ({
            name: r.name,
            role: r.role,
            phone: r.phone,
            class_name: r.class_name,
          })),
        },
      });
      setActiveLogId(res.id);
      setSuccess(
        `Message saved to history (${res.status}) for ${resolvedRecipients.valid.length} recipient(s). Use the "Open in WhatsApp" buttons below to send.`
      );
      const logRes = await apiRequest<{ logs: WhatsAppLogItem[] }>('/api/whatsapp/logs');
      setLogs(logRes.logs || []);
      return res.id;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save WhatsApp communication log.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateLogStatus = async (
    id: number,
    status: 'Prepared' | 'Opened in WhatsApp' | 'Confirmed Sent'
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/whatsapp/logs/${id}/status`, {
        method: 'PUT',
        body: { status },
      });
      setLogs((prev) => prev.map((l) => (l.id === id ? { ...l, status } : l)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update delivery status.');
    }
  };

  const handleDeleteLog = async (id: number) => {
    setError(null);
    try {
      await apiRequest(`/api/whatsapp/logs/${id}`, { method: 'DELETE' });
      setLogs((prev) => prev.filter((l) => l.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete log entry.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                WhatsApp Communication
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Prepare school circulars and open verified WhatsApp chats for students, parents, and
                teachers.
              </p>
            </div>
          </div>

          <div className="inline-flex p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setActiveTab('compose')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'compose'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>Compose</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-4 h-4" />
              <span>History ({logs.length})</span>
            </button>
          </div>
        </div>

        {/* Honest Free-Plan Notice */}
        <div className="mt-4 p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold">Official Free Click-to-Chat Mode:</span> Messages open
            directly in WhatsApp on your phone or computer via official{' '}
            <span className="font-mono">wa.me</span> links—100% free and reliable. Unattended
            automatic bulk sending requires a paid, verified WhatsApp Business API account, so each
            message is marked <span className="font-semibold">Prepared</span> or{' '}
            <span className="font-semibold">Opened in WhatsApp</span> until you confirm it was sent.
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading school contact directory...
        </div>
      ) : activeTab === 'compose' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Composer */}
          <div className="lg:col-span-7 space-y-5">
            {/* Step 1: Templates */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">
                1. Ready-Made School Templates (Optional)
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {WHATSAPP_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="text-left px-3 py-2 rounded-lg border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Step 2: Recipients */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">2. Select Recipients</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    'All Students',
                    'All Teachers',
                    'Selected Class',
                    'Selected Teachers',
                    'Individual Message',
                  ] as RecipientGroupMode[]
                ).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setRecipientGroup(mode);
                      setActiveLogId(null);
                    }}
                    className={`px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      recipientGroup === mode
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {recipientGroup === 'Selected Class' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Class & Section
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} - Section {c.section}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {recipientGroup === 'Selected Teachers' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      Choose Teachers ({selectedTeacherIds.length} selected)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTeacherIds(
                          selectedTeacherIds.length === teachers.length
                            ? []
                            : teachers.map((t) => t.id)
                        )
                      }
                      className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      {selectedTeacherIds.length === teachers.length ? 'Clear All' : 'Select All'}
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {teachers.map((t) => {
                      const hasMobile = Boolean(formatWhatsAppDigits(t.phone));
                      return (
                        <label
                          key={t.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={selectedTeacherIds.includes(t.id)}
                              onChange={() => toggleTeacherSelection(t.id)}
                              className="rounded border-slate-300"
                            />
                            <span className="font-medium text-slate-800 truncate">
                              {t.full_name}
                            </span>
                            <span className="text-slate-400">({t.designation})</span>
                          </span>
                          <span
                            className={`font-mono shrink-0 ${
                              hasMobile ? 'text-emerald-700' : 'text-amber-600'
                            }`}
                          >
                            {hasMobile ? maskMobileNumber(t.phone) : 'No mobile'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {recipientGroup === 'Individual Message' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIndividualRole('student');
                        setIndividualKey('');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        individualRole === 'student'
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      Student / Parent
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIndividualRole('teacher');
                        setIndividualKey('');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        individualRole === 'teacher'
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      Teacher
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={individualSearch}
                      onChange={(e) => setIndividualSearch(e.target.value)}
                      placeholder={`Search ${individualRole} by name or ID...`}
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>

                  <select
                    value={individualKey}
                    onChange={(e) => setIndividualKey(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">-- Select a {individualRole} --</option>
                    {individualRole === 'student'
                      ? (individualOptions as WhatsAppStudentRow[]).map((s) => (
                          <option key={s.id} value={`stu-${s.id}`}>
                            {s.full_name} ({s.student_code} · {s.class_name}-{s.section}) —{' '}
                            {s.guardian_phone || s.student_mobile
                              ? maskMobileNumber(s.guardian_phone || s.student_mobile)
                              : 'No mobile saved'}
                          </option>
                        ))
                      : (individualOptions as WhatsAppTeacherRow[]).map((t) => (
                          <option key={t.id} value={`tch-${t.id}`}>
                            {t.full_name} ({t.teacher_code}) —{' '}
                            {t.phone ? maskMobileNumber(t.phone) : 'No mobile saved'}
                          </option>
                        ))}
                  </select>
                </div>
              )}

              {/* Recipient summary counts */}
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-md">
                  <Users className="w-3.5 h-3.5" />
                  <span>{resolvedRecipients.valid.length} valid mobile number(s) ready</span>
                </span>
                {resolvedRecipients.missingCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-800 bg-amber-50 px-2.5 py-1 rounded-md">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {resolvedRecipients.missingCount} record(s) missing mobile number
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* Step 3: Message Content */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">3. Message Details</h3>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Message Title *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Annual Examination Timetable Notice"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Message Content *
                </label>
                <textarea
                  rows={6}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write your official school message here..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSavePreparedLog('Prepared')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save & Prepare WhatsApp Links'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Preview & Launch List */}
          <div className="lg:col-span-5 space-y-5">
            {/* Live Preview */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Message Preview</h3>
              <div className="rounded-xl bg-[#e7f8ec] border border-emerald-200 p-4 text-sm text-slate-800 whitespace-pre-wrap min-h-[120px] leading-relaxed">
                {formattedMessageText || (
                  <span className="text-slate-400 italic">
                    Select a template or type your message to preview how it will appear in
                    WhatsApp.
                  </span>
                )}
              </div>
            </div>

            {/* Recipient Click-to-Chat Launch List */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Recipients Ready to Open ({resolvedRecipients.valid.length})
                </h3>
                <span className="text-[11px] text-slate-500">Numbers masked for privacy</span>
              </div>

              {resolvedRecipients.valid.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-lg">
                  No contacts with saved mobile numbers match this selection. Add parent or teacher
                  mobile numbers in Student / Staff Management to enable WhatsApp links.
                </p>
              ) : (
                <div className="max-h-[400px] overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-lg">
                  {resolvedRecipients.valid.map((rec) => {
                    const waUrl = formattedMessageText
                      ? buildWhatsAppUrl(rec.phone, formattedMessageText)
                      : null;
                    return (
                      <div
                        key={rec.key}
                        className="p-3 flex items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{rec.name}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {rec.code} · {rec.class_name || rec.role} ·{' '}
                            <span className="font-mono">{maskMobileNumber(rec.phone)}</span>
                          </p>
                        </div>
                        {waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              if (activeLogId) {
                                handleUpdateLogStatus(activeLogId, 'Opened in WhatsApp');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                          >
                            <span>WhatsApp</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400 shrink-0">
                            Enter message first
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* MESSAGE HISTORY TAB */
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900">WhatsApp Communication History</h3>
          {logs.length === 0 ? (
            <div className="py-10 text-center bg-slate-50 rounded-xl text-sm text-slate-500">
              No WhatsApp messages have been prepared yet. Use the Compose tab to create your first
              communication.
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="border border-slate-200 rounded-xl p-4 space-y-3 hover:border-slate-300"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-800">{log.recipient_group}</span>
                        {log.class_name && <span>· {log.class_name}</span>}
                        <span>· {log.recipient_count} recipient(s)</span>
                        <span className="tabular-nums">· {log.created_at.slice(0, 16)}</span>
                      </div>
                      <h4 className="mt-1 text-sm sm:text-base font-bold text-slate-900">
                        {log.title}
                      </h4>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                          log.status === 'Confirmed Sent'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : log.status === 'Opened in WhatsApp'
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {log.status}
                      </span>
                      {log.status !== 'Confirmed Sent' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateLogStatus(log.id, 'Confirmed Sent')}
                          className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Mark Confirmed Sent
                        </button>
                      )}
                      {confirmDeleteId === log.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteLog(log.id)}
                            className="px-2.5 py-1 rounded-md bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-md bg-slate-100 text-slate-700 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(log.id)}
                          aria-label="Delete log"
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 whitespace-pre-wrap bg-slate-50 rounded-lg p-3">
                    {log.message}
                  </p>

                  {log.recipients && log.recipients.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLogId(expandedLogId === log.id ? null : log.id)
                        }
                        className="text-xs font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                      >
                        {expandedLogId === log.id
                          ? 'Hide recipient WhatsApp links'
                          : `Open WhatsApp links for ${log.recipients.length} recipient(s)`}
                      </button>

                      {expandedLogId === log.id && (
                        <div className="mt-2 max-h-56 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                          {log.recipients.map((r, idx) => {
                            const url = buildWhatsAppUrl(
                              r.phone,
                              `*${log.title}*\n\n${log.message}`
                            );
                            return (
                              <div
                                key={`${log.id}-${idx}`}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-slate-800">{r.name}</span>
                                  <span className="text-slate-500 ml-1.5">
                                    ({r.class_name || r.role}) ·{' '}
                                    <span className="font-mono">{maskMobileNumber(r.phone)}</span>
                                  </span>
                                </div>
                                {url && (
                                  <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() =>
                                      handleUpdateLogStatus(log.id, 'Opened in WhatsApp')
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shrink-0"
                                  >
                                    <span>Open</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
