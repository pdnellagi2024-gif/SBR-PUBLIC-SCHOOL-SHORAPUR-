import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  Briefcase,
  Building2,
  Bus,
  CalendarCheck2,
  CalendarDays,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Download,
  FileText,
  GraduationCap,
  Home,
  Images,
  IndianRupee,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
  Star,
  Ticket,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  apiRequest,
  downloadAndroidProjectZip,
  getAuthToken,
  getServerConnectionState,
  setAuthToken,
  setMutationSyncHandler,
  setSessionExpiredHandler,
  subscribeServerConnectionState,
  wakeAndVerifyServer,
  type ServerConnectionState,
} from './lib/api';
import { reconnectFirebase } from './lib/firebase';
import {
  connectCloudSync,
  disconnectCloudSync,
  downloadFullJsonBackup,
  getCloudSyncState,
  openPortalInSystemBrowser,
  scheduleCloudPush,
  setCloudSyncAdminActive,
  subscribeCloudSync,
  syncWithFirestore,
  type CloudSyncState,
} from './lib/cloudSync';
import type { AuthUser, NotificationRecord, SchoolInfo, UserRole } from './types/school';
import { SchoolEmblem } from './components/SchoolArtwork';
import { HomePortal, type PublicSection } from './components/HomePortal';
import { LoginView } from './components/LoginView';
import { DashboardOverview } from './components/modules/DashboardOverview';
import { AdmissionModule } from './components/modules/AdmissionModule';
import { StudentsListModule } from './components/modules/StudentsListModule';
import { ClassesModule } from './components/modules/ClassesModule';
import { NonTeachingStaffModule } from './components/modules/NonTeachingStaffModule';
import { StaffLeaveModule } from './components/modules/StaffLeaveModule';
import { ReportsPrintCenterModule } from './components/modules/ReportsPrintCenterModule';
import { AttendanceModule } from './components/modules/AttendanceModule';
import { NotificationsModule } from './components/modules/NotificationsModule';
import { TimetableModule } from './components/modules/TimetableModule';
import { ExaminationsModule } from './components/modules/ExaminationsModule';
import { HallTicketModule } from './components/modules/HallTicketModule';
import { ResultsModule } from './components/modules/ResultsModule';
import { StudyMaterialsModule } from './components/modules/StudyMaterialsModule';
import { GalleryModule } from './components/modules/GalleryModule';
import { AboutSchoolModule } from './components/modules/AboutSchoolModule';
import { ProfileModule } from './components/modules/ProfileModule';
import { AdminPeopleModule } from './components/modules/AdminPeopleModule';
import { WhatsAppCommunicationModule } from './components/modules/WhatsAppCommunicationModule';
import { FeeManagementModule } from './components/modules/FeeManagementModule';
import { AccountPasswordModule } from './components/modules/AccountPasswordModule';
import { CloudStorageModule } from './components/modules/CloudStorageModule';
import { StarOfTheWeekModule } from './components/modules/StarOfTheWeekModule';
import { TransportManagementModule } from './components/modules/TransportManagementModule';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { FloatingBottomNav, type BottomNavTab } from './components/FloatingBottomNav';

type AppMode = 'public' | 'login' | 'workspace';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mode, setMode] = useState<AppMode>('public');
  const [loginInitialRole, setLoginInitialRole] = useState<UserRole>('student');
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [publicSection, setPublicSection] = useState<PublicSection>('home');
  const [activeModule, setActiveModule] = useState<string>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-module navigation state for Admission Student Profile / Edit
  const [admissionSubTab, setAdmissionSubTab] = useState<
    'new-admission' | 'student-profile' | 'update-details'
  >('new-admission');
  const [admissionStudentId, setAdmissionStudentId] = useState<number | null>(null);
  const [notificationIds, setNotificationIds] = useState<number[]>([]);
  const [seenNotificationIds, setSeenNotificationIds] = useState<number[]>([]);
  const [schoolLogoUrl, setSchoolLogoUrl] = useState<string | undefined>(undefined);
  const [downloadingAndroidZip, setDownloadingAndroidZip] = useState(false);
  const [androidZipError, setAndroidZipError] = useState<string | null>(null);
  const [cloudSync, setCloudSync] = useState<CloudSyncState>(() => getCloudSyncState());
  const [serverConn, setServerConn] = useState<ServerConnectionState>(() =>
    getServerConnectionState()
  );
  const [reconnecting, setReconnecting] = useState(false);
  const [cloudRestoreKey, setCloudRestoreKey] = useState(0);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const isPoppingHistoryRef = useRef(false);
  const lastResumeCheckAtRef = useRef<number>(Date.now());

  useEffect(() => {
    setMutationSyncHandler(() => scheduleCloudPush());
    const unsub = subscribeCloudSync(setCloudSync);
    const unsubConn = subscribeServerConnectionState(setServerConn);
    const onCloudRestored = () => {
      setCloudRestoreKey((k) => k + 1);
    };
    window.addEventListener('sbr:cloud-restored', onCloudRestored);
    return () => {
      setMutationSyncHandler(null);
      unsub();
      unsubConn();
      window.removeEventListener('sbr:cloud-restored', onCloudRestored);
    };
  }, []);

  useEffect(() => {
    setCloudSyncAdminActive(user?.role === 'admin');
  }, [user]);

  const handleDownloadJsonBackup = async () => {
    if (downloadingBackup) return;
    setDownloadingBackup(true);
    try {
      await downloadFullJsonBackup();
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleDownloadAndroidZip = async () => {
    if (downloadingAndroidZip) return;
    setDownloadingAndroidZip(true);
    setAndroidZipError(null);
    try {
      await downloadAndroidProjectZip();
    } catch (err) {
      setAndroidZipError(
        err instanceof Error ? err.message : 'Unable to download Android project ZIP.'
      );
    } finally {
      setDownloadingAndroidZip(false);
    }
  };

  useEffect(() => {
    apiRequest<{ schoolInfo: SchoolInfo }>('/api/about')
      .then((res) => {
        if (res.schoolInfo?.logo_url) setSchoolLogoUrl(res.schoolInfo.logo_url);
      })
      .catch(() => {});
  }, [mode, activeModule]);

  const seenStorageKey = useMemo(
    () => (user ? `sbr_seen_notices_${user.role}_${user.id}` : 'sbr_seen_notices_guest'),
    [user]
  );

  // Load seen notification IDs whenever active user/guest changes
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(seenStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) {
        setSeenNotificationIds(parsed.filter((v): v is number => typeof v === 'number'));
      } else {
        setSeenNotificationIds([]);
      }
    } catch {
      setSeenNotificationIds([]);
    }
  }, [seenStorageKey]);

  const refreshNotificationIds = useCallback(() => {
    if (user) {
      apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications')
        .then((res) => {
          setNotificationIds((res.notifications || []).map((n) => n.id));
        })
        .catch(() => {});
    } else {
      apiRequest<{ announcements: NotificationRecord[] }>('/api/public/home')
        .then((res) => {
          setNotificationIds((res.announcements || []).map((n) => n.id));
        })
        .catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    refreshNotificationIds();
  }, [refreshNotificationIds, mode, activeModule, publicSection]);

  const markNotificationsRead = useCallback(
    (ids: number[]) => {
      if (ids.length === 0) return;
      setSeenNotificationIds((prev) => {
        const merged = Array.from(new Set([...prev, ...ids]));
        try {
          window.localStorage.setItem(seenStorageKey, JSON.stringify(merged));
        } catch {
          // ignore storage quota error
        }
        return merged;
      });
    },
    [seenStorageKey]
  );

  // Automatically mark visible notifications as read when on Notifications screen
  useEffect(() => {
    const viewingNotifications =
      (mode === 'workspace' && activeModule === 'notifications') ||
      (mode === 'public' && publicSection === 'notifications');
    if (viewingNotifications && notificationIds.length > 0) {
      markNotificationsRead(notificationIds);
    }
  }, [mode, activeModule, publicSection, notificationIds, markNotificationsRead]);

  const unreadNotificationsCount = useMemo(() => {
    if (notificationIds.length === 0) return 0;
    const seenSet = new Set(seenNotificationIds);
    return notificationIds.filter((id) => !seenSet.has(id)).length;
  }, [notificationIds, seenNotificationIds]);

  // Preserve Android hardware / gesture back-button navigation across views
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const st = event.state as {
        mode?: AppMode;
        publicSection?: PublicSection;
        activeModule?: string;
      } | null;
      isPoppingHistoryRef.current = true;
      if (st && st.mode) {
        if (st.mode === 'workspace' && !user) {
          setMode('public');
          setPublicSection('home');
        } else {
          setMode(st.mode);
          if (st.publicSection) setPublicSection(st.publicSection);
          if (st.activeModule) setActiveModule(st.activeModule);
        }
      } else {
        setMode('public');
        setPublicSection('home');
      }
      setMobileMenuOpen(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user]);

  useEffect(() => {
    if (isPoppingHistoryRef.current) {
      isPoppingHistoryRef.current = false;
      return;
    }
    try {
      const currentState = window.history.state as {
        mode?: AppMode;
        publicSection?: PublicSection;
        activeModule?: string;
      } | null;
      if (
        !currentState ||
        currentState.mode !== mode ||
        currentState.publicSection !== publicSection ||
        currentState.activeModule !== activeModule
      ) {
        window.history.pushState({ mode, publicSection, activeModule }, '');
      }
    } catch {
      // ignore sandboxed history restrictions
    }
  }, [mode, publicSection, activeModule]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setUser(null);
      setMode('login');
      setSessionNotice('Your session expired. Please sign in again to continue.');
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  // Restore active portal session on page refresh, native Android launch, or Google OAuth redirect return
  useEffect(() => {
    const restoredToken = getAuthToken();
    if (!restoredToken) return;
    apiRequest<{ user: AuthUser; refreshedToken?: string }>('/api/auth/me')
      .then((res) => {
        if (res?.refreshedToken) {
          setAuthToken(res.refreshedToken);
        }
        if (res?.user) {
          setUser(res.user);
          setActiveModule('overview');
          setMode('workspace');
        }
      })
      .catch((err) => {
        if (
          err &&
          typeof err === 'object' &&
          'status' in err &&
          (err as { status?: number }).status === 401
        ) {
          setAuthToken(null);
        }
      });
  }, []);

  // Unified automatic reconnection when installed PWA resumes from inactivity, bfcache, or offline state
  const runReconnectFlow = useCallback(async (force = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const elapsed = Date.now() - lastResumeCheckAtRef.current;
    if (!force && elapsed < 20000) return;
    lastResumeCheckAtRef.current = Date.now();
    setReconnecting(true);
    try {
      const [serverOk] = await Promise.all([
        wakeAndVerifyServer(),
        reconnectFirebase().catch(() => false),
      ]);
      if (serverOk) {
        if (getAuthToken()) {
          await apiRequest<{ user: AuthUser; refreshedToken?: string }>('/api/auth/me')
            .then((res) => {
              if (res?.refreshedToken) {
                setAuthToken(res.refreshedToken);
              }
              if (res?.user) {
                setUser(res.user);
              }
            })
            .catch((err) => {
              if (
                err &&
                typeof err === 'object' &&
                'status' in err &&
                (err as { status?: number }).status === 401
              ) {
                setAuthToken(null);
                setUser(null);
                setMode('login');
                setSessionNotice('Your session expired. Please sign in again to continue.');
              }
            });
        }
        window.dispatchEvent(new CustomEvent('sbr:app-reconnected'));
      }
    } finally {
      setReconnecting(false);
    }
  }, []);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      void runReconnectFlow(false);
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void runReconnectFlow(true);
      }
    };
    const handleOnline = () => {
      void runReconnectFlow(true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, [runReconnectFlow]);

  const openLogin = (role: UserRole) => {
    setLoginInitialRole(role);
    setSessionNotice(null);
    setMode('login');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoginSuccess = (authenticatedUser: AuthUser) => {
    setUser(authenticatedUser);
    setSessionNotice(null);
    setActiveModule('overview');
    setMode('workspace');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setUser(null);
    setSessionNotice(null);
    setMode('public');
    setPublicSection('home');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openDashboardModule = (moduleId = 'overview') => {
    setActiveModule(moduleId);
    setMode('workspace');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openStudentProfileInAdmission = (studentId: number) => {
    setAdmissionSubTab('student-profile');
    setAdmissionStudentId(studentId);
    setActiveModule('admission');
    setMobileMenuOpen(false);
  };

  const openStudentEditInAdmission = (studentId: number) => {
    setAdmissionSubTab('update-details');
    setAdmissionStudentId(studentId);
    setActiveModule('admission');
    setMobileMenuOpen(false);
  };

  const navigatePublic = (section: PublicSection) => {
    setPublicSection(section);
    setMode('public');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBottomNavSelect = (tab: BottomNavTab) => {
    setMobileMenuOpen(false);
    if (tab === 'home') {
      navigatePublic('home');
      return;
    }
    if (tab === 'dashboard') {
      if (user) {
        openDashboardModule('overview');
      } else {
        openLogin('student');
      }
      return;
    }
    if (tab === 'notifications') {
      markNotificationsRead(notificationIds);
      if (user) {
        openDashboardModule('notifications');
      } else {
        navigatePublic('notifications');
      }
      return;
    }
    if (tab === 'profile') {
      if (user) {
        openDashboardModule('profile');
      } else {
        openLogin('student');
      }
    }
  };

  const activeBottomTab: BottomNavTab = useMemo(() => {
    if (mode === 'workspace') {
      if (activeModule === 'notifications') return 'notifications';
      if (activeModule === 'profile') return 'profile';
      return 'dashboard';
    }
    if (publicSection === 'notifications') return 'notifications';
    return 'home';
  }, [mode, activeModule, publicSection]);

  const serverRecoveryBanner =
    serverConn.status === 'waking' || serverConn.status === 'unreachable' ? (
      <div
        role="status"
        className={`fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-xl rounded-xl border px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-3 text-xs no-print ${
          serverConn.status === 'unreachable'
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : 'bg-blue-950 border-blue-800 text-white'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <RefreshCw
            className={`w-4 h-4 shrink-0 ${
              serverConn.status === 'waking' || reconnecting ? 'animate-spin' : ''
            }`}
          />
          <span className="font-medium leading-snug">
            {serverConn.message ||
              (serverConn.status === 'waking'
                ? 'Reconnecting to the SBR Public School server...'
                : 'Unable to reach the school server right now.')}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void runReconnectFlow(true)}
          disabled={reconnecting}
          className={`px-3 py-1.5 rounded-lg font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
            serverConn.status === 'unreachable'
              ? 'bg-rose-700 hover:bg-rose-800 text-white'
              : 'bg-white text-blue-950 hover:bg-blue-50'
          }`}
        >
          {reconnecting ? 'Retrying...' : 'Retry Now'}
        </button>
      </div>
    ) : null;

  if (mode === 'login') {
    return (
      <>
        {serverRecoveryBanner}
        {sessionNotice && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-center text-xs font-semibold text-amber-900">
            {sessionNotice}
          </div>
        )}
        <LoginView
          initialRole={loginInitialRole}
          onSuccess={handleLoginSuccess}
          onBackHome={() => {
            setSessionNotice(null);
            setMode('public');
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  // ==================== AUTHENTICATED WORKSPACE SHELL ====================
  if (mode === 'workspace' && user) {
    const sidebarItems =
      user.role === 'admin'
        ? [
            { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'about', label: 'School Information', icon: Building2 },
            { id: 'students-list', label: 'Student Management', icon: Users },
            { id: 'admission', label: 'New Admission & Profiles', icon: UserPlus },
            { id: 'admin-people', label: 'Teaching Staff', icon: Users },
            { id: 'non-teaching-staff', label: 'Non-Teaching Staff', icon: Briefcase },
            { id: 'classes', label: 'Classes & Sections', icon: GraduationCap },
            { id: 'attendance', label: 'Attendance Management', icon: ClipboardCheck },
            { id: 'examinations', label: 'Examination Management', icon: FileText },
            { id: 'hall-ticket', label: 'Hall Tickets', icon: Ticket },
            { id: 'results', label: 'Results Management', icon: Award },
            { id: 'fees', label: 'Fee Management', icon: IndianRupee },
            { id: 'transport', label: 'Transport Management', icon: Bus },
            { id: 'star-of-the-week', label: 'Star of the Week', icon: Star },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'whatsapp', label: 'WhatsApp Communication', icon: MessageCircle },
            { id: 'accounts', label: 'Accounts & Passwords', icon: ShieldCheck },
            { id: 'cloud-storage', label: 'Google Account & Cloud Storage', icon: Cloud },
            { id: 'timetable', label: 'Timetable', icon: CalendarDays },
            { id: 'study-materials', label: 'Study Materials', icon: Library },
            { id: 'staff-leave', label: 'Staff Leave Management', icon: CalendarCheck2 },
            { id: 'gallery', label: 'Gallery', icon: Images },
            { id: 'reports-center', label: 'Print & PDF Center', icon: Printer },
            { id: 'profile', label: 'My Profile', icon: User },
          ]
        : user.role === 'teacher'
        ? [
            { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'students-list', label: 'Students List', icon: Users },
            { id: 'classes', label: 'Classes', icon: GraduationCap },
            { id: 'star-of-the-week', label: 'Star of the Week', icon: Star },
            { id: 'staff-leave', label: 'Staff Leave Management', icon: CalendarCheck2 },
            { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'timetable', label: 'Timetable', icon: CalendarDays },
            { id: 'examinations', label: 'Examinations', icon: FileText },
            { id: 'hall-ticket', label: 'Hall Ticket', icon: Ticket },
            { id: 'results', label: 'Results', icon: Award },
            { id: 'study-materials', label: 'Study Materials', icon: Library },
            { id: 'gallery', label: 'Gallery', icon: Images },
            { id: 'about', label: 'About School', icon: Building2 },
            { id: 'profile', label: 'My Profile', icon: User },
          ]
        : [
            { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'timetable', label: 'Timetable', icon: CalendarDays },
            { id: 'examinations', label: 'Examinations', icon: FileText },
            { id: 'hall-ticket', label: 'Hall Ticket', icon: Ticket },
            { id: 'results', label: 'Results', icon: Award },
            { id: 'fees', label: 'Fee Status', icon: IndianRupee },
            { id: 'study-materials', label: 'Study Materials', icon: Library },
            { id: 'gallery', label: 'Gallery', icon: Images },
            { id: 'about', label: 'About School', icon: Building2 },
            { id: 'profile', label: 'My Profile', icon: User },
          ];

    const currentItem = sidebarItems.find((i) => i.id === activeModule) || sidebarItems[0];

    const renderModule = () => {
      switch (activeModule) {
        case 'overview':
          return <DashboardOverview user={user} onNavigate={setActiveModule} />;
        case 'admission':
          return user.role === 'admin' ? (
            <AdmissionModule
              initialSubTab={admissionSubTab}
              initialStudentId={admissionStudentId}
            />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'students-list':
          return user.role === 'admin' || user.role === 'teacher' ? (
            <StudentsListModule
              user={user}
              onViewProfile={
                user.role === 'admin'
                  ? openStudentProfileInAdmission
                  : () => setActiveModule('students-list')
              }
              onEditStudent={
                user.role === 'admin'
                  ? openStudentEditInAdmission
                  : () => setActiveModule('students-list')
              }
              onAddStudent={
                user.role === 'admin'
                  ? () => {
                      setAdmissionSubTab('new-admission');
                      setAdmissionStudentId(null);
                      setActiveModule('admission');
                    }
                  : undefined
              }
            />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'classes':
          return user.role === 'admin' || user.role === 'teacher' ? (
            <ClassesModule
              user={user}
              onViewStudentProfile={
                user.role === 'admin' ? openStudentProfileInAdmission : undefined
              }
            />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'admin-people':
          return user.role === 'admin' ? (
            <AdminPeopleModule initialTab="teachers" />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'non-teaching-staff':
          return user.role === 'admin' ? (
            <NonTeachingStaffModule />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'staff-leave':
          return user.role === 'admin' || user.role === 'teacher' ? (
            <StaffLeaveModule user={user} />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'fees':
          return user.role === 'admin' || user.role === 'student' ? (
            <FeeManagementModule user={user} />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'transport':
          return user.role === 'admin' ? (
            <TransportManagementModule />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'whatsapp':
          return user.role === 'admin' ? (
            <WhatsAppCommunicationModule />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'accounts':
          return user.role === 'admin' ? (
            <AccountPasswordModule />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'cloud-storage':
          return user.role === 'admin' ? (
            <CloudStorageModule />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'star-of-the-week':
          return user.role === 'admin' || user.role === 'teacher' ? (
            <StarOfTheWeekModule user={user} />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'reports-center':
          return user.role === 'admin' ? (
            <ReportsPrintCenterModule />
          ) : (
            <DashboardOverview user={user} onNavigate={setActiveModule} />
          );
        case 'attendance':
          return <AttendanceModule user={user} />;
        case 'notifications':
          return <NotificationsModule user={user} />;
        case 'timetable':
          return <TimetableModule user={user} />;
        case 'examinations':
          return <ExaminationsModule user={user} />;
        case 'hall-ticket':
          return <HallTicketModule user={user} />;
        case 'results':
          return <ResultsModule user={user} />;
        case 'study-materials':
          return <StudyMaterialsModule user={user} />;
        case 'gallery':
          return <GalleryModule user={user} />;
        case 'about':
          return <AboutSchoolModule user={user} />;
        case 'profile':
          return <ProfileModule user={user} onLogout={handleLogout} />;
        default:
          return <DashboardOverview user={user} onNavigate={setActiveModule} />;
      }
    };

    return (
      <div className="min-h-screen bg-slate-50 flex">
        {serverRecoveryBanner}
        <div className="print-page-frame" aria-hidden="true" />
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-blue-950 text-white border-r border-blue-900 no-print">
          <div className="px-5 py-5 border-b border-blue-900 flex items-center gap-3">
            <SchoolEmblem className="w-10 h-10 shrink-0" logoUrl={schoolLogoUrl} />
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight text-white truncate">
                SBR Public School
              </p>
              <p className="text-[11px] text-blue-200 truncate">Shorapur · {user.role.toUpperCase()}</p>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'admission') {
                      setAdmissionSubTab('new-admission');
                      setAdmissionStudentId(null);
                    }
                    setActiveModule(item.id);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-blue-800 text-white'
                      : 'text-blue-100/80 hover:bg-blue-900/70 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-3 border-t border-blue-900 space-y-1">
            <PWAInstallButton variant="sidebar" />
            <button
              type="button"
              onClick={() => navigatePublic('home')}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-blue-200 hover:bg-blue-900/70 hover:text-white transition-colors cursor-pointer"
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>Public Home Page</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-rose-200 hover:bg-rose-950/60 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer Overlay */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden bg-slate-950/60 no-print"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className="w-72 max-w-[85vw] h-full bg-blue-950 text-white flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-blue-900 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <SchoolEmblem className="w-9 h-9 shrink-0" logoUrl={schoolLogoUrl} />
                  <span className="text-sm font-bold">SBR Public School</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-1.5 text-blue-200 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
                {sidebarItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'admission') {
                          setAdmissionSubTab('new-admission');
                          setAdmissionStudentId(null);
                        }
                        setActiveModule(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                        active ? 'bg-blue-800 text-white' : 'text-blue-100 hover:bg-blue-900'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-blue-900 space-y-1">
                <PWAInstallButton variant="sidebar" />
                <button
                  type="button"
                  onClick={() => navigatePublic('home')}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-blue-200 hover:bg-blue-900 cursor-pointer"
                >
                  <Home className="w-4 h-4" />
                  <span>Public Home Page</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-rose-200 hover:bg-rose-950/60 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Workspace Content Area */}
        <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
          {/* Contextual Top Bar */}
          <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                  {user.role.charAt(0).toUpperCase() + user.role.slice(1)} Portal
                </span>
                <span className="text-slate-300 hidden sm:inline">/</span>
                <span className="font-bold text-slate-900 truncate">{currentItem.label}</span>
              </div>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => setActiveModule('profile')}
                className="text-right hidden sm:block hover:opacity-80 cursor-pointer"
              >
                <p className="text-xs font-bold text-slate-900 leading-tight">{user.name}</p>
                <p className="text-[11px] font-mono text-slate-500">{user.code}</p>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </header>

          {/* Admin-only Permanent Cloud Storage Control Strip (All 6 Live Statuses) */}
          {user.role === 'admin' && (
            <div className="px-4 sm:px-6 lg:px-8 pt-3 no-print">
              <div
                className={`max-w-6xl mx-auto rounded-xl border px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                  cloudSync.status === 'failed'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : cloudSync.status === 'connected'
                    ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                    : cloudSync.status === 'connecting' || cloudSync.status === 'restoring'
                    ? 'bg-blue-50 border-blue-200 text-blue-950'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  {cloudSync.status === 'connected' ? (
                    <Cloud className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
                  ) : cloudSync.status === 'connecting' ||
                    cloudSync.status === 'restoring' ||
                    cloudSync.phase === 'syncing' ? (
                    <RefreshCw className="w-4 h-4 text-blue-700 animate-spin shrink-0 mt-0.5 sm:mt-0" />
                  ) : (
                    <CloudOff
                      className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
                        cloudSync.status === 'failed' ? 'text-rose-700' : 'text-amber-700'
                      }`}
                    />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded font-bold text-[11px] ${
                          cloudSync.status === 'connected'
                            ? 'bg-emerald-700 text-white'
                            : cloudSync.status === 'connecting' || cloudSync.status === 'restoring'
                            ? 'bg-blue-700 text-white'
                            : cloudSync.status === 'failed'
                            ? 'bg-rose-700 text-white'
                            : 'bg-amber-700 text-white'
                        }`}
                      >
                        {cloudSync.statusLabel}
                      </span>
                      {cloudSync.firebaseEmail && (
                        <span className="font-semibold text-slate-800 truncate">
                          {cloudSync.firebaseEmail}
                        </span>
                      )}
                      {cloudSync.syncedRecordCount > 0 && (
                        <span className="text-[11px] text-slate-600 tabular-nums">
                          · {cloudSync.syncedRecordCount.toLocaleString('en-IN')} records
                          {cloudSync.pendingCount > 0 ? ` · ${cloudSync.pendingCount} pending` : ''}
                        </span>
                      )}
                      {cloudSync.lastSyncedAt && cloudSync.status === 'connected' && (
                        <span className="text-[11px] text-emerald-800 hidden md:inline">
                          · Last synced{' '}
                          {new Date(cloudSync.lastSyncedAt).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                      {cloudSync.status === 'not_connected' && (
                        <span className="font-semibold text-amber-950">
                          Connect Google Account so all school edits stay permanently saved in Firebase Firestore.
                        </span>
                      )}
                    </div>
                    {cloudSync.status === 'failed' && cloudSync.errorMessage && (
                      <p className="text-rose-800 font-medium leading-snug">
                        {cloudSync.errorMessage}
                      </p>
                    )}
                    {cloudSync.status !== 'failed' && cloudSync.lastMessage && (
                      <p className="text-slate-700 text-[11px] truncate">{cloudSync.lastMessage}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!cloudSync.firebaseEmail ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void connectCloudSync('auto')}
                        disabled={cloudSync.status === 'connecting'}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-semibold cursor-pointer"
                      >
                        {cloudSync.status === 'connecting'
                          ? 'Connecting...'
                          : 'Connect Google Account'}
                      </button>

                      {!cloudSync.environment.isInIframe &&
                        !cloudSync.environment.isNativeAndroidWebView && (
                          <button
                            type="button"
                            onClick={() => void connectCloudSync('redirect')}
                            disabled={cloudSync.status === 'connecting'}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-300 hover:bg-blue-50 text-blue-800 font-semibold cursor-pointer"
                            title="Use full-page Google Sign-In if popups are blocked on mobile"
                          >
                            Full-Page Sign-In
                          </button>
                        )}

                      {(cloudSync.environment.isInIframe ||
                        cloudSync.environment.isNativeAndroidWebView) && (
                        <button
                          type="button"
                          onClick={openPortalInSystemBrowser}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer"
                        >
                          {cloudSync.environment.isNativeAndroidWebView
                            ? 'Open in Chrome Browser'
                            : 'Open in New Tab'}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void syncWithFirestore('manual')}
                        disabled={
                          cloudSync.phase === 'syncing' || cloudSync.phase === 'restoring'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            cloudSync.phase === 'syncing' || cloudSync.phase === 'restoring'
                              ? 'animate-spin'
                              : ''
                          }`}
                        />
                        <span>Sync Now</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveModule('cloud-storage')}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-200 hover:bg-blue-50 text-blue-800 font-semibold cursor-pointer"
                      >
                        Cloud Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => void disconnectCloudSync()}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 font-semibold cursor-pointer"
                      >
                        Disconnect
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDownloadJsonBackup()}
                    disabled={downloadingBackup}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingBackup ? 'Exporting...' : 'Backup JSON'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <main
            key={cloudRestoreKey}
            className="flex-1 p-4 sm:p-6 lg:p-8 pb-28 sm:pb-28 lg:pb-28 max-w-6xl w-full mx-auto"
          >
            {renderModule()}
          </main>
        </div>
        <FloatingBottomNav
          activeTab={activeBottomTab}
          unreadNotificationsCount={unreadNotificationsCount}
          onSelectTab={handleBottomNavSelect}
          hasDesktopSidebar
        />
        <OfflineIndicator />
      </div>
    );
  }

  // ==================== PUBLIC SCHOOL PORTAL SHELL ====================
  const publicNavLinks: Array<{ id: PublicSection; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'timetable', label: 'Timetable' },
    { id: 'examinations', label: 'Exams' },
    { id: 'gallery', label: 'Gallery' },
    { id: 'about', label: 'About School' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {serverRecoveryBanner}
      <div className="print-page-frame" aria-hidden="true" />
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigatePublic('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SchoolEmblem className="w-8 h-8 shrink-0" logoUrl={schoolLogoUrl} />
            <span className="text-base sm:text-lg font-extrabold tracking-tight text-blue-950 whitespace-nowrap">
              SBR Public School
            </span>
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            {publicNavLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => navigatePublic(link.id)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
                  publicSection === link.id
                    ? 'text-blue-800 font-semibold border-b-2 border-blue-700'
                    : 'hover:text-blue-900'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary CTA + Mobile Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => openDashboardModule('overview')}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openLogin('student')}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Portal Login
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Public Dropdown */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-t border-slate-200 px-4 py-3 space-y-1">
            {publicNavLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => navigatePublic(link.id)}
                className={`block w-full text-left px-3 py-2 rounded-lg text-sm font-medium cursor-pointer ${
                  publicSection === link.id
                    ? 'bg-blue-50 text-blue-900 font-semibold'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {link.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => navigatePublic('notifications')}
              className={`block w-full text-left px-3 py-2 rounded-lg text-sm font-medium cursor-pointer ${
                publicSection === 'notifications'
                  ? 'bg-blue-50 text-blue-900 font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              Notifications
            </button>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {publicSection === 'home' ? (
          <HomePortal
            user={user}
            onOpenLogin={openLogin}
            onOpenDashboard={openDashboardModule}
            onNavigatePublic={navigatePublic}
          />
        ) : (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-16">
            {publicSection === 'timetable' && <TimetableModule user={user} />}
            {publicSection === 'examinations' && <ExaminationsModule user={user} />}
            {publicSection === 'notifications' && <NotificationsModule user={user} />}
            {publicSection === 'gallery' && <GalleryModule user={user} />}
            {publicSection === 'about' && <AboutSchoolModule user={user} />}
          </div>
        )}
      </main>

      {/* Clean Institutional Footer */}
      <footer className="bg-white border-t border-slate-200 mt-auto pb-24 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SchoolEmblem className="w-9 h-9 shrink-0" logoUrl={schoolLogoUrl} />
            <div>
              <p className="text-sm font-bold text-slate-900">
                SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR
              </p>
              <p className="text-xs text-slate-600">
                Hasnapur, Tq. Shorapur, Dist. Yadgir, Karnataka, India · Quality Education, Strong
                Values, Bright Futures.
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                <a href="tel:7795315210" className="hover:text-blue-800 font-medium">
                  Tel: 7795315210
                </a>{' '}
                ·{' '}
                <a
                  href="https://wa.me/917795315210"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-emerald-700 font-medium"
                >
                  WhatsApp
                </a>{' '}
                ·{' '}
                <a
                  href="mailto:sbrpublicschoolshorapur@gmail.com"
                  className="hover:text-blue-800 font-medium"
                >
                  sbrpublicschoolshorapur@gmail.com
                </a>{' '}
                · Tue–Sun: 10:00 AM – 5:00 PM (Mon Holiday)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
            <button
              type="button"
              onClick={() => openLogin('student')}
              className="hover:text-blue-800 cursor-pointer"
            >
              Student Login
            </button>
            <button
              type="button"
              onClick={() => openLogin('teacher')}
              className="hover:text-blue-800 cursor-pointer"
            >
              Teacher Login
            </button>
            <button
              type="button"
              onClick={() => openLogin('admin')}
              className="hover:text-blue-800 cursor-pointer"
            >
              Administrator
            </button>
            <button
              type="button"
              onClick={() => navigatePublic('about')}
              className="hover:text-blue-800 cursor-pointer"
            >
              About & Contact
            </button>
            <a
              href="https://sites.google.com/view/sbrschoolshorapur/home"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-blue-800"
            >
              Official Website
            </a>
            <PWAInstallButton variant="footer" />
            <button
              type="button"
              onClick={handleDownloadAndroidZip}
              disabled={downloadingAndroidZip}
              className="text-blue-700 hover:text-blue-900 font-semibold disabled:opacity-60 cursor-pointer"
            >
              {downloadingAndroidZip
                ? 'Downloading Android Project...'
                : 'Download Android Project v2.2.0 (.zip)'}
            </button>
          </div>
        </div>
        {androidZipError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-4">
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {androidZipError}
            </p>
          </div>
        )}
      </footer>
      <FloatingBottomNav
        activeTab={activeBottomTab}
        unreadNotificationsCount={unreadNotificationsCount}
        onSelectTab={handleBottomNavSelect}
      />
      <OfflineIndicator />
    </div>
  );
}
