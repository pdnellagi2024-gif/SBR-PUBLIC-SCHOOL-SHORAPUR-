import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  FileText,
  Layers,
  PlusCircle,
  Printer,
  RefreshCw,
  Search,
  Send,
  Settings,
  Star,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, triggerNativePrint } from '../../lib/api';
import { SchoolEmblem } from '../SchoolArtwork';
import {
  STAR_MONTH_OPTIONS,
  STAR_WEEK_OPTIONS,
  type AuthUser,
  type DigitalSignatureRecord,
  type SchoolClass,
  type StarOfTheWeekRecord,
  type StarOfTheWeekSettings,
  type StarOfTheWeekStatus,
  type StudentRecord,
} from '../../types/school';

interface StarOfTheWeekModuleProps {
  user: AuthUser;
}

interface WeekSummary {
  week_start: string;
  week_end: string;
  week_label: string;
  selected_month?: string;
  week_of_month?: string;
  total_count: number;
  published_count: number;
}

type ModuleTab = 'queue' | 'direct' | 'combined' | 'archive';

interface PosterSignatureSet {
  classTeacher: DigitalSignatureRecord | null;
  coordinator: DigitalSignatureRecord | null;
  headmaster: DigitalSignatureRecord | null;
}

interface PosterPreviewState {
  mode: 'individual' | 'combined';
  students: StarOfTheWeekRecord[];
  classLabel: string;
  weekLabel: string;
  selectedMonth: string;
  weekOfMonth: string;
  monthLabel: string;
  academicYear: string;
}

function formatMonthOnly(isoDate?: string): string {
  if (!isoDate) return '';
  try {
    const d = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
      month: 'long',
      timeZone: 'UTC',
    });
  } catch {
    return '';
  }
}

function formatAcademicYearDisplay(ay?: string): string {
  const trimmed = (ay || '2026-2027').trim();
  const m = /^(\d{4})\s*[-–]\s*(\d{4})$/.exec(trimmed);
  if (m) return `${m[1]}–${m[2].slice(2)}`;
  return trimmed.replace('-', '–');
}

function formatPeriodLabel(selectedMonth?: string, weekOfMonth?: string, fallbackLabel?: string): string {
  const m = (selectedMonth || '').trim();
  const w = (weekOfMonth || '').trim();
  if (m && w) return `${m} – ${w}`;
  if (m) return m;
  if (w) return w;
  return (fallbackLabel || '').trim();
}

function statusBadgeClass(status: StarOfTheWeekStatus): string {
  switch (status) {
    case 'Published':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Approved':
      return 'bg-blue-100 text-blue-800 border-blue-200';
    case 'Rejected':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    default:
      return 'bg-amber-100 text-amber-800 border-amber-200';
  }
}

function getInitials(name: string): string {
  return (name || 'S')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

function resolvePhotoSrc(rec: { photo_url?: string; photo_data_url?: string }): string {
  return rec.photo_url || rec.photo_data_url || '';
}

/**
 * Extracts a canonical Standard key & display label (e.g. "Class 10 - A" -> { key: "std-10", num: 10, label: "Class 10" })
 * so Admin can combine 2 or 3 students from the SAME standard (including Class 10 A & B).
 */
function parseStandardInfo(className: string): { key: string; num: number; label: string } {
  const cleaned = (className || '').trim();
  const match = cleaned.match(/\b(10|[1-9])(st|nd|rd|th)?\b/i);
  if (match) {
    const num = Number(match[1]);
    return {
      key: `std-${num}`,
      num,
      label: `Class ${num}`,
    };
  }
  return {
    key: cleaned.toLowerCase(),
    num: 99,
    label: cleaned || 'Class',
  };
}

/**
 * Normalizes any uploaded image (JPG, PNG, WebP, or oversized camera photo) into a crisp,
 * aspect-ratio-preserving JPEG <= 320 KB so:
 * 1) PDFKit can ALWAYS embed it without WebP errors.
 * 2) The server can persist a durable photo_data_url in SQLite + Firebase Firestore across restarts.
 * 3) Student faces are NEVER cropped or distorted.
 */
async function normalizeImageToJpegFile(file: File): Promise<{ file: File; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read the selected image file.'));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    if (!naturalW || !naturalH) {
      throw new Error('Selected file is not a valid image.');
    }

    const maxDim = 820;
    const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        file,
        previewUrl: await new Promise<string>((res) => {
          const fr = new FileReader();
          fr.onload = () => res(typeof fr.result === 'string' ? fr.result : '');
          fr.readAsDataURL(file);
        }),
      };
    }

    // Fill clean white backdrop (prevents black background if transparent PNG is converted)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let quality = 0.86;
    let blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );

    // Step down quality slightly if needed so photo_data_url stays safely under 340 KB
    while (blob && blob.size > 340 * 1024 && quality > 0.55) {
      quality -= 0.08;
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality)
      );
    }

    if (!blob) {
      throw new Error('Could not process student photograph.');
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'student_photo';
    const normalizedFile = new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
    const previewUrl = canvas.toDataURL('image/jpeg', Math.min(quality, 0.82));
    return { file: normalizedFile, previewUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function StarOfTheWeekModule({ user }: StarOfTheWeekModuleProps) {
  const isAdmin = user.role === 'admin';
  const [activeTab, setActiveTab] = useState<ModuleTab>(isAdmin ? 'queue' : 'direct');

  const [records, setRecords] = useState<StarOfTheWeekRecord[]>([]);
  const [allEligiblePdfRecords, setAllEligiblePdfRecords] = useState<StarOfTheWeekRecord[]>([]);
  const [weeks, setWeeks] = useState<WeekSummary[]>([]);
  const [settings, setSettings] = useState<StarOfTheWeekSettings | null>(null);
  const [eligibleClasses, setEligibleClasses] = useState<SchoolClass[]>([]);
  const [allEligibleClasses, setAllEligibleClasses] = useState<SchoolClass[]>([]);
  const [studentsInClass, setStudentsInClass] = useState<StudentRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters for Records / Archive
  const [filterWeek, setFilterWeek] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Admin Deadline Settings form
  const [deadlineInput, setDeadlineInput] = useState('15:15');
  const [submissionOpenInput, setSubmissionOpenInput] = useState(true);
  const [enforceDeadlineInput, setEnforceDeadlineInput] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Nomination / Direct Selection form (Month & Week intentionally start empty — NEVER auto-selected)
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [weekOfMonth, setWeekOfMonth] = useState('');
  const [weekStart, setWeekStart] = useState('');
  const [weekEnd, setWeekEnd] = useState('');
  const [criteriaClasswork, setCriteriaClasswork] = useState('');
  const [criteriaTestScores, setCriteriaTestScores] = useState('');
  const [criteriaImprovement, setCriteriaImprovement] = useState('');
  const [criteriaParticipation, setCriteriaParticipation] = useState('');
  const [achievements, setAchievements] = useState('');
  const [appreciationMessage, setAppreciationMessage] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [sendNotifyOnDirect, setSendNotifyOnDirect] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Combined Star of the Week PDF builder state (2 or 3 students from the SAME standard)
  const [combinedStandardKey, setCombinedStandardKey] = useState('');
  const [combinedWeekFilter, setCombinedWeekFilter] = useState('');
  const [combinedSelectedIds, setCombinedSelectedIds] = useState<number[]>([]);

  // Interactive Poster Preview Modal (Individual or Combined 2/3 Students)
  const [posterPreview, setPosterPreview] = useState<PosterPreviewState | null>(null);
  const [posterSignatures, setPosterSignatures] = useState<PosterSignatureSet>({
    classTeacher: null,
    coordinator: null,
    headmaster: null,
  });
  const [pendingAutoPrint, setPendingAutoPrint] = useState(false);

  // Publish modal
  const [publishModalRecord, setPublishModalRecord] = useState<StarOfTheWeekRecord | null>(null);
  const [publishMessageDraft, setPublishMessageDraft] = useState('');
  const [publishSendNotification, setPublishSendNotification] = useState(false);

  // Edit modal
  const [editRecord, setEditRecord] = useState<StarOfTheWeekRecord | null>(null);
  const [editSelectedMonth, setEditSelectedMonth] = useState('');
  const [editWeekOfMonth, setEditWeekOfMonth] = useState('');
  const [editWeekStart, setEditWeekStart] = useState('');
  const [editWeekEnd, setEditWeekEnd] = useState('');
  const [editClasswork, setEditClasswork] = useState('');
  const [editTestScores, setEditTestScores] = useState('');
  const [editImprovement, setEditImprovement] = useState('');
  const [editParticipation, setEditParticipation] = useState('');
  const [editAchievements, setEditAchievements] = useState('');
  const [editMessage, setEditMessage] = useState('');
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);
  const [editPhotoPreview, setEditPhotoPreview] = useState<string | null>(null);

  // Delete confirmation modal
  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState<StarOfTheWeekRecord | null>(null);

  // Manual Notify modal
  const [notifyModalRecord, setNotifyModalRecord] = useState<StarOfTheWeekRecord | null>(null);
  const [notifyAudience, setNotifyAudience] = useState<'All' | 'Class' | 'Teachers' | 'Students'>('All');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterWeek) params.set('week_start', filterWeek);
      if (filterClassId) params.set('class_id', filterClassId);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const [listRes, allRes, classRes] = await Promise.all([
        apiRequest<{
          records: StarOfTheWeekRecord[];
          weeks: WeekSummary[];
          settings: StarOfTheWeekSettings;
        }>(`/api/star-of-the-week?${params.toString()}`),
        apiRequest<{
          records: StarOfTheWeekRecord[];
        }>('/api/star-of-the-week'),
        apiRequest<{
          classes: SchoolClass[];
          allEligibleClasses: SchoolClass[];
          defaultWeek: { weekStart: string; weekEnd: string };
        }>('/api/star-of-the-week/eligible-classes'),
      ]);

      setRecords(listRes.records || []);
      setAllEligiblePdfRecords(
        (allRes.records || []).filter((r) => r.status === 'Published' || r.status === 'Approved')
      );
      setWeeks(listRes.weeks || []);
      if (listRes.settings) {
        setSettings(listRes.settings);
        setDeadlineInput(listRes.settings.submission_deadline || '15:15');
        setSubmissionOpenInput(listRes.settings.is_submission_open);
        setEnforceDeadlineInput(listRes.settings.enforce_deadline);
      }
      const nextEligibleClasses = classRes.classes || [];
      setEligibleClasses(nextEligibleClasses);
      setAllEligibleClasses(classRes.allEligibleClasses || []);
      if (classRes.defaultWeek) {
        setWeekStart((prev) => prev || classRes.defaultWeek.weekStart);
        setWeekEnd((prev) => prev || classRes.defaultWeek.weekEnd);
      }
      if (nextEligibleClasses.length > 0) {
        setSelectedClassId((prev) =>
          prev && nextEligibleClasses.some((c) => String(c.id) === prev)
            ? prev
            : String(nextEligibleClasses[0].id)
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Star of the Week records.');
    } finally {
      setLoading(false);
    }
  }, [filterWeek, filterClassId, searchQuery]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Load students ONLY when selectedClassId changes (never re-fetch on student selection)
  useEffect(() => {
    if (!selectedClassId) {
      setStudentsInClass([]);
      setSelectedStudentId('');
      return;
    }
    let active = true;
    apiRequest<{ students: StudentRecord[] }>(`/api/students?class_id=${selectedClassId}`)
      .then((res) => {
        if (!active) return;
        const list = res.students || [];
        setStudentsInClass(list);
        setSelectedStudentId((prev) => {
          if (prev && list.some((s) => String(s.id) === prev)) return prev;
          return list.length > 0 ? String(list[0].id) : '';
        });
      })
      .catch(() => {
        if (active) {
          setStudentsInClass([]);
          setSelectedStudentId('');
        }
      });
    return () => {
      active = false;
    };
  }, [selectedClassId]);

  const selectedStudent = useMemo(
    () => studentsInClass.find((s) => String(s.id) === selectedStudentId) || null,
    [studentsInClass, selectedStudentId]
  );

  // Build Standards (Classes 1 to 10) list for the Combined PDF Builder
  const standardOptions = useMemo(() => {
    const map = new Map<string, { key: string; num: number; label: string; count: number }>();
    for (const c of allEligibleClasses) {
      const info = parseStandardInfo(c.name);
      if (!map.has(info.key)) {
        map.set(info.key, { ...info, count: 0 });
      }
    }
    for (const r of allEligiblePdfRecords) {
      const info = parseStandardInfo(r.class_name);
      const existing = map.get(info.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(info.key, { ...info, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.num - b.num);
  }, [allEligibleClasses, allEligiblePdfRecords]);

  // Auto-select first standard that has >= 2 approved/published students (or first standard with any)
  useEffect(() => {
    if (standardOptions.length === 0) return;
    setCombinedStandardKey((prev) => {
      if (prev && standardOptions.some((s) => s.key === prev)) return prev;
      const withMultiple = standardOptions.find((s) => s.count >= 2);
      if (withMultiple) return withMultiple.key;
      const withAny = standardOptions.find((s) => s.count > 0);
      return withAny ? withAny.key : standardOptions[0].key;
    });
  }, [standardOptions]);

  // Approved/published candidates in the selected standard for Combined PDF
  const combinedCandidates = useMemo(() => {
    if (!combinedStandardKey) return [];
    return allEligiblePdfRecords.filter((r) => {
      const sameStd = parseStandardInfo(r.class_name).key === combinedStandardKey;
      const sameWeek = !combinedWeekFilter || r.week_start === combinedWeekFilter;
      return sameStd && sameWeek;
    });
  }, [allEligiblePdfRecords, combinedStandardKey, combinedWeekFilter]);

  // Keep selected IDs synced with valid candidates
  useEffect(() => {
    const validIds = new Set(combinedCandidates.map((r) => r.id));
    setCombinedSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [combinedCandidates]);

  const combinedSelectedStudents = useMemo(() => {
    const byId = new Map(combinedCandidates.map((r) => [r.id, r]));
    return combinedSelectedIds
      .map((id) => byId.get(id))
      .filter((r): r is StarOfTheWeekRecord => Boolean(r));
  }, [combinedCandidates, combinedSelectedIds]);

  const handleToggleCombinedStudent = (recId: number) => {
    setError(null);
    setCombinedSelectedIds((prev) => {
      if (prev.includes(recId)) {
        return prev.filter((id) => id !== recId);
      }
      if (prev.length >= 3) {
        setError('You can select a maximum of 3 students from the same class for one Combined PDF.');
        return prev;
      }
      return [...prev, recId];
    });
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0] || null;
    if (!rawFile) {
      setPhotoFile(null);
      setPhotoPreview(null);
      return;
    }
    setProcessingPhoto(true);
    setError(null);
    try {
      const { file, previewUrl } = await normalizeImageToJpegFile(rawFile);
      setPhotoFile(file);
      setPhotoPreview(previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process selected photo.');
      setPhotoFile(null);
      setPhotoPreview(null);
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleEditPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0] || null;
    if (!rawFile) {
      setEditPhotoFile(null);
      setEditPhotoPreview(null);
      return;
    }
    setError(null);
    try {
      const { file, previewUrl } = await normalizeImageToJpegFile(rawFile);
      setEditPhotoFile(file);
      setEditPhotoPreview(previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process replacement photo.');
      setEditPhotoFile(null);
      setEditPhotoPreview(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ settings: StarOfTheWeekSettings }>(
        '/api/star-of-the-week/settings',
        {
          method: 'PUT',
          body: {
            submission_deadline: deadlineInput,
            is_submission_open: submissionOpenInput,
            enforce_deadline: enforceDeadlineInput,
          },
        }
      );
      setSettings(res.settings);
      setNotice(
        `Saved deadline settings: ${res.settings.submission_deadline_display} IST · Submissions ${
          res.settings.is_submission_open ? 'Open' : 'Closed'
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save deadline settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSubmitNomination = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !selectedStudentId) {
      setError('Please select a class (1st–10th Standard) and a student.');
      return;
    }
    if (!selectedMonth) {
      setError('Please select the Month (January through December) before saving.');
      return;
    }
    if (!weekOfMonth) {
      setError('Please select the Week (First Week to Fourth Week) before saving.');
      return;
    }
    if (!achievements.trim() && !appreciationMessage.trim()) {
      setError('Please enter student achievements or a short appreciation message.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append('class_id', selectedClassId);
      formData.append('student_id', selectedStudentId);
      formData.append('selected_month', selectedMonth);
      formData.append('week_of_month', weekOfMonth);
      formData.append('week_start', weekStart);
      formData.append('week_end', weekEnd);
      formData.append('criteria_classwork', criteriaClasswork.trim());
      formData.append('criteria_test_scores', criteriaTestScores.trim());
      formData.append('criteria_improvement', criteriaImprovement.trim());
      formData.append('criteria_participation', criteriaParticipation.trim());
      formData.append('achievements', achievements.trim());
      formData.append('appreciation_message', appreciationMessage.trim());
      formData.append('publish_immediately', 'true');
      formData.append('send_notification', String(sendNotifyOnDirect));
      if (photoFile) {
        formData.append('photo', photoFile);
      }

      const res = await apiRequest<{ record: StarOfTheWeekRecord }>('/api/star-of-the-week', {
        method: 'POST',
        formData,
      });

      const savedPeriod = formatPeriodLabel(
        res.record.selected_month || selectedMonth,
        res.record.week_of_month || weekOfMonth,
        res.record.week_label
      );
      setSelectedMonth('');
      setWeekOfMonth('');
      setCriteriaClasswork('');
      setCriteriaTestScores('');
      setCriteriaImprovement('');
      setCriteriaParticipation('');
      setAchievements('');
      setAppreciationMessage('');
      setPhotoFile(null);
      setPhotoPreview(null);
      if (photoInputRef.current) photoInputRef.current.value = '';
      setSendNotifyOnDirect(false);

      setNotice(
        `Saved & published ${res.record.student_name} (${res.record.class_name} · ${savedPeriod}) as Star of the Week on the Home Page.`
      );
      setActiveTab('queue');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Star of the Week entry.');
    } finally {
      setSaving(false);
    }
  };

  const openPublishModal = (rec: StarOfTheWeekRecord) => {
    setPublishModalRecord(rec);
    setPublishMessageDraft(rec.appreciation_message || rec.achievements || '');
    setPublishSendNotification(false);
  };

  const handleConfirmPublish = async () => {
    if (!publishModalRecord) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ record: StarOfTheWeekRecord }>(
        `/api/star-of-the-week/${publishModalRecord.id}/publish`,
        {
          method: 'POST',
          body: {
            appreciation_message: publishMessageDraft.trim(),
            send_notification: publishSendNotification,
          },
        }
      );
      setPublishModalRecord(null);
      setNotice(
        `Published ${res.record.student_name} (${res.record.class_name}) on the Home Page${
          publishSendNotification ? ' and sent school notification.' : '.'
        }`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmManualNotify = async () => {
    if (!notifyModalRecord) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/star-of-the-week/${notifyModalRecord.id}/notify`, {
        method: 'POST',
        body: { target_audience: notifyAudience },
      });
      setNotice(
        `Notification published to ${notifyAudience} for ${notifyModalRecord.student_name}.`
      );
      setNotifyModalRecord(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send notification.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (rec: StarOfTheWeekRecord) => {
    setEditRecord(rec);
    setEditSelectedMonth(rec.selected_month || '');
    setEditWeekOfMonth(rec.week_of_month || '');
    setEditWeekStart(rec.week_start || '');
    setEditWeekEnd(rec.week_end || '');
    setEditClasswork(rec.criteria_classwork || '');
    setEditTestScores(rec.criteria_test_scores || '');
    setEditImprovement(rec.criteria_improvement || '');
    setEditParticipation(rec.criteria_participation || '');
    setEditAchievements(rec.achievements || '');
    setEditMessage(rec.appreciation_message || '');
    setEditPhotoFile(null);
    setEditPhotoPreview(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRecord) return;
    if (!editSelectedMonth) {
      setError('Please select the Month (January through December) before saving changes.');
      return;
    }
    if (!editWeekOfMonth) {
      setError('Please select the Week (First Week to Fourth Week) before saving changes.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append('selected_month', editSelectedMonth);
      formData.append('week_of_month', editWeekOfMonth);
      if (editWeekStart) formData.append('week_start', editWeekStart);
      if (editWeekEnd) formData.append('week_end', editWeekEnd);
      formData.append('criteria_classwork', editClasswork.trim());
      formData.append('criteria_test_scores', editTestScores.trim());
      formData.append('criteria_improvement', editImprovement.trim());
      formData.append('criteria_participation', editParticipation.trim());
      formData.append('achievements', editAchievements.trim());
      formData.append('appreciation_message', editMessage.trim());
      if (editPhotoFile) {
        formData.append('photo', editPhotoFile);
      }
      await apiRequest(`/api/star-of-the-week/${editRecord.id}`, {
        method: 'PUT',
        formData,
      });
      setEditRecord(null);
      setEditPhotoFile(null);
      setEditPhotoPreview(null);
      setNotice(`Updated Star of the Week record for ${editRecord.student_name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteRecord) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/star-of-the-week/${confirmDeleteRecord.id}`, {
        method: 'DELETE',
      });
      setNotice(`Removed Star of the Week record for ${confirmDeleteRecord.student_name}.`);
      setConfirmDeleteRecord(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadHonourRollPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterWeek) params.set('week_start', filterWeek);
      if (filterClassId) params.set('class_id', filterClassId);
      await downloadAuthenticatedFile(
        `/api/reports/pdf/star-of-the-week?${params.toString()}`,
        `SBR_Star_Of_The_Week_${filterWeek || 'Honour_Roll'}.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download PDF report.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const buildPosterMeta = (students: StarOfTheWeekRecord[], mode: 'individual' | 'combined'): PosterPreviewState => {
    const uniqueSections = Array.from(new Set(students.map((s) => s.section).filter(Boolean)));
    const firstClass = students[0]?.class_name || 'Class';
    const classLabel =
      uniqueSections.length === 1
        ? `${firstClass} – Section ${uniqueSections[0]}`
        : `${firstClass} (${uniqueSections.map((s) => `Sec ${s}`).join(' & ')})`;
    const uniqueWeeks = Array.from(new Set(students.map((s) => s.week_label).filter(Boolean)));
    const weekLabel = uniqueWeeks.length === 1 ? uniqueWeeks[0] : uniqueWeeks.join(' / ');
    const uniqueMonths = Array.from(
      new Set(students.map((s) => (s.selected_month || '').trim()).filter(Boolean))
    );
    const selectedMonthLabel =
      uniqueMonths.length === 1
        ? uniqueMonths[0]
        : uniqueMonths.length > 1
        ? uniqueMonths.join(' / ')
        : formatMonthOnly(students[0]?.week_start);
    const uniqueWeeksOfMonth = Array.from(
      new Set(students.map((s) => (s.week_of_month || '').trim()).filter(Boolean))
    );
    const weekOfMonthLabel =
      uniqueWeeksOfMonth.length === 1 ? uniqueWeeksOfMonth[0] : uniqueWeeksOfMonth.join(' / ');
    const academicYear = students[0]?.academic_year || '2026-2027';
    return {
      mode,
      students,
      classLabel,
      weekLabel,
      selectedMonth: selectedMonthLabel,
      weekOfMonth: weekOfMonthLabel,
      monthLabel: selectedMonthLabel,
      academicYear,
    };
  };

  const handleDownloadCertificatePdf = async (
    students: StarOfTheWeekRecord[],
    mode: 'individual' | 'combined'
  ) => {
    if (students.length === 0) return;
    if (mode === 'combined' && (students.length < 2 || students.length > 3)) {
      setError('Please select 2 or 3 published students from the same class for a Combined PDF.');
      return;
    }
    const key = students.map((s) => s.id).join(',');
    setDownloadingCertId(key);
    setError(null);
    try {
      const safeClass = (students[0]?.class_name || 'Class').replace(/[^a-zA-Z0-9]+/g, '_');
      const filename =
        mode === 'individual'
          ? `SBR_Star_Of_The_Week_${students[0].student_name.replace(/[^a-zA-Z0-9]+/g, '_')}_${safeClass}.pdf`
          : `SBR_Combined_Star_Of_The_Week_${safeClass}_${students.length}_Students.pdf`;
      await downloadAuthenticatedFile(
        `/api/reports/pdf/star-of-the-week/certificate?ids=${encodeURIComponent(key)}&mode=${mode}`,
        filename
      );
      setNotice(
        mode === 'individual'
          ? `Downloaded Individual Star of the Week PDF for ${students[0].student_name}.`
          : `Downloaded Combined Star of the Week PDF (${students.length} students · ${students[0].class_name}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate Star of the Week PDF.');
    } finally {
      setDownloadingCertId(null);
    }
  };

  const executePosterPrint = useCallback((poster: PosterPreviewState) => {
    const jobName =
      poster.mode === 'individual'
        ? `SBR Star of the Week - ${poster.students[0]?.student_name || 'Certificate'}`
        : `SBR Combined Star of the Week - ${poster.classLabel}`;

    document.body.classList.add('sotw-printing-poster');
    const cleanup = () => {
      document.body.classList.remove('sotw-printing-poster');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    setTimeout(() => {
      triggerNativePrint(jobName);
      // Fallback cleanup for mobile WebViews that do not always fire afterprint
      setTimeout(cleanup, 3000);
    }, 120);
  }, []);

  useEffect(() => {
    if (pendingAutoPrint && posterPreview) {
      setPendingAutoPrint(false);
      executePosterPrint(posterPreview);
    }
  }, [pendingAutoPrint, posterPreview, executePosterPrint]);

  const handleOpenPreview = (students: StarOfTheWeekRecord[], mode: 'individual' | 'combined', autoPrint = false) => {
    if (mode === 'combined' && (students.length < 2 || students.length > 3)) {
      setError('Please select 2 or 3 published students from the same class.');
      return;
    }
    setError(null);
    setPosterPreview(buildPosterMeta(students, mode));
    setPosterSignatures({ classTeacher: null, coordinator: null, headmaster: null });

    const first = students[0];
    if (first) {
      const qs = new URLSearchParams();
      if (first.class_id) qs.set('class_id', String(first.class_id));
      if (first.nominated_by_role === 'teacher' && first.nominated_by_id) {
        qs.set('teacher_id', String(first.nominated_by_id));
      }
      apiRequest<PosterSignatureSet>(`/api/signatures/directory?${qs.toString()}`)
        .then((res) => {
          setPosterSignatures({
            classTeacher: res.classTeacher || null,
            coordinator: res.coordinator || null,
            headmaster: res.headmaster || null,
          });
        })
        .catch(() => {
          // Leave signature lines cleanly blank if none saved
        });
    }

    if (autoPrint) {
      setPendingAutoPrint(true);
    }
  };

  const publishedRecords = useMemo(
    () => records.filter((r) => r.status === 'Published'),
    [records]
  );
  const displayedRecords = activeTab === 'archive' ? publishedRecords : records;

  const selectedStandardMeta = useMemo(
    () => standardOptions.find((s) => s.key === combinedStandardKey) || null,
    [standardOptions, combinedStandardKey]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-white rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-amber-300 text-xs font-bold tracking-wider uppercase">
            <Star className="w-4 h-4 fill-amber-300" />
            <span>Weekly Student Recognition · Classes 1 to 10</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Star of the Week
          </h1>
          <p className="text-xs sm:text-sm text-blue-100 max-w-2xl">
            Select and publish weekly Star of the Week students from Classes 1 to 10 directly to the
            Home Page, and generate Individual or Combined (2–3 Students) A4 Star of the Week PDFs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('combined')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-extrabold cursor-pointer shadow-xs"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Generate Combined PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadHonourRollPdf()}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloadingPdf ? 'Generating...' : 'Honour Roll PDF'}</span>
          </button>
        </div>
      </section>

      {/* Submission Deadline Banner / Admin Settings */}
      {settings && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 no-print">
          {isAdmin ? (
            <form
              onSubmit={handleSaveSettings}
              className="flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <Settings className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Teacher Submission Deadline Setting
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Default deadline is <span className="font-semibold">3:15 PM IST</span>. Current
                    IST time:{' '}
                    <span className="font-mono font-semibold">{settings.current_ist_time}</span>.
                    Administrators can submit or publish at any time.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span>Deadline:</span>
                  <input
                    type="time"
                    value={deadlineInput}
                    onChange={(e) => setDeadlineInput(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                    required
                  />
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={submissionOpenInput}
                    onChange={(e) => setSubmissionOpenInput(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>Submissions Open</span>
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enforceDeadlineInput}
                    onChange={(e) => setEnforceDeadlineInput(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>Enforce Cutoff</span>
                </label>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-800 hover:bg-blue-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {savingSettings ? 'Saving...' : 'Save Deadline'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-semibold text-slate-800">
                  Teacher Nomination Deadline: {settings.submission_deadline_display} IST
                </span>
                <span className="text-slate-500">· Current IST: {settings.current_ist_time}</span>
              </div>
              <span
                className={`px-2.5 py-1 rounded-md font-bold ${
                  !settings.is_submission_open ||
                  (settings.enforce_deadline && settings.is_past_deadline_now)
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {!settings.is_submission_open
                  ? 'Submissions Closed by Admin'
                  : settings.enforce_deadline && settings.is_past_deadline_now
                  ? 'Past Today’s Cutoff'
                  : 'Open for Nominations'}
              </span>
            </div>
          )}
        </section>
      )}

      {/* Feedback Alerts */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 no-print">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-600 hover:text-rose-900 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 no-print">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 no-print">
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            activeTab === 'queue'
              ? 'bg-blue-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Star of the Week Records ({records.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('direct')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            activeTab === 'direct'
              ? 'bg-blue-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <PlusCircle className="w-4 h-4" />
          <span>Select &amp; Publish Star (Classes 1–10)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('combined')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            activeTab === 'combined'
              ? 'bg-amber-500 text-blue-950 shadow-xs'
              : 'bg-amber-50 border border-amber-300 text-amber-950 hover:bg-amber-100'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Generate Combined Star of the Week PDF</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('archive')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
            activeTab === 'archive'
              ? 'bg-blue-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>Published Honour Roll ({publishedRecords.length})</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB: GENERATE COMBINED STAR OF THE WEEK PDF (2 OR 3 STUDENTS SAME STD) */}
      {/* ===================================================================== */}
      {activeTab === 'combined' && (
        <section className="space-y-5 no-print">
          <div className="bg-white border-2 border-amber-300/80 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-amber-700 text-xs font-extrabold uppercase tracking-wider">
                  <Users className="w-4 h-4" />
                  <span>Multiple Students · Same Standard · Single A4 Poster PDF</span>
                </div>
                <h2 className="text-xl font-extrabold text-blue-950">
                  Generate Combined Star of the Week PDF
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
                  Select a standard (Classes 1 to 10) and pick <strong>2 or 3</strong> published
                  Star of the Week students from that <strong>same class</strong> to generate one
                  balanced, decorated Star of the Week A4 PDF poster with school logo, photographs,
                  names, and appreciation messages.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border ${
                    combinedSelectedStudents.length >= 2 && combinedSelectedStudents.length <= 3
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  Selected: {combinedSelectedStudents.length} / 3 Students
                </span>
                {combinedSelectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCombinedSelectedIds([])}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>
            </div>

            {/* Step 1 & Step 2: Standard & Week selectors */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  1. Select Class / Standard (Classes 1–10) *
                </label>
                <select
                  value={combinedStandardKey}
                  onChange={(e) => {
                    setCombinedStandardKey(e.target.value);
                    setCombinedSelectedIds([]);
                    setError(null);
                  }}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-900 bg-white"
                >
                  {standardOptions.map((std) => (
                    <option key={std.key} value={std.key}>
                      {std.label} ({std.count} published)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  2. Filter by Week (Optional)
                </label>
                <select
                  value={combinedWeekFilter}
                  onChange={(e) => {
                    setCombinedWeekFilter(e.target.value);
                    setCombinedSelectedIds([]);
                  }}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white"
                >
                  <option value="">All Weeks</option>
                  {weeks.map((w) => (
                    <option key={w.week_start} value={w.week_start}>
                      {formatPeriodLabel(w.selected_month, w.week_of_month, w.week_label)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col justify-end">
                <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-950">
                  <span className="font-bold block">Layout Mode:</span>
                  {combinedSelectedStudents.length === 2
                    ? 'Balanced 2-Student Landscape A4 Poster'
                    : combinedSelectedStudents.length === 3
                    ? 'Balanced 3-Student Landscape A4 Poster'
                    : 'Choose 2 or 3 students below to unlock PDF'}
                </div>
              </div>
            </div>

            {/* Step 3: Selectable Student Cards for the Chosen Standard */}
            {combinedCandidates.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
                <Star className="w-9 h-9 text-amber-400 mx-auto" />
                <p className="text-sm font-bold text-slate-800">
                  No Published Stars found in {selectedStandardMeta?.label || 'this class'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Select and publish at least 2 students in{' '}
                  {selectedStandardMeta?.label || 'this class'} first, then return here to generate
                  a Combined Star of the Week PDF.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('direct')}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 hover:bg-blue-900 text-white text-xs font-bold cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Add Star of the Week Student</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-700">
                  3. Tap to select 2 or 3 students from {selectedStandardMeta?.label} (
                  {combinedCandidates.length} available):
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {combinedCandidates.map((rec) => {
                    const selIdx = combinedSelectedIds.indexOf(rec.id);
                    const isSelected = selIdx !== -1;
                    const photoSrc = resolvePhotoSrc(rec);
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => handleToggleCombinedStudent(rec.id)}
                        className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer flex flex-col gap-3 ${
                          isSelected
                            ? 'bg-blue-50/70 border-blue-800 ring-2 ring-amber-400/70 shadow-xs'
                            : 'bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-16 h-20 rounded-lg overflow-hidden bg-slate-50 border border-amber-400 flex items-center justify-center shrink-0">
                            {photoSrc ? (
                              <img
                                src={photoSrc}
                                alt={rec.student_name}
                                onError={(e) => {
                                  if (
                                    rec.photo_data_url &&
                                    e.currentTarget.src !== rec.photo_data_url
                                  ) {
                                    e.currentTarget.src = rec.photo_data_url;
                                  }
                                }}
                                className="w-full h-full object-contain bg-slate-50"
                              />
                            ) : (
                              <div className="w-full h-full bg-blue-950 text-white flex items-center justify-center font-extrabold text-base">
                                {getInitials(rec.student_name)}
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-extrabold text-slate-900 leading-snug">
                                {rec.student_name}
                              </p>
                              <span
                                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-extrabold ${
                                  isSelected
                                    ? 'bg-blue-900 text-amber-300'
                                    : 'border-2 border-slate-300 text-transparent'
                                }`}
                              >
                                {isSelected ? selIdx + 1 : <Check className="w-3.5 h-3.5" />}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-blue-800 mt-0.5">
                              {rec.class_name} – Sec {rec.section}
                              {rec.roll_number ? ` · Roll #${rec.roll_number}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {rec.selected_month || rec.week_of_month ? (
                                <span className="font-bold text-amber-800">
                                  {formatPeriodLabel(rec.selected_month, rec.week_of_month, rec.week_label)}
                                </span>
                              ) : (
                                rec.week_label
                              )}
                            </p>
                            <span
                              className={`inline-block mt-1.5 px-2 py-0.5 rounded border text-[10px] font-bold ${statusBadgeClass(
                                rec.status
                              )}`}
                            >
                              {rec.status}
                            </span>
                          </div>
                        </div>

                        {(rec.appreciation_message || rec.achievements) && (
                          <p className="text-xs text-slate-600 line-clamp-2 border-t border-slate-100 pt-2">
                            {rec.appreciation_message
                              ? `“${rec.appreciation_message}”`
                              : rec.achievements}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 4: Preview, Download, Print Combined PDF Actions */}
            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                {combinedSelectedStudents.length < 2 ? (
                  <span>
                    Select at least <strong>2 students</strong> (up to 3) from{' '}
                    <strong>{selectedStandardMeta?.label || 'the selected class'}</strong> to enable
                    Combined PDF generation.
                  </span>
                ) : (
                  <span className="text-emerald-800 font-semibold">
                    Ready: {combinedSelectedStudents.map((s) => s.student_name).join(', ')} (
                    {selectedStandardMeta?.label})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={combinedSelectedStudents.length < 2 || combinedSelectedStudents.length > 3}
                  onClick={() => handleOpenPreview(combinedSelectedStudents, 'combined', false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-300 text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Eye className="w-4 h-4" />
                  <span>Preview PDF</span>
                </button>

                <button
                  type="button"
                  disabled={
                    combinedSelectedStudents.length < 2 ||
                    combinedSelectedStudents.length > 3 ||
                    downloadingCertId !== null
                  }
                  onClick={() =>
                    void handleDownloadCertificatePdf(combinedSelectedStudents, 'combined')
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-950 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                >
                  <Download className="w-4 h-4 text-amber-300" />
                  <span>
                    {downloadingCertId === combinedSelectedIds.join(',')
                      ? 'Generating PDF...'
                      : 'Download PDF'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={combinedSelectedStudents.length < 2 || combinedSelectedStudents.length > 3}
                  onClick={() => handleOpenPreview(combinedSelectedStudents, 'combined', true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print PDF</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* FORM TAB: Teacher Nomination OR Admin Direct Selection                */}
      {/* ===================================================================== */}
      {activeTab === 'direct' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 no-print">
          <div className="mb-5">
            <h2 className="text-lg font-extrabold text-slate-900">
              Select &amp; Publish Star of the Week (Classes 1 to 10)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Submitted student details and photographs are saved permanently and published directly
              to the Home Page without overwriting previous weeks.
            </p>
          </div>

          <form onSubmit={handleSubmitNomination} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Class (1st – 10th Standard) *
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white"
                  required
                >
                  <option value="">Select Class</option>
                  {eligibleClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} - Section {c.section}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Student *</label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white"
                  required
                >
                  <option value="">
                    {studentsInClass.length === 0 ? 'No students found' : 'Select Student'}
                  </option>
                  {studentsInClass.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.roll_number} · {s.full_name} ({s.student_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Month *</label>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-amber-400 text-sm font-semibold text-slate-900 bg-amber-50/40"
                  required
                >
                  <option value="">-- Select Month --</option>
                  {STAR_MONTH_OPTIONS.map((mOpt) => (
                    <option key={mOpt} value={mOpt}>
                      {mOpt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Week *</label>
                <select
                  value={weekOfMonth}
                  onChange={(e) => setWeekOfMonth(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-amber-400 text-sm font-semibold text-slate-900 bg-amber-50/40"
                  required
                >
                  <option value="">-- Select Week --</option>
                  {STAR_WEEK_OPTIONS.map((wOpt) => (
                    <option key={wOpt} value={wOpt}>
                      {wOpt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Week Start *</label>
                <input
                  type="date"
                  value={weekStart}
                  onChange={(e) => setWeekStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Week End *</label>
                <input
                  type="date"
                  value={weekEnd}
                  onChange={(e) => setWeekEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                  required
                />
              </div>
            </div>

            {/* Photo upload & student preview */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-20 h-24 rounded-xl overflow-hidden bg-slate-100 text-blue-950 flex items-center justify-center shrink-0 border-2 border-amber-400">
                {photoPreview || selectedStudent?.photo_url ? (
                  <img
                    src={photoPreview || selectedStudent?.photo_url}
                    alt={selectedStudent?.full_name || 'Student preview'}
                    className="w-full h-full object-contain bg-white"
                  />
                ) : (
                  <div className="w-full h-full bg-blue-950 text-white flex items-center justify-center">
                    <span className="text-xl font-extrabold">
                      {getInitials(selectedStudent?.full_name || 'S')}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex-1 space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Student Photograph (JPG, PNG, or WebP — Automatically optimised for PDF & Home Page)
                </label>
                <p className="text-[11px] text-slate-500">
                  Upload a clear portrait photograph for the Home Page honour card and Star of the
                  Week PDF certificate, or leave blank to use the student’s profile photo.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {processingPhoto
                        ? 'Preparing Photo...'
                        : photoFile
                        ? photoFile.name
                        : 'Choose Student Photo'}
                    </span>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handlePhotoChange(e)}
                      className="hidden"
                    />
                  </label>
                  {photoFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoFile(null);
                        setPhotoPreview(null);
                        if (photoInputRef.current) photoInputRef.current.value = '';
                      }}
                      className="text-xs text-rose-700 hover:underline font-semibold cursor-pointer"
                    >
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Selection Criteria Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Classwork Performance
                </label>
                <input
                  type="text"
                  value={criteriaClasswork}
                  onChange={(e) => setCriteriaClasswork(e.target.value)}
                  placeholder="e.g., Neat notebooks, timely daily assignments"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Test Scores & Assessments
                </label>
                <input
                  type="text"
                  value={criteriaTestScores}
                  onChange={(e) => setCriteriaTestScores(e.target.value)}
                  placeholder="e.g., Scored 24/25 in Weekly Science & Math Test"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Academic Improvement
                </label>
                <input
                  type="text"
                  value={criteriaImprovement}
                  onChange={(e) => setCriteriaImprovement(e.target.value)}
                  placeholder="e.g., Marked improvement in English reading & problem solving"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Classroom Participation & Conduct
                </label>
                <input
                  type="text"
                  value={criteriaParticipation}
                  onChange={(e) => setCriteriaParticipation(e.target.value)}
                  placeholder="e.g., Active in discussions, helpful to peers, disciplined"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Key Achievements *
                </label>
                <textarea
                  rows={3}
                  value={achievements}
                  onChange={(e) => setAchievements(e.target.value)}
                  placeholder="Summarise the student's standout achievements for this week..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Short Appreciation Message (Displayed on Home Page & PDF) *
                </label>
                <textarea
                  rows={3}
                  value={appreciationMessage}
                  onChange={(e) => setAppreciationMessage(e.target.value)}
                  placeholder="e.g., Keep up your dedication and positive attitude! SBR Public School is proud of you."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
                  required
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendNotifyOnDirect}
                  onChange={(e) => setSendNotifyOnDirect(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>
                  Also send a School Notification to teachers &amp; students (optional)
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                disabled={saving || processingPhoto}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                <Star className="w-4 h-4 fill-amber-300 text-amber-300" />
                <span>{saving ? 'Saving...' : 'Save & Publish Star of the Week'}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ===================================================================== */}
      {/* QUEUE & ARCHIVE LIST TAB                                              */}
      {/* ===================================================================== */}
      {(activeTab === 'queue' || activeTab === 'archive') && (
        <section className="space-y-4 no-print">
          {/* Search & Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student, class, week, or achievement..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm text-slate-900"
              />
            </div>

            <select
              value={filterWeek}
              onChange={(e) => setFilterWeek(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm text-slate-900 bg-white"
            >
              <option value="">All Weeks ({weeks.length})</option>
              {weeks.map((w) => (
                <option key={w.week_start} value={w.week_start}>
                  {formatPeriodLabel(w.selected_month, w.week_of_month, w.week_label)} (
                  {w.published_count}/{w.total_count})
                </option>
              ))}
            </select>

            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm text-slate-900 bg-white"
            >
              <option value="">All Classes (1st–10th)</option>
              {allEligibleClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} - {c.section}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setFilterWeek('');
                setFilterClassId('');
                setSearchQuery('');
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          </div>

          {/* Records Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-44 rounded-2xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : displayedRecords.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
              <Star className="w-10 h-10 text-amber-400 mx-auto" />
              <p className="text-base font-bold text-slate-800">
                No Star of the Week records found
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {activeTab === 'archive'
                  ? 'Published weekly winners will automatically appear here and on the School Home Page.'
                  : 'Use the nomination form to nominate a deserving student from Classes 1 to 10.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {displayedRecords.map((rec) => {
                const photoSrc = resolvePhotoSrc(rec);
                const canGeneratePdf = rec.status === 'Approved' || rec.status === 'Published';
                return (
                  <article
                    key={rec.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs print-card"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-16 h-20 rounded-xl overflow-hidden bg-slate-50 text-blue-950 flex items-center justify-center shrink-0 border-2 border-amber-400">
                            {photoSrc ? (
                              <img
                                src={photoSrc}
                                alt={rec.student_name}
                                onError={(e) => {
                                  if (
                                    rec.photo_data_url &&
                                    e.currentTarget.src !== rec.photo_data_url
                                  ) {
                                    e.currentTarget.src = rec.photo_data_url;
                                  }
                                }}
                                className="w-full h-full object-contain bg-slate-50"
                              />
                            ) : (
                              <div className="w-full h-full bg-blue-950 text-white flex items-center justify-center">
                                <span className="text-lg font-extrabold">
                                  {getInitials(rec.student_name)}
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-extrabold text-slate-900 truncate">
                              {rec.student_name}
                            </h3>
                            <p className="text-xs font-semibold text-blue-800">
                              {rec.class_name} – Section {rec.section}
                              {rec.roll_number ? ` · Roll #${rec.roll_number}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                              {(rec.selected_month || rec.week_of_month) && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px] uppercase tracking-wide">
                                  {formatPeriodLabel(rec.selected_month, rec.week_of_month, rec.week_label)}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                <span>{rec.academic_year || rec.week_label}</span>
                              </span>
                            </p>
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-bold shrink-0 ${statusBadgeClass(
                            rec.status
                          )}`}
                        >
                          {rec.status}
                        </span>
                      </div>

                      {/* Criteria Highlights */}
                      {(rec.criteria_classwork ||
                        rec.criteria_test_scores ||
                        rec.criteria_improvement ||
                        rec.criteria_participation) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] bg-slate-50 rounded-xl p-3 border border-slate-100">
                          {rec.criteria_classwork && (
                            <p className="text-slate-700">
                              <span className="font-bold text-slate-900">Classwork:</span>{' '}
                              {rec.criteria_classwork}
                            </p>
                          )}
                          {rec.criteria_test_scores && (
                            <p className="text-slate-700">
                              <span className="font-bold text-slate-900">Tests:</span>{' '}
                              {rec.criteria_test_scores}
                            </p>
                          )}
                          {rec.criteria_improvement && (
                            <p className="text-slate-700">
                              <span className="font-bold text-slate-900">Improvement:</span>{' '}
                              {rec.criteria_improvement}
                            </p>
                          )}
                          {rec.criteria_participation && (
                            <p className="text-slate-700">
                              <span className="font-bold text-slate-900">Participation:</span>{' '}
                              {rec.criteria_participation}
                            </p>
                          )}
                        </div>
                      )}

                      {rec.achievements && (
                        <p className="text-xs text-slate-700 leading-relaxed">
                          <span className="font-bold text-slate-900">Achievements: </span>
                          {rec.achievements}
                        </p>
                      )}
                      {rec.appreciation_message && (
                        <p className="text-xs italic text-blue-950 bg-amber-50/80 border border-amber-200/80 rounded-lg px-3 py-2">
                          “{rec.appreciation_message}”
                        </p>
                      )}
                    </div>

                    {/* Meta + Actions */}
                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>Nominated by: {rec.nominated_by_name || 'School Staff'}</span>
                        {rec.notification_sent ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <Bell className="w-3 h-3" />
                            <span>Notification Sent</span>
                          </span>
                        ) : null}
                      </div>

                      {/* Individual Certificate PDF Row (for Approved & Published entries) */}
                      {canGeneratePdf && (
                        <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
                          <button
                            type="button"
                            onClick={() => handleOpenPreview([rec], 'individual', false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview PDF</span>
                          </button>
                          <button
                            type="button"
                            disabled={downloadingCertId === String(rec.id)}
                            onClick={() => void handleDownloadCertificatePdf([rec], 'individual')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-900 hover:bg-blue-950 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                          >
                            <FileText className="w-3.5 h-3.5 text-amber-300" />
                            <span>
                              {downloadingCertId === String(rec.id)
                                ? 'Downloading...'
                                : 'Individual PDF'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenPreview([rec], 'individual', true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print</span>
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {rec.status !== 'Published' && (
                          <button
                            type="button"
                            onClick={() => openPublishModal(rec)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                            <span>Publish</span>
                          </button>
                        )}

                        {rec.status === 'Published' && (
                          <button
                            type="button"
                            onClick={() => {
                              setNotifyModalRecord(rec);
                              setNotifyAudience('All');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-semibold cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{rec.notification_sent ? 'Notify Again' : 'Send Notification'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditModal(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRecord(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer ml-auto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* RESPONSIVE NO-ZOOM STAR OF THE WEEK POSTER / CERTIFICATE PREVIEW MODAL */}
      {/* ===================================================================== */}
      {posterPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Toolbar (hidden in print) */}
            <div className="px-4 sm:px-5 py-3.5 bg-blue-950 text-white flex flex-wrap items-center justify-between gap-3 shrink-0 no-print">
              <div className="min-w-0">
                <p className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                  {posterPreview.mode === 'individual'
                    ? 'Individual Star of the Week Certificate · A4 Portrait'
                    : `Combined Star of the Week Poster (${posterPreview.students.length} Students) · A4 Landscape`}
                </p>
                <p className="text-sm font-extrabold truncate">
                  {posterPreview.classLabel} · {posterPreview.weekLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingCertId !== null}
                  onClick={() =>
                    void handleDownloadCertificatePdf(posterPreview.students, posterPreview.mode)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingCertId ? 'Downloading...' : 'Download PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => executePosterPrint(posterPreview)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPosterPreview(null)}
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Poster Preview Canvas (cleanly legible on mobile without zooming) */}
            <div className="p-3 sm:p-6 overflow-y-auto bg-slate-100 flex-1">
              <div
                className={`sotw-poster-print-root mx-auto bg-white shadow-lg ${
                  posterPreview.mode === 'individual' ? 'max-w-2xl' : 'max-w-4xl'
                } p-2.5 sm:p-4`}
              >
                {/* Outer Royal Navy Border */}
                <div className="border-[3px] border-blue-950 p-1">
                  {/* Middle Gold Border */}
                  <div className="border-2 border-amber-500 p-1">
                    {/* Inner Fine Navy Border */}
                    <div className="border border-blue-900/40 bg-gradient-to-b from-amber-50/35 via-white to-blue-50/25 px-4 py-5 sm:px-7 sm:py-6 relative">
                      {/* Decorative Corner Accents */}
                      <div className="w-4 h-4 border-t-[3px] border-l-[3px] border-amber-500 absolute top-2 left-2" />
                      <div className="w-4 h-4 border-t-[3px] border-r-[3px] border-amber-500 absolute top-2 right-2" />
                      <div className="w-4 h-4 border-b-[3px] border-l-[3px] border-amber-500 absolute bottom-2 left-2" />
                      <div className="w-4 h-4 border-b-[3px] border-r-[3px] border-amber-500 absolute bottom-2 right-2" />

                      {/* School Header with Unobstructed Circular Logo */}
                      <div className="flex flex-col items-center text-center gap-2">
                        <SchoolEmblem className="w-16 h-16 sm:w-20 sm:h-20 ring-[3px] ring-amber-400" />
                        <div>
                          <p className="text-[10px] sm:text-xs font-bold tracking-wider uppercase text-amber-700">
                            Sharnbasveshwar Vidya Vardhak Sangha
                          </p>
                          <h2 className="text-lg sm:text-2xl font-extrabold text-blue-950 tracking-tight leading-tight">
                            SBR PUBLIC SCHOOL, SHORAPUR
                          </h2>
                          <p className="text-[11px] text-slate-600">
                            Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka
                          </p>
                        </div>

                        {/* STAR OF THE WEEK Banner */}
                        <div className="mt-1 inline-flex items-center gap-2 px-5 sm:px-8 py-2 rounded-lg bg-gradient-to-r from-blue-950 via-blue-900 to-blue-950 border-2 border-amber-400 text-amber-300 shadow-xs">
                          <Star className="w-4 h-4 fill-amber-300 shrink-0" />
                          <span className="text-sm sm:text-lg font-extrabold tracking-widest uppercase">
                            STAR OF THE WEEK
                          </span>
                          <Star className="w-4 h-4 fill-amber-300 shrink-0" />
                        </div>

                        {/* Prominent Month – Week & Academic Year Bar directly below STAR OF THE WEEK */}
                        <div className="mt-1.5 flex flex-col items-center gap-0.5 bg-amber-100/90 border border-amber-400 rounded-xl px-5 py-2">
                          <p className="text-xs sm:text-sm font-extrabold tracking-wide text-amber-900 uppercase">
                            {formatPeriodLabel(
                              posterPreview.selectedMonth,
                              posterPreview.weekOfMonth,
                              posterPreview.weekLabel
                            )}
                          </p>
                          <p className="text-[11px] sm:text-xs font-bold text-blue-950">
                            Academic Year: {formatAcademicYearDisplay(posterPreview.academicYear)}{' '}
                            <span className="text-amber-600 mx-1">•</span>
                            {posterPreview.classLabel}
                          </p>
                        </div>
                      </div>

                      {/* Students Grid (1 Centered, 2 Equal Columns, or 3 Equal Columns) */}
                      <div
                        className={`mt-5 grid gap-4 ${
                          posterPreview.students.length === 1
                            ? 'grid-cols-1 max-w-md mx-auto'
                            : posterPreview.students.length === 2
                            ? 'grid-cols-1 sm:grid-cols-2'
                            : 'grid-cols-1 sm:grid-cols-3'
                        }`}
                      >
                        {posterPreview.students.map((stu) => {
                          const photoSrc = resolvePhotoSrc(stu);
                          return (
                            <div
                              key={stu.id}
                              className="bg-white rounded-xl border border-amber-300/90 shadow-xs overflow-hidden flex flex-col"
                            >
                              {/* Top Gold Accent Bar */}
                              <div className="h-1.5 bg-gradient-to-r from-blue-950 via-amber-400 to-blue-950" />

                              <div className="p-4 flex flex-col items-center text-center flex-1 gap-3">
                                {/* Equal-sized Non-Cropping Portrait Photo Frame */}
                                <div
                                  className={`${
                                    posterPreview.students.length === 1
                                      ? 'w-40 h-48 sm:w-44 sm:h-52'
                                      : posterPreview.students.length === 2
                                      ? 'w-36 h-44'
                                      : 'w-32 h-40'
                                  } rounded-xl overflow-hidden border-2 border-amber-400 bg-slate-50 shadow-inner flex items-center justify-center p-1`}
                                >
                                  {photoSrc ? (
                                    <img
                                      src={photoSrc}
                                      alt={stu.student_name}
                                      onError={(e) => {
                                        if (
                                          stu.photo_data_url &&
                                          e.currentTarget.src !== stu.photo_data_url
                                        ) {
                                          e.currentTarget.src = stu.photo_data_url;
                                        }
                                      }}
                                      className="w-full h-full object-contain rounded-lg"
                                    />
                                  ) : (
                                    <div className="w-full h-full rounded-lg bg-blue-950 text-amber-300 flex items-center justify-center">
                                      <span className="text-3xl font-extrabold">
                                        {getInitials(stu.student_name)}
                                      </span>
                                    </div>
                                  )}
                                </div>

                                {/* Student Name Directly Below Photo */}
                                <div>
                                  <h3 className="text-base sm:text-lg font-extrabold text-blue-950 leading-snug">
                                    {stu.student_name}
                                  </h3>
                                  <p className="text-xs font-bold text-blue-700 mt-0.5">
                                    {stu.class_name} – Sec {stu.section}
                                    {stu.roll_number ? ` · Roll #${stu.roll_number}` : ''}
                                  </p>
                                </div>

                                {/* Achievements */}
                                {stu.achievements && (
                                  <div className="w-full text-left bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
                                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-blue-900">
                                      Key Achievements
                                    </p>
                                    <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                                      {stu.achievements}
                                    </p>
                                  </div>
                                )}

                                {/* Appreciation Message */}
                                {stu.appreciation_message && (
                                  <div className="w-full mt-auto bg-amber-50/90 border border-amber-200 rounded-lg px-3 py-2">
                                    <p className="text-xs italic font-semibold text-blue-950 leading-relaxed">
                                      “{stu.appreciation_message}”
                                    </p>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* 3-Column Digital Signature & Motto Footer */}
                      <div className="mt-6 pt-4 border-t border-amber-300/70 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end text-center">
                          {[
                            { label: 'Class Teacher', sig: posterSignatures.classTeacher },
                            { label: 'Coordinator', sig: posterSignatures.coordinator },
                            { label: 'Headmaster', sig: posterSignatures.headmaster },
                          ].map((slot) => {
                            const sigSrc = slot.sig?.signature_data_url || slot.sig?.file_url || '';
                            return (
                              <div key={slot.label} className="flex flex-col items-center">
                                <div className="h-11 w-full flex items-end justify-center pb-1">
                                  {sigSrc ? (
                                    <img
                                      src={sigSrc}
                                      alt={`${slot.label} digital signature`}
                                      className="max-h-10 max-w-[140px] object-contain"
                                    />
                                  ) : null}
                                </div>
                                <div className="w-40 border-t border-slate-400 pt-1 text-[11px] font-bold text-blue-950">
                                  {slot.label}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <p className="text-center text-[11px] font-bold text-amber-800 italic">
                          “Quality Education, Strong Values, Bright Futures.”
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PUBLISH MODAL */}
      {publishModalRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Publish Star of the Week
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {publishModalRecord.student_name} · {publishModalRecord.class_name} – Section{' '}
                  {publishModalRecord.section} ({publishModalRecord.week_label})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPublishModalRecord(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Appreciation Message (Shown on Home Page & PDF)
              </label>
              <textarea
                rows={3}
                value={publishMessageDraft}
                onChange={(e) => setPublishMessageDraft(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={publishSendNotification}
                onChange={(e) => setPublishSendNotification(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-blue-700"
              />
              <span className="text-xs text-amber-950">
                <strong className="block">Send School Notification now (Optional)</strong>
                If checked, an official celebration notice will also be posted to the School Notice
                Board for teachers and students. Leave unchecked to publish silently on the Home
                Page.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPublishModalRecord(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmPublish()}
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Publishing...' : 'Confirm & Publish'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL NOTIFICATION MODAL */}
      {notifyModalRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Send Star of the Week Notification
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Manually notify students & teachers about {notifyModalRecord.student_name} (
                  {notifyModalRecord.class_name}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifyModalRecord(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Target Audience
              </label>
              <select
                value={notifyAudience}
                onChange={(e) =>
                  setNotifyAudience(e.target.value as 'All' | 'Class' | 'Teachers' | 'Students')
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white"
              >
                <option value="All">All School (Teachers & Students)</option>
                <option value="Class">
                  {notifyModalRecord.class_name} – Section {notifyModalRecord.section} Only
                </option>
                <option value="Teachers">Teachers Only</option>
                <option value="Students">All Students Only</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNotifyModalRecord(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmManualNotify()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 hover:bg-blue-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{saving ? 'Sending...' : 'Send Notification'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {editRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Edit Star of the Week Entry
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {editRecord.student_name} · {editRecord.class_name} – {editRecord.section} (
                  {editRecord.week_label})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditRecord(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-amber-50/50 border border-amber-200">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Month *</label>
                <select
                  value={editSelectedMonth}
                  onChange={(e) => setEditSelectedMonth(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-amber-400 text-sm font-semibold text-slate-900 bg-white"
                  required
                >
                  <option value="">-- Select Month --</option>
                  {STAR_MONTH_OPTIONS.map((mOpt) => (
                    <option key={mOpt} value={mOpt}>
                      {mOpt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Week *</label>
                <select
                  value={editWeekOfMonth}
                  onChange={(e) => setEditWeekOfMonth(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-amber-400 text-sm font-semibold text-slate-900 bg-white"
                  required
                >
                  <option value="">-- Select Week --</option>
                  {STAR_WEEK_OPTIONS.map((wOpt) => (
                    <option key={wOpt} value={wOpt}>
                      {wOpt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Week Start</label>
                <input
                  type="date"
                  value={editWeekStart}
                  onChange={(e) => setEditWeekStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Week End</label>
                <input
                  type="date"
                  value={editWeekEnd}
                  onChange={(e) => setEditWeekEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Classwork</label>
                <input
                  type="text"
                  value={editClasswork}
                  onChange={(e) => setEditClasswork(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Test Scores</label>
                <input
                  type="text"
                  value={editTestScores}
                  onChange={(e) => setEditTestScores(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Academic Improvement
                </label>
                <input
                  type="text"
                  value={editImprovement}
                  onChange={(e) => setEditImprovement(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Classroom Participation
                </label>
                <input
                  type="text"
                  value={editParticipation}
                  onChange={(e) => setEditParticipation(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Achievements</label>
              <textarea
                rows={2}
                value={editAchievements}
                onChange={(e) => setEditAchievements(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Appreciation Message
              </label>
              <textarea
                rows={2}
                value={editMessage}
                onChange={(e) => setEditMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Replace Photo (Optional)
              </label>
              <div className="flex items-center gap-3">
                <div className="w-12 h-14 rounded-lg overflow-hidden bg-slate-100 border border-amber-400 shrink-0 flex items-center justify-center">
                  {editPhotoPreview || resolvePhotoSrc(editRecord) ? (
                    <img
                      src={editPhotoPreview || resolvePhotoSrc(editRecord)}
                      alt={editRecord.student_name}
                      className="w-full h-full object-contain bg-white"
                    />
                  ) : (
                    <span className="text-xs font-bold text-blue-950">
                      {getInitials(editRecord.student_name)}
                    </span>
                  )}
                </div>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleEditPhotoChange(e)}
                  className="w-full text-xs text-slate-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditRecord(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-blue-800 hover:bg-blue-900 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDeleteRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-extrabold text-slate-900">Remove Star of the Week Entry?</h3>
            <p className="text-sm text-slate-600">
              Are you sure you want to permanently remove{' '}
              <strong>{confirmDeleteRecord.student_name}</strong> ({confirmDeleteRecord.class_name},{' '}
              {confirmDeleteRecord.week_label})? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRecord(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
