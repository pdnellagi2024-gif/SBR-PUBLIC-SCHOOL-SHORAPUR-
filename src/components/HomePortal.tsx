import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  GraduationCap,
  HeartHandshake,
  Images,
  KeyRound,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  Phone,
  Pin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest, readCachedPublicHome, writeCachedPublicHome } from '../lib/api';
import type {
  AuthUser,
  GalleryItem,
  NotificationCategory,
  NotificationRecord,
  SchoolInfo,
  StarOfTheWeekRecord,
  UserRole,
} from '../types/school';
import { CampusHeroArtwork, GalleryImage, OfficialSchoolHeader } from './SchoolArtwork';
import {
  ActivitiesIllustration,
  AdminLoginIllustration,
  FacilitiesIllustration,
  MissionIllustration,
  StudentLoginIllustration,
  TeacherLoginIllustration,
  VisionIllustration,
} from './HomeIllustrations';
import { PWAInstallButton } from './PWAInstallButton';

export type PublicSection = 'home' | 'timetable' | 'examinations' | 'notifications' | 'gallery' | 'about';

interface HomePortalProps {
  user: AuthUser | null;
  onOpenLogin: (role: UserRole) => void;
  onOpenDashboard: (section?: string) => void;
  onNavigatePublic: (section: PublicSection) => void;
}

interface StarOfTheWeekHomeSummary {
  latestWeek: {
    week_start: string;
    week_end: string;
    week_label: string;
    selected_month?: string;
    week_of_month?: string;
  } | null;
  winners: StarOfTheWeekRecord[];
  pastWeeks: Array<{
    week_start: string;
    week_end: string;
    week_label: string;
    selected_month?: string;
    week_of_month?: string;
    winner_count: number;
  }>;
}

interface PublicHomeData {
  schoolInfo: SchoolInfo;
  announcements: NotificationRecord[];
  gallery: GalleryItem[];
  starOfTheWeek?: StarOfTheWeekHomeSummary;
  stats: {
    totalClasses: number;
    upcomingExams: number;
    totalMaterials: number;
    totalGallery: number;
  };
}

const OFFICIAL_WEBSITE_URL = 'https://sites.google.com/view/sbrschoolshorapur/home';

const NOTIFICATION_FILTER_TABS: Array<{ id: 'All' | NotificationCategory; label: string }> = [
  { id: 'All', label: 'All Updates' },
  { id: 'School Announcement', label: 'Announcements' },
  { id: 'Examination', label: 'Examinations' },
  { id: 'Holiday', label: 'Holidays & Events' },
  { id: 'Meeting', label: 'PTM & Meetings' },
  { id: 'Admission', label: 'Admissions' },
  { id: 'Important Info', label: 'General Updates' },
];

function getNotificationCategoryMeta(category: NotificationCategory) {
  switch (category) {
    case 'Examination':
      return { icon: FileText, iconBg: 'bg-indigo-50 text-indigo-700', accentText: 'text-indigo-700' };
    case 'Holiday':
      return { icon: CalendarDays, iconBg: 'bg-amber-50 text-amber-700', accentText: 'text-amber-700' };
    case 'Meeting':
      return { icon: Users, iconBg: 'bg-teal-50 text-teal-700', accentText: 'text-teal-700' };
    case 'Admission':
      return { icon: UserPlus, iconBg: 'bg-emerald-50 text-emerald-700', accentText: 'text-emerald-700' };
    case 'Important Info':
      return { icon: Sparkles, iconBg: 'bg-sky-50 text-sky-700', accentText: 'text-sky-700' };
    default:
      return { icon: Megaphone, iconBg: 'bg-blue-50 text-blue-700', accentText: 'text-blue-700' };
  }
}

export function HomePortal({
  user,
  onOpenLogin,
  onOpenDashboard,
  onNavigatePublic,
}: HomePortalProps) {
  const initialCached = useMemo(() => readCachedPublicHome<PublicHomeData>(), []);
  const [data, setData] = useState<PublicHomeData | null>(initialCached);
  const [loading, setLoading] = useState<boolean>(!initialCached);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [noticeCategory, setNoticeCategory] = useState<'All' | NotificationCategory>('All');
  const [selectedStarWeek, setSelectedStarWeek] = useState<string>(
    initialCached?.starOfTheWeek?.latestWeek?.week_start || ''
  );
  const [starWinnersOverride, setStarWinnersOverride] = useState<StarOfTheWeekRecord[] | null>(null);
  const [loadingStarWeek, setLoadingStarWeek] = useState(false);
  const lastLoadedAtRef = useRef<number>(0);
  const hasDataRef = useRef<boolean>(Boolean(initialCached));

  const loadHomeData = useCallback((silent = false) => {
    if (!silent && !hasDataRef.current) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setError(null);
    apiRequest<PublicHomeData>('/api/public/home')
      .then((res) => {
        if (res && res.schoolInfo) {
          setData(res);
          hasDataRef.current = true;
          lastLoadedAtRef.current = Date.now();
          writeCachedPublicHome(res);
          setSelectedStarWeek(res.starOfTheWeek?.latestWeek?.week_start || '');
          setStarWinnersOverride(null);
          setError(null);
        }
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to reach the school server. Please tap Retry.'
        );
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, []);

  useEffect(() => {
    loadHomeData(Boolean(initialCached));
  }, [loadHomeData, initialCached]);

  useEffect(() => {
    const handleReconnect = () => {
      const isStale = Date.now() - lastLoadedAtRef.current > 2 * 60 * 1000;
      if (!hasDataRef.current || isStale) {
        loadHomeData(hasDataRef.current);
      }
    };
    window.addEventListener('sbr:app-reconnected', handleReconnect);
    window.addEventListener('online', handleReconnect);
    return () => {
      window.removeEventListener('sbr:app-reconnected', handleReconnect);
      window.removeEventListener('online', handleReconnect);
    };
  }, [loadHomeData]);

  const handleSelectStarWeek = async (weekStart: string) => {
    setSelectedStarWeek(weekStart);
    if (!weekStart || weekStart === data?.starOfTheWeek?.latestWeek?.week_start) {
      setStarWinnersOverride(null);
      return;
    }
    setLoadingStarWeek(true);
    try {
      const res = await apiRequest<{ winners: StarOfTheWeekRecord[] }>(
        `/api/public/star-of-the-week?week_start=${encodeURIComponent(weekStart)}`
      );
      setStarWinnersOverride(res.winners || []);
    } catch {
      setStarWinnersOverride([]);
    } finally {
      setLoadingStarWeek(false);
    }
  };

  const displayedStars = starWinnersOverride ?? data?.starOfTheWeek?.winners ?? [];
  const starPastWeeks = data?.starOfTheWeek?.pastWeeks ?? [];

  const handleFeatureClick = (
    target:
      | { type: 'public'; section: PublicSection }
      | { type: 'protected'; module: string; preferredRole: UserRole }
  ) => {
    if (target.type === 'public') {
      if (user) {
        onOpenDashboard(target.section);
      } else {
        onNavigatePublic(target.section);
      }
    } else {
      if (user) {
        onOpenDashboard(target.module);
      } else {
        onOpenLogin(target.preferredRole);
      }
    }
  };

  const handleRolePortalClick = (role: UserRole) => {
    if (user && user.role === role) {
      onOpenDashboard('overview');
    } else {
      onOpenLogin(role);
    }
  };

  const schoolInfo = data?.schoolInfo;
  const phoneDigits = (schoolInfo?.phone || '7795315210').replace(/[^0-9]/g, '') || '7795315210';
  const whatsappDigits =
    (schoolInfo?.whatsapp || schoolInfo?.phone || '7795315210').replace(/[^0-9]/g, '') ||
    '7795315210';
  const whatsappUrl = `https://wa.me/${whatsappDigits.length === 10 ? `91${whatsappDigits}` : whatsappDigits}`;
  const emailAddress = schoolInfo?.email || 'sbrpublicschoolshorapur@gmail.com';
  const websiteUrl = schoolInfo?.website?.startsWith('http')
    ? schoolInfo.website
    : OFFICIAL_WEBSITE_URL;

  const announcements = data?.announcements || [];
  const filteredAnnouncements = useMemo(() => {
    if (noticeCategory === 'All') return announcements;
    return announcements.filter((item) => item.category === noticeCategory);
  }, [announcements, noticeCategory]);

  const facilitiesList =
    schoolInfo && schoolInfo.facilities.length > 0
      ? schoolInfo.facilities
      : [
          'Safe and disciplined residential & day-scholar campus in Hasnapur, Shorapur',
          'Well-ventilated classrooms with structured learning environments',
          'Composite Science and Computer Education Laboratories',
          'School Library with academic reference books and reading corner',
          'Spacious playground for outdoor sports and physical education',
          'Digital school portal for attendance, timetables, hall tickets, and report cards',
        ];

  const activitiesList =
    schoolInfo && schoolInfo.academic_activities.length > 0
      ? schoolInfo.academic_activities
      : [
          'Annual Day, Independence Day, Republic Day & Karnataka Rajyotsava celebrations',
          'Inter-house athletics, outdoor sports meets, and daily morning yoga',
          'Science exhibitions, quiz competitions, and essay & elocution contests',
          'English communication workshops, reading clubs, and stage confidence training',
          'Music, art, craft, and cultural programmes fostering creativity',
          'Educational excursions and community service inspired by Mahadasohi Sri Sharnbasveshwar',
        ];

  return (
    <div className="space-y-14 pb-16">
      {/* ===================================================================== */}
      {/* PRESERVED SECTION: HEADER, LOGO, SCHOOL NAME & SCHOOL CAMPUS IMAGE    */}
      {/* ===================================================================== */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden px-2 py-2 sm:px-4 sm:py-3">
            <OfficialSchoolHeader
              className="max-w-5xl mx-auto"
              posterUrl={schoolInfo?.poster_url}
            />
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8">
          {/* Institutional Subtitle */}
          <div className="max-w-4xl">
            <p className="text-xs font-semibold text-blue-700 tracking-wide">
              {schoolInfo?.location || 'Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India'}
            </p>
            <p className="mt-1.5 text-sm sm:text-base font-bold text-blue-900 tracking-tight">
              “{schoolInfo?.motto || 'Quality Education, Strong Values, Bright Futures.'}”
            </p>
          </div>

          {/* Login Portal Cards (Positioned in First Image Layout Slot with Second Image Full Visual Design) */}
          <div className="mt-7">
            <div className="mb-4 sm:mb-5">
              <p className="text-xs font-bold tracking-wider text-blue-700">School Digital Portal</p>
              <h2 className="mt-1 text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950">
                Select Your Login Portal
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-slate-600">
                Sign in with your official SBR Public School credentials to access your dedicated
                workspace.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-4 lg:gap-6">
              {/* STUDENT LOGIN CARD */}
              <div className="group bg-white rounded-xl sm:rounded-2xl border border-blue-200/80 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col">
                <div className="h-1.5 sm:h-2 bg-gradient-to-r from-blue-600 via-blue-700 to-sky-500" />
                <div className="p-2 sm:p-5 lg:p-7 flex-1 flex flex-col items-center text-center">
                  <StudentLoginIllustration className="w-11 h-11 sm:w-16 sm:h-16 lg:w-20 lg:h-20 mb-2 sm:mb-4 lg:mb-5 transition-transform duration-200 group-hover:scale-105" />
                  <h3 className="text-[10px] min-[390px]:text-[11px] sm:text-base lg:text-xl font-extrabold tracking-tight text-blue-950 leading-tight">
                    STUDENT LOGIN
                  </h3>
                  <p className="mt-1.5 sm:mt-2.5 text-[10px] sm:text-xs lg:text-sm text-slate-600 leading-snug sm:leading-relaxed flex-1">
                    Check daily attendance, class timetables, examination hall tickets, marks
                    cards, and downloadable study materials.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleRolePortalClick('student')}
                    className="mt-2.5 sm:mt-5 lg:mt-6 w-full inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-1.5 py-2 sm:px-4 sm:py-3 lg:px-5 lg:py-3.5 rounded-lg sm:rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[10px] sm:text-xs lg:text-sm font-bold leading-tight text-center shadow-xs transition-colors cursor-pointer"
                  >
                    <GraduationCap className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="inline-flex items-center justify-center gap-0.5 sm:gap-1.5">
                      <span>
                        {user?.role === 'student'
                          ? 'Open Student Dashboard'
                          : 'Student Portal Login'}
                      </span>
                      <ArrowRight className="w-3 h-3 sm:w-4 sm:h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </span>
                  </button>
                </div>
              </div>

              {/* TEACHER LOGIN CARD */}
              <div className="group bg-white rounded-xl sm:rounded-2xl border border-teal-200/90 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col">
                <div className="h-1.5 sm:h-2 bg-gradient-to-r from-teal-600 via-emerald-600 to-cyan-600" />
                <div className="p-2 sm:p-5 lg:p-7 flex-1 flex flex-col items-center text-center">
                  <TeacherLoginIllustration className="w-11 h-11 sm:w-16 sm:h-16 lg:w-20 lg:h-20 mb-2 sm:mb-4 lg:mb-5 transition-transform duration-200 group-hover:scale-105" />
                  <h3 className="text-[10px] min-[390px]:text-[11px] sm:text-base lg:text-xl font-extrabold tracking-tight text-teal-950 leading-tight">
                    TEACHER LOGIN
                  </h3>
                  <p className="mt-1.5 sm:mt-2.5 text-[10px] sm:text-xs lg:text-sm text-slate-600 leading-snug sm:leading-relaxed flex-1">
                    Mark class attendance, enter examination marks, view student lists,
                    timetables, and manage staff leave requests.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleRolePortalClick('teacher')}
                    className="mt-2.5 sm:mt-5 lg:mt-6 w-full inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-1.5 py-2 sm:px-4 sm:py-3 lg:px-5 lg:py-3.5 rounded-lg sm:rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-[10px] sm:text-xs lg:text-sm font-bold leading-tight text-center shadow-xs transition-colors cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="inline-flex items-center justify-center gap-0.5 sm:gap-1.5">
                      <span>
                        {user?.role === 'teacher'
                          ? 'Open Teacher Dashboard'
                          : 'Teacher Portal Login'}
                      </span>
                      <ArrowRight className="w-3 h-3 sm:w-4 sm:h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </span>
                  </button>
                </div>
              </div>

              {/* ADMINISTRATOR LOGIN CARD */}
              <div className="group bg-white rounded-xl sm:rounded-2xl border border-slate-300/90 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col">
                <div className="h-1.5 sm:h-2 bg-gradient-to-r from-slate-900 via-blue-950 to-amber-500" />
                <div className="p-2 sm:p-5 lg:p-7 flex-1 flex flex-col items-center text-center">
                  <AdminLoginIllustration className="w-11 h-11 sm:w-16 sm:h-16 lg:w-20 lg:h-20 mb-2 sm:mb-4 lg:mb-5 transition-transform duration-200 group-hover:scale-105" />
                  <h3 className="text-[9.5px] min-[390px]:text-[10.5px] sm:text-base lg:text-xl font-extrabold tracking-tight text-slate-950 leading-tight">
                    ADMINISTRATOR LOGIN
                  </h3>
                  <p className="mt-1.5 sm:mt-2.5 text-[10px] sm:text-xs lg:text-sm text-slate-600 leading-snug sm:leading-relaxed flex-1">
                    Manage admissions, students, teaching & non-teaching staff, classes, hall
                    tickets, notifications, and official PDF reports.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleRolePortalClick('admin')}
                    className="mt-2.5 sm:mt-5 lg:mt-6 w-full inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-1.5 py-2 sm:px-4 sm:py-3 lg:px-5 lg:py-3.5 rounded-lg sm:rounded-xl bg-slate-900 hover:bg-blue-950 text-white text-[10px] sm:text-xs lg:text-sm font-bold leading-tight text-center shadow-xs transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-amber-400" />
                    <span className="inline-flex items-center justify-center gap-0.5 sm:gap-1.5">
                      <span>
                        {user?.role === 'admin' ? 'Open Admin Dashboard' : 'Administrator Login'}
                      </span>
                      <ArrowRight className="w-3 h-3 sm:w-4 sm:h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Install App & Active Session Quick Action (Directly below Login Options, matching First Image) */}
            <div className="mt-4 sm:mt-5 flex flex-wrap items-center gap-3">
              {user && (
                <button
                  type="button"
                  onClick={() => onOpenDashboard('overview')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>Open {user.role.charAt(0).toUpperCase() + user.role.slice(1)} Dashboard</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
              <PWAInstallButton variant="hero" />
            </div>
          </div>

          {/* School Campus Visual (Directly below Login Options & Install App, matching First Image) */}
          <div className="mt-7 sm:mt-8 h-[280px] sm:h-[360px] lg:h-[440px]">
            <CampusHeroArtwork />
          </div>

          {/* 4-Column Institutional Overview Strip */}
          <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <p className="text-xs font-medium text-slate-500">Educational Heritage</p>
              <p className="mt-1 text-2xl font-bold text-blue-950 tabular-nums">Since 1903</p>
              <p className="text-xs text-slate-500 mt-0.5">Sharnbasveshwar Vidya Vardhak Sangha</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Active Academic Sections</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : data?.stats.totalClasses ?? 14}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Montessori to 10th Standard</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Digital Study Library</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : data?.stats.totalMaterials ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">PDF Notes & Handbooks</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Campus Gallery Archive</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : data?.stats.totalGallery ?? 0}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">Events & Celebrations</p>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3">
            <span>
              {data
                ? `${error} Showing last loaded school information.`
                : error}
            </span>
            <button
              type="button"
              onClick={() => loadHomeData(false)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Retrying...' : 'Retry'}</span>
            </button>
          </div>
        </div>
      )}

      {/* 1.5 STAR OF THE WEEK SHOWCASE SECTION */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-gradient-to-br from-blue-950 via-blue-900 to-indigo-950 rounded-2xl border border-blue-800 shadow-sm p-6 sm:p-8 text-white">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-blue-800/80">
            <div>
              <div className="inline-flex items-center gap-2 text-amber-300 text-xs font-bold tracking-wider uppercase">
                <Star className="w-4 h-4 fill-amber-300" />
                <span>Weekly Student Honour Roll · Classes 1 to 10</span>
              </div>
              <h2 className="mt-1.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                Star of the Week
              </h2>
              <p className="mt-1 text-sm text-blue-100/90 max-w-2xl">
                Celebrating outstanding classwork, test performance, academic growth, and
                exemplary classroom participation across SBR Public School.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {starPastWeeks.length > 1 && (
                <select
                  aria-label="Select Star of the Week period"
                  value={selectedStarWeek}
                  onChange={(e) => void handleSelectStarWeek(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-blue-950/90 border border-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  {starPastWeeks.map((w) => {
                    const period =
                      w.selected_month && w.week_of_month
                        ? `${w.selected_month} – ${w.week_of_month}`
                        : w.week_of_month
                        ? `${w.week_of_month} · ${w.week_label}`
                        : w.week_label;
                    return (
                      <option key={w.week_start} value={w.week_start}>
                        {period} ({w.winner_count})
                      </option>
                    );
                  })}
                </select>
              )}
              {(user?.role === 'admin' || user?.role === 'teacher') && (
                <button
                  type="button"
                  onClick={() => onOpenDashboard('star-of-the-week')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-bold cursor-pointer"
                >
                  <Star className="w-3.5 h-3.5 fill-blue-950" />
                  <span>Manage Stars</span>
                </button>
              )}
            </div>
          </div>

          {loading || loadingStarWeek ? (
            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-56 rounded-2xl bg-white/10 animate-pulse" />
              ))}
            </div>
          ) : displayedStars.length > 0 ? (
            <div
              className={`mt-6 grid gap-5 ${
                displayedStars.length === 1
                  ? 'grid-cols-1 max-w-2xl mx-auto'
                  : displayedStars.length === 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {displayedStars.map((star) => {
                const initials = (star.student_name || 'S')
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() || '')
                  .join('');
                const photoSrc = star.photo_url || star.photo_data_url || '';
                return (
                  <article
                    key={star.id}
                    className="bg-white text-slate-900 rounded-2xl p-5 shadow-md border-2 border-amber-300/90 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 text-[11px] font-extrabold tracking-wide uppercase">
                          <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                          <span>
                            {star.selected_month && star.week_of_month
                              ? `${star.selected_month} – ${star.week_of_month}`
                              : star.week_of_month
                              ? `Star · ${star.week_of_month}`
                              : 'Star of the Week'}
                          </span>
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>{star.academic_year || star.week_label}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="w-20 h-24 rounded-xl overflow-hidden bg-slate-50 text-blue-950 flex items-center justify-center shrink-0 ring-2 ring-amber-400 ring-offset-2">
                          {photoSrc ? (
                            <img
                              src={photoSrc}
                              alt={star.student_name}
                              onError={(e) => {
                                if (
                                  star.photo_data_url &&
                                  e.currentTarget.src !== star.photo_data_url
                                ) {
                                  e.currentTarget.src = star.photo_data_url;
                                }
                              }}
                              className="w-full h-full object-contain bg-slate-50"
                            />
                          ) : (
                            <div className="w-full h-full bg-blue-950 text-white flex items-center justify-center">
                              <span className="text-2xl font-extrabold">{initials}</span>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-lg font-extrabold text-blue-950 leading-snug">
                            {star.student_name}
                          </h3>
                          <p className="text-xs font-bold text-blue-700 mt-0.5">
                            {star.class_name} – Section {star.section}
                          </p>
                          {star.nominated_by_name && (
                            <p className="text-[11px] text-slate-500 mt-1">
                              Recognised by {star.nominated_by_name}
                            </p>
                          )}
                        </div>
                      </div>

                      {star.achievements && (
                        <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 rounded-xl p-3 border border-slate-100">
                          <strong className="text-slate-900">Achievements: </strong>
                          {star.achievements}
                        </p>
                      )}
                    </div>

                    {star.appreciation_message && (
                      <div className="pt-3 border-t border-amber-100">
                        <p className="text-xs sm:text-[13px] italic font-medium text-blue-950 leading-relaxed">
                          “{star.appreciation_message}”
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="mt-6 rounded-xl bg-white/10 border border-white/15 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                  <Trophy className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">
                    This week’s Star of the Week honours will be announced shortly!
                  </p>
                  <p className="text-xs text-blue-100/80 mt-0.5">
                    Class teachers select and publish top performers from Classes 1 to 10 every week
                    for Home Page recognition.
                  </p>
                </div>
              </div>
              {!user && (
                <button
                  type="button"
                  onClick={() => onOpenLogin('teacher')}
                  className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-blue-950 text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  Teacher Portal Login
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 2. OUR VISION & OUR MISSION SECTION (Two Distinct Beautiful Cards) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-8">
          <p className="text-xs font-bold tracking-wider text-blue-700">Guiding Philosophy</p>
          <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
            Our Vision & Our Mission
          </h2>
          <p className="mt-1.5 text-sm sm:text-base text-slate-600 max-w-2xl">
            Rooted in compassion, equality, discipline, and academic excellence under the
            Sharnbasveshwar Vidya Vardhak Sangha.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* OUR VISION CARD */}
          <article className="bg-white rounded-2xl border border-blue-100 shadow-sm hover:shadow-md transition-shadow duration-200 p-6 sm:p-7 flex flex-col">
            <VisionIllustration className="w-full h-44 sm:h-48 mb-6" />
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-blue-950">
                Our Vision
              </h3>
            </div>
            <p className="mt-4 text-[15px] sm:text-base text-slate-700 leading-relaxed flex-1">
              {schoolInfo?.vision ||
                'To nurture confident, compassionate, and well-rounded learners through quality education, strong moral values, and disciplined residential and day-scholar learning that prepares every child for a bright and purposeful future.'}
            </p>
            <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Value-Based Learning</span>
              <span className="font-semibold text-blue-800">Quality Education · Bright Futures</span>
            </div>
          </article>

          {/* OUR MISSION CARD */}
          <article className="bg-white rounded-2xl border border-teal-100 shadow-sm hover:shadow-md transition-shadow duration-200 p-6 sm:p-7 flex flex-col">
            <MissionIllustration className="w-full h-44 sm:h-48 mb-6" />
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <HeartHandshake className="w-5 h-5" />
              </div>
              <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-teal-950">
                Our Mission
              </h3>
            </div>
            <p className="mt-4 text-[15px] sm:text-base text-slate-700 leading-relaxed flex-1">
              {schoolInfo?.mission ||
                'To deliver accessible, high-standard English-medium education from Montessori to 10th Standard with individual attention, experienced faculty, safe campus facilities, sports, cultural expression, and selfless service inspired by Mahadasohi Sri Sharnbasveshwar.'}
            </p>
            <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Holistic Character Growth</span>
              <span className="font-semibold text-teal-800">Compassion · Discipline · Excellence</span>
            </div>
          </article>
        </div>
      </section>

      {/* 3. NOTIFICATIONS & ANNOUNCEMENTS SECTION (Connected Live to Admin Backend) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-2 text-blue-700 text-xs font-bold tracking-wider">
                <Bell className="w-4 h-4" />
                <span>Live School Notice Board</span>
              </div>
              <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
                Notifications & Announcements
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Latest circulars, upcoming examinations, holidays, parent-teacher meetings, and
                admission announcements published by the school administration.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => handleFeatureClick({ type: 'public', section: 'examinations' })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Exam Schedule</span>
              </button>
              <button
                type="button"
                onClick={() => handleFeatureClick({ type: 'public', section: 'notifications' })}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>View All Notifications</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Interactive Category Filter Bar */}
          <div className="mt-5 flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
            {NOTIFICATION_FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setNoticeCategory(tab.id)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  noticeCategory === tab.id
                    ? 'bg-white text-blue-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Notification Cards Grid */}
          {loading ? (
            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-32 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : filteredAnnouncements.length === 0 ? (
            <div className="mt-6 py-10 text-center bg-slate-50 rounded-xl">
              <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                No notices posted in this category yet.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Select “All Updates” or check back soon for new circulars from the school office.
              </p>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredAnnouncements.slice(0, 6).map((notice) => {
                const meta = getNotificationCategoryMeta(notice.category);
                const Icon = meta.icon;
                return (
                  <article
                    key={notice.id}
                    className="group p-5 rounded-xl bg-slate-50/70 hover:bg-blue-50/40 border border-slate-200/80 hover:border-blue-300 transition-all duration-200 flex items-start gap-4"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl ${meta.iconBg} flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className={`font-bold ${meta.accentText}`}>{notice.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3 h-3" />
                          <span>{notice.created_at.slice(0, 10)}</span>
                        </span>
                        {notice.is_pinned === 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 font-semibold text-amber-700">
                              <Pin className="w-3 h-3" />
                              <span>Pinned</span>
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-sm sm:text-base font-bold text-slate-900 group-hover:text-blue-950">
                        {notice.title}
                      </h3>
                      <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-3">
                        {notice.message}
                      </p>
                      <p className="mt-2.5 text-[11px] font-medium text-slate-400">
                        Issued by {notice.published_by_name}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {filteredAnnouncements.length > 6 && (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => handleFeatureClick({ type: 'public', section: 'notifications' })}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs sm:text-sm font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors cursor-pointer"
              >
                <span>View All {announcements.length} School Announcements</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 4. ACADEMIC EXCELLENCE */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-7">
          <p className="text-xs font-bold tracking-wider text-blue-700">Academic Excellence</p>
          <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
            Structured Learning from Montessori to 10th Standard
          </h2>
          <p className="mt-1.5 text-sm sm:text-base text-slate-600 max-w-2xl">
            Every stage is thoughtfully designed with experienced faculty, English communication
            focus, individual attention, and continuous assessment.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              stage: '01. Foundational Years',
              title: 'Montessori',
              detail:
                'Activity-based discovery, joyful learning habits, early numeracy, and phonics in a nurturing classroom environment.',
            },
            {
              stage: '02. Pre-Primary',
              title: 'LKG & UKG',
              detail:
                'Structured language readiness, spoken English foundations, storytelling, motor skills, and creative expression.',
            },
            {
              stage: '03. Primary School',
              title: '1st to 5th Standard',
              detail:
                'Strong mastery in English, Mathematics, Science, Languages, Social Studies, and General Knowledge with individual mentoring.',
            },
            {
              stage: '04. High School',
              title: '6th to 10th Standard',
              detail:
                'Rigorous concept clarity, science & computer labs, board exam readiness, personality development, and analytical reasoning.',
            },
          ].map((lvl) => (
            <div
              key={lvl.title}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between hover:border-blue-300 transition-colors"
            >
              <div>
                <p className="text-xs font-semibold text-blue-700">{lvl.stage}</p>
                <h3 className="mt-2 text-lg font-extrabold text-slate-950">{lvl.title}</h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">{lvl.detail}</p>
              </div>
              <div className="mt-5 pt-3 border-t border-slate-100 text-xs font-semibold text-slate-500">
                English Medium · Continuous Assessment
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 6. FACILITIES & INFRASTRUCTURE + OUR ACTIVITIES (Alternating Asymmetric Sections) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Facilities & Infrastructure */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5">
            <FacilitiesIllustration className="w-full h-56" />
          </div>
          <div className="lg:col-span-7">
            <p className="text-xs font-bold tracking-wider text-blue-700">
              Facilities and Infrastructure
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">
              Safe, Modern & Student-Friendly Campus
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Purpose-built residential and academic facilities designed to support focused study,
              scientific curiosity, and student safety.
            </p>
            <ul className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {facilitiesList.slice(0, 8).map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Our Activities */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 order-2 lg:order-1">
            <p className="text-xs font-bold tracking-wider text-teal-700">Our Activities</p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950">
              Sports, Arts, Culture & Personality Development
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Co-curricular programmes that build confidence, teamwork, physical fitness, and
              articulate English communication skills.
            </p>
            <ul className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activitiesList.slice(0, 8).map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                  <BookOpen className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="lg:col-span-5 order-1 lg:order-2">
            <ActivitiesIllustration className="w-full h-56" />
          </div>
        </div>
      </section>

      {/* 7. ACHIEVEMENTS */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-blue-950 text-white rounded-2xl p-6 sm:p-8 lg:p-10 shadow-sm">
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-wider text-amber-300">
              Achievements & Institutional Pride
            </p>
            <h2 className="mt-1.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Enduring Milestones in Education & Community Service
            </h2>
            <p className="mt-2 text-sm text-blue-100 leading-relaxed">
              Part of the renowned Sharnbasveshwar Vidya Vardhak Sangha family—recognized across
              Kalyana Karnataka for pioneering inclusive, value-centered education since 1903.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {(schoolInfo?.achievements && schoolInfo.achievements.length > 0
              ? schoolInfo.achievements.slice(0, 8).map((text, idx) => ({
                  icon: [Award, ShieldCheck, GraduationCap, Trophy][idx % 4],
                  title: `Milestone ${idx + 1}`,
                  text,
                }))
              : [
                  {
                    icon: Award,
                    title: '1903 Founding Legacy',
                    text: 'Rooted in over 120 years of educational and philanthropic service initiated by the Sharnbasveshwar Vidya Vardhak Sangha.',
                  },
                  {
                    icon: ShieldCheck,
                    title: 'Pioneering Heritage',
                    text: 'Part of the educational movement that launched Kalaburagi’s first public library, first Kannada girls’ school, and Sharnbasva University.',
                  },
                  {
                    icon: GraduationCap,
                    title: 'Consistent Academic Rigour',
                    text: 'Dedicated faculty guiding students through strong foundational literacy, STEM mastery, and 10th Standard board readiness.',
                  },
                  {
                    icon: Trophy,
                    title: 'All-Round Student Growth',
                    text: 'Students actively shine in regional sports meets, science exhibitions, cultural programmes, and English communication.',
                  },
                ]
            ).map((ach, idx) => {
              const Icon = ach.icon;
              return (
                <div
                  key={`${ach.title}-${idx}`}
                  className="bg-blue-900/55 border border-blue-800/80 rounded-xl p-5"
                >
                  <div className="w-9 h-9 rounded-lg bg-amber-400/15 text-amber-300 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="mt-3.5 text-base font-bold text-white">{ach.title}</h3>
                  <p className="mt-2 text-xs sm:text-sm text-blue-100/90 leading-relaxed">
                    {ach.text}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 8. EVENTS AND CELEBRATIONS (Live Gallery Connected to Backend) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-bold tracking-wider text-blue-700">
              Events and Celebrations
            </p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
              Campus Moments & School Celebrations
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Highlights from Annual Day, national festivals, sports meets, science labs, and
              cultural programmes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleFeatureClick({ type: 'public', section: 'gallery' })}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap self-start sm:self-end cursor-pointer"
          >
            <Images className="w-4 h-4" />
            <span>Explore Full Gallery</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {data && data.gallery.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {data.gallery.slice(0, 6).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleFeatureClick({ type: 'public', section: 'gallery' })}
                className="group text-left bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm hover:shadow-md hover:border-blue-300 transition-all duration-200 cursor-pointer"
              >
                <div className="overflow-hidden">
                  <GalleryImage
                    imageUrl={item.image_url}
                    title={item.title}
                    category={item.category}
                    className="w-full aspect-[4/3] transition-transform duration-300 group-hover:scale-105"
                  />
                </div>
                <div className="p-4 sm:p-5">
                  <p className="text-xs text-slate-500 tabular-nums">
                    <span className="font-semibold text-blue-700">{item.category}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{item.event_date}</span>
                  </p>
                  <h3 className="mt-1.5 text-sm sm:text-base font-bold text-slate-900 group-hover:text-blue-800">
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2">{item.description}</p>
                  )}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
            <Images className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">
              Campus event photographs will appear here as they are published.
            </p>
          </div>
        )}
      </section>

      {/* 9. CONTACT INFORMATION (All Links Clickable) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-5 border-b border-slate-200">
            <div>
              <p className="text-xs font-bold tracking-wider text-blue-700">Contact Information</p>
              <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950">
                Connect with Sharnbasva Residential Public School
              </h2>
            </div>
            <a
              href={websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap"
            >
              <Globe className="w-4 h-4" />
              <span>Official School Website</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500">School Address</p>
                <p className="mt-1 text-sm font-semibold text-slate-900 leading-relaxed">
                  {schoolInfo?.address ||
                    'Sharnbasva Residential Public School, Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500">Telephone & WhatsApp</p>
                <div className="mt-1.5 flex flex-col gap-1.5">
                  <a
                    href={`tel:${phoneDigits}`}
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-800 hover:underline tabular-nums"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call: {schoolInfo?.phone || '7795315210'}</span>
                  </a>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:underline tabular-nums"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp: {schoolInfo?.whatsapp || schoolInfo?.phone || '7795315210'}</span>
                  </a>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-500">Email & Office Timings</p>
                <a
                  href={`mailto:${emailAddress}`}
                  className="mt-1 block text-sm font-bold text-blue-800 hover:underline break-all"
                >
                  {emailAddress}
                </a>
                <div className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
                  <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-800">
                      {schoolInfo?.office_hours || 'Tuesday to Sunday: 10:00 AM – 5:00 PM'}
                    </p>
                    <p className="text-slate-500">
                      Weekly Holiday: {schoolInfo?.weekly_holiday || 'Monday'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
