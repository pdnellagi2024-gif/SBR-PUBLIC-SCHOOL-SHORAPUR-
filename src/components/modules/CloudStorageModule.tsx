import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Database,
  Download,
  ExternalLink,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  checkCloudConnection,
  connectCloudSync,
  disconnectCloudSync,
  downloadFullJsonBackup,
  getCloudSyncState,
  openPortalInSystemBrowser,
  subscribeCloudSync,
  syncWithFirestore,
  type CloudConnectionStatus,
  type CloudSyncState,
} from '../../lib/cloudSync';

const TABLE_LABELS: Record<string, string> = {
  school_info: 'School Profile & Settings',
  students: 'Students (All Classes)',
  teachers: 'Teaching Staff',
  non_teaching_staff: 'Non-Teaching Staff',
  classes: 'Classes & Sections',
  designations: 'Staff Designations',
  administrators: 'Administrator Accounts',
  attendance: 'Student Attendance',
  teacher_attendance: 'Teacher Attendance',
  non_teaching_attendance: 'Non-Teaching Attendance',
  fee_accounts: 'Student Fee Accounts',
  fee_payments: 'Fee Payment Receipts',
  fee_records: 'Legacy Fee Archive',
  examinations: 'Examinations',
  results: 'Student Results & Marks',
  timetables: 'Class Timetables',
  notifications: 'Notices & Circulars',
  hall_ticket_exams: 'Hall Ticket Exams',
  hall_ticket_timetable: 'Hall Ticket Timetables',
  hall_tickets: 'Issued Hall Tickets',
  study_materials: 'Study Materials',
  gallery: 'School Gallery',
  staff_leaves: 'Staff Leave Records',
  staff_leave_audit: 'Leave Audit Trail',
  leave_policies: 'Leave Policies',
  work_assignments: 'Work Assignments',
  whatsapp_logs: 'WhatsApp Logs',
  star_of_the_week: 'Star of the Week Records',
  star_of_the_week_settings: 'Star of the Week Settings',
  admin_audit_logs: 'Admin Audit Logs',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getStatusStyles(status: CloudConnectionStatus) {
  switch (status) {
    case 'connected':
      return {
        panel: 'bg-emerald-50 border-emerald-200',
        badge: 'bg-emerald-700 text-white',
        icon: 'text-emerald-700',
        text: 'text-emerald-950',
      };
    case 'connecting':
    case 'restoring':
      return {
        panel: 'bg-blue-50 border-blue-200',
        badge: 'bg-blue-700 text-white',
        icon: 'text-blue-700',
        text: 'text-blue-950',
      };
    case 'pending':
      return {
        panel: 'bg-amber-50 border-amber-300',
        badge: 'bg-amber-600 text-white',
        icon: 'text-amber-700',
        text: 'text-amber-950',
      };
    case 'failed':
      return {
        panel: 'bg-rose-50 border-rose-200',
        badge: 'bg-rose-700 text-white',
        icon: 'text-rose-700',
        text: 'text-rose-950',
      };
    default:
      return {
        panel: 'bg-slate-50 border-slate-200',
        badge: 'bg-slate-700 text-white',
        icon: 'text-slate-600',
        text: 'text-slate-900',
      };
  }
}

export function CloudStorageModule() {
  const [cloudSync, setCloudSync] = useState<CloudSyncState>(() => getCloudSyncState());
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  useEffect(() => {
    return subscribeCloudSync(setCloudSync);
  }, []);

  const styles = getStatusStyles(cloudSync.status);
  const isSignedIn = Boolean(cloudSync.firebaseEmail && cloudSync.firebaseVerified);
  const isBusy =
    cloudSync.phase === 'syncing' ||
    cloudSync.phase === 'restoring' ||
    cloudSync.status === 'connecting' ||
    checking;

  const handleCheckConnection = async () => {
    if (checking) return;
    setChecking(true);
    setCheckResult(null);
    try {
      const result = await checkCloudConnection();
      setCheckResult(result);
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (downloadingBackup) return;
    setDownloadingBackup(true);
    try {
      await downloadFullJsonBackup();
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleDisconnect = async () => {
    setConfirmDisconnect(false);
    setCheckResult(null);
    await disconnectCloudSync();
  };

  const tableEntries = Object.entries(cloudSync.tableCounts).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Google Account & Cloud Storage</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Permanent Firebase Firestore synchronisation for all 28 SBR Public School data modules
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          {cloudSync.isOnline ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
              <Wifi className="w-3.5 h-3.5" />
              <span>Online</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
              <WifiOff className="w-3.5 h-3.5" />
              <span>Offline (Queue Active)</span>
            </span>
          )}
        </div>
      </div>

      {/* Live Status Banner */}
      <section className={`rounded-xl border p-5 space-y-4 ${styles.panel}`}>
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shrink-0">
              {cloudSync.status === 'connected' ? (
                <Cloud className={`w-5 h-5 ${styles.icon}`} />
              ) : cloudSync.status === 'connecting' ||
                cloudSync.status === 'restoring' ||
                cloudSync.phase === 'syncing' ? (
                <RefreshCw className={`w-5 h-5 animate-spin ${styles.icon}`} />
              ) : cloudSync.status === 'pending' ? (
                <Clock className={`w-5 h-5 ${styles.icon}`} />
              ) : (
                <CloudOff className={`w-5 h-5 ${styles.icon}`} />
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${styles.badge}`}>
                  {cloudSync.statusLabel}
                </span>
                {cloudSync.firestoreVerified && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Firestore Read & Write Verified</span>
                  </span>
                )}
              </div>
              <p className={`text-sm font-semibold ${styles.text}`}>
                {isSignedIn
                  ? `Connected Google Account: ${cloudSync.firebaseEmail}`
                  : 'Connect your authorised school Administrator Google Account (pdnellagi2024@gmail.com)'}
              </p>
              {cloudSync.lastMessage && (
                <p className="text-xs text-slate-700 leading-relaxed">{cloudSync.lastMessage}</p>
              )}
              {cloudSync.errorMessage && (
                <div className="mt-2 p-3 rounded-lg bg-white border border-rose-200 flex items-start gap-2 text-xs text-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Last Synchronisation Error</p>
                    <p className="mt-0.5">{cloudSync.errorMessage}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Primary Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isSignedIn ? (
              <>
                <button
                  type="button"
                  onClick={() => void connectCloudSync('auto')}
                  disabled={isBusy}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Cloud className="w-4 h-4" />
                  <span>{cloudSync.status === 'connecting' ? 'Connecting...' : 'Connect Google Account'}</span>
                </button>
                {!cloudSync.environment.isInIframe &&
                  !cloudSync.environment.isNativeAndroidWebView && (
                    <button
                      type="button"
                      onClick={() => void connectCloudSync('redirect')}
                      disabled={isBusy}
                      className="px-3.5 py-2.5 rounded-lg bg-white border border-blue-300 hover:bg-blue-50 text-blue-800 text-xs font-semibold cursor-pointer"
                    >
                      Full-Page Sign-In
                    </button>
                  )}
                {(cloudSync.environment.isInIframe ||
                  cloudSync.environment.isNativeAndroidWebView) && (
                  <button
                    type="button"
                    onClick={openPortalInSystemBrowser}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {cloudSync.environment.isNativeAndroidWebView
                        ? 'Open in Chrome / Custom Tab'
                        : 'Open in New Tab'}
                    </span>
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void syncWithFirestore('manual')}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                  <span>Sync Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCheckConnection()}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5 text-blue-700" />
                  <span>{checking ? 'Checking...' : 'Check Connection'}</span>
                </button>
                {cloudSync.status === 'failed' && (
                  <button
                    type="button"
                    onClick={() => void connectCloudSync('auto')}
                    disabled={isBusy}
                    className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Reconnect
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {checkResult && (
          <div
            className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
              checkResult.ok
                ? 'bg-white border-emerald-200 text-emerald-900'
                : 'bg-white border-rose-200 text-rose-900'
            }`}
          >
            {checkResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{checkResult.message}</span>
          </div>
        )}
      </section>

      {/* 4 Key Health Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Last Successful Cloud Sync</p>
          <p className="mt-1.5 text-sm font-bold text-slate-900">
            {formatDateTime(cloudSync.lastSyncedAt)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Cloud Revision #{cloudSync.cloudRevision} · Local #{cloudSync.localRevision}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Records Successfully Synchronised</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
            {cloudSync.syncedRecordCount.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Across all 28 school data tables</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Pending Records to Sync</p>
          <p
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              cloudSync.pendingCount > 0 ? 'text-amber-600' : 'text-slate-900'
            }`}
          >
            {cloudSync.pendingCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {cloudSync.pendingCount > 0
              ? 'Queued for automatic cloud upload'
              : 'All saved edits confirmed in cloud'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Cloud Database Target</p>
          <p className="mt-1.5 text-sm font-bold text-blue-900 truncate">Firebase Firestore</p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono truncate">
            {cloudSync.environment.projectId}
          </p>
        </div>
      </div>

      {/* Connected Account & Backup Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <ShieldCheck className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-bold text-slate-900">Connected Google Account & Security</h3>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3 py-1">
              <dt className="text-slate-500">Google Account</dt>
              <dd className="font-semibold text-slate-900">
                {cloudSync.firebaseEmail || 'Not connected'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1">
              <dt className="text-slate-500">Authorised Admin Email</dt>
              <dd className="font-mono text-slate-800">pdnellagi2024@gmail.com</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1">
              <dt className="text-slate-500">Server Restart Hydration</dt>
              <dd className="font-semibold text-slate-900">
                {cloudSync.hydratedFromCloud
                  ? 'Active & Protected'
                  : 'Will auto-restore from cloud on connect'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1">
              <dt className="text-slate-500">Last Health Check</dt>
              <dd className="text-slate-700">{formatDateTime(cloudSync.lastCheckedAt)}</dd>
            </div>
          </dl>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              disabled={downloadingBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingBackup ? 'Preparing JSON Backup...' : 'Download Full JSON Backup'}</span>
            </button>

            {isSignedIn && !confirmDisconnect && (
              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Google Account</span>
              </button>
            )}
          </div>

          {confirmDisconnect && (
            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 space-y-2.5 text-xs">
              <p className="font-semibold text-rose-900">
                Disconnect Google Account on this browser?
              </p>
              <p className="text-rose-800">
                Disconnecting only signs out Google on this device. Your school records in Firebase
                Firestore and on the server will NOT be deleted.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer"
                >
                  Confirm Disconnect
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(false)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Database className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-bold text-slate-900">How Permanent Cloud Protection Works</h3>
          </div>
          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Instant Dirty-Table Sync:</strong> Every Save, Edit, or Delete marks{' '}
                <em>Synchronisation Pending</em> and pushes only changed tables in a single fast
                Firestore batch, verified by live server readback.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Automatic Cloud Run Recovery:</strong> Whenever the cloud hosting server
                scales down and restarts after hours of inactivity, fresh container seed data is
                blocked from overwriting Firestore and your permanent cloud database is restored
                automatically.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Offline & Interrupted Retry Queue:</strong> If internet drops while saving,
                pending edits remain queued and sync automatically once connectivity returns.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Cross-Device Consistency:</strong> Android APK, installed Android PWA,
                mobile Chrome, and Desktop browsers all connect to the same Firebase Firestore
                database.
              </span>
            </li>
          </ul>
        </section>
      </div>

      {/* Synchronised Tables Breakdown */}
      {tableEntries.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Synchronised School Data Modules ({tableEntries.length} Tables)
              </h3>
              <p className="text-xs text-slate-500">
                Live record counts verified in permanent Firebase Firestore storage
              </p>
            </div>
            <span className="text-xs font-bold text-blue-900 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg tabular-nums">
              {cloudSync.syncedRecordCount.toLocaleString('en-IN')} Total Records
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {tableEntries.map(([tableKey, count]) => (
              <div
                key={tableKey}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
              >
                <span className="text-slate-700 font-medium truncate">
                  {TABLE_LABELS[tableKey] || tableKey}
                </span>
                <span className="font-bold text-slate-900 tabular-nums shrink-0">{count}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
