import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { apiRequest, getAndroidBridge, getAuthToken, isNativeAndroidApp } from './api';
import {
  auth,
  authPersistenceReady,
  db,
  FIREBASE_RUNTIME_INFO,
  googleProvider,
  handleFirestoreError,
  OperationType,
  reconnectFirebase,
} from './firebase';

export type CloudConnectionStatus =
  | 'not_connected'
  | 'connecting'
  | 'connected'
  | 'pending'
  | 'failed'
  | 'restoring';

export type CloudStatusLabel =
  | 'Not Connected'
  | 'Connecting'
  | 'Connected Successfully'
  | 'Synchronisation Pending'
  | 'Synchronisation Failed'
  | 'Restoring Cloud Data';

export type CloudSyncPhase =
  | 'disconnected'
  | 'connecting'
  | 'syncing'
  | 'restoring'
  | 'pending'
  | 'synced'
  | 'error';

export interface CloudSyncState {
  status: CloudConnectionStatus;
  statusLabel: CloudStatusLabel;
  phase: CloudSyncPhase;
  firebaseEmail: string | null;
  firebaseVerified: boolean;
  firestoreVerified: boolean;
  hydratedFromCloud: boolean;
  localRevision: number;
  cloudRevision: number;
  syncedRecordCount: number;
  pendingCount: number;
  tableCounts: Record<string, number>;
  lastSyncedAt: string | null;
  lastCheckedAt: string | null;
  lastMessage: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  isOnline: boolean;
  environment: {
    isInIframe: boolean;
    isStandalonePwa: boolean;
    isNativeAndroidWebView: boolean;
    authDomain: string;
    projectId: string;
    databaseId: string;
  };
}

interface ServerSyncStatus {
  revision: number;
  hydratedFromCloud: boolean;
  containerInstanceId?: string;
  lastSyncedAt: string | null;
  lastSyncedBy: string | null;
  totalRecords?: number;
  tableCount?: number;
  counts: Record<string, number>;
}

interface ServerExportResponse {
  revision: number;
  hydratedFromCloud?: boolean;
  containerInstanceId?: string;
  checksum: string;
  totalRecords: number;
  tableCounts: Record<string, number>;
  tableChecksums: Record<string, string>;
  exportedAt: string;
  schoolMeta: {
    schoolName: string;
    motto: string;
  };
  tables: Record<string, Array<Record<string, unknown>>>;
}

interface CloudMetaSnapshotInfo {
  exists: boolean;
  revision: number;
  checksum: string;
  totalRecords: number;
  tableCounts: Record<string, number>;
  tableChecksums: Record<string, string>;
  exportedAt: string | null;
  syncedBy: string | null;
}

type SyncListener = (state: CloudSyncState) => void;

const REDIRECT_PENDING_KEY = 'sbr_google_auth_redirect_pending';
const PENDING_QUEUE_KEY = 'sbr_cloud_sync_pending_v1';
const LAST_SYNC_INFO_KEY = 'sbr_cloud_sync_last_info_v1';
const listeners = new Set<SyncListener>();

function readPersistedPendingCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(PENDING_QUEUE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { count?: number };
    return Math.max(0, Math.floor(Number(parsed?.count || 0)));
  } catch {
    return 0;
  }
}

function writePersistedPendingCount(count: number): void {
  if (typeof window === 'undefined') return;
  try {
    const safeCount = Math.max(0, Math.floor(count));
    if (safeCount === 0) {
      window.localStorage.removeItem(PENDING_QUEUE_KEY);
    } else {
      window.localStorage.setItem(
        PENDING_QUEUE_KEY,
        JSON.stringify({ count: safeCount, updatedAt: new Date().toISOString() })
      );
    }
  } catch {
    // ignore storage quota errors
  }
}

function readPersistedLastInfo(): {
  lastSyncedAt: string | null;
  syncedRecordCount: number;
  cloudRevision: number;
} {
  if (typeof window === 'undefined') {
    return { lastSyncedAt: null, syncedRecordCount: 0, cloudRevision: 0 };
  }
  try {
    const raw = window.localStorage.getItem(LAST_SYNC_INFO_KEY);
    if (!raw) return { lastSyncedAt: null, syncedRecordCount: 0, cloudRevision: 0 };
    const parsed = JSON.parse(raw) as {
      lastSyncedAt?: string;
      syncedRecordCount?: number;
      cloudRevision?: number;
    };
    return {
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      syncedRecordCount: Math.max(0, Math.floor(Number(parsed.syncedRecordCount || 0))),
      cloudRevision: Math.max(0, Math.floor(Number(parsed.cloudRevision || 0))),
    };
  } catch {
    return { lastSyncedAt: null, syncedRecordCount: 0, cloudRevision: 0 };
  }
}

function writePersistedLastInfo(info: {
  lastSyncedAt: string | null;
  syncedRecordCount: number;
  cloudRevision: number;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_SYNC_INFO_KEY, JSON.stringify(info));
  } catch {
    // ignore storage quota errors
  }
}

function detectEnvironment() {
  if (typeof window === 'undefined') {
    return {
      isInIframe: false,
      isStandalonePwa: false,
      isNativeAndroidWebView: false,
      authDomain: FIREBASE_RUNTIME_INFO.authDomain,
      projectId: FIREBASE_RUNTIME_INFO.projectId,
      databaseId: FIREBASE_RUNTIME_INFO.databaseId,
    };
  }
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }
  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
  const isNativeAndroidWebView =
    isNativeAndroidApp() || /\bwv\b|SBRPublicSchoolAndroid/i.test(navigator.userAgent || '');

  return {
    isInIframe,
    isStandalonePwa,
    isNativeAndroidWebView,
    authDomain: FIREBASE_RUNTIME_INFO.authDomain,
    projectId: FIREBASE_RUNTIME_INFO.projectId,
    databaseId: FIREBASE_RUNTIME_INFO.databaseId,
  };
}

function statusToLabel(status: CloudConnectionStatus): CloudStatusLabel {
  switch (status) {
    case 'connecting':
      return 'Connecting';
    case 'connected':
      return 'Connected Successfully';
    case 'pending':
      return 'Synchronisation Pending';
    case 'failed':
      return 'Synchronisation Failed';
    case 'restoring':
      return 'Restoring Cloud Data';
    default:
      return 'Not Connected';
  }
}

const initialPersistedLast = readPersistedLastInfo();

let state: CloudSyncState = {
  status: 'not_connected',
  statusLabel: 'Not Connected',
  phase: 'disconnected',
  firebaseEmail: null,
  firebaseVerified: false,
  firestoreVerified: false,
  hydratedFromCloud: false,
  localRevision: 0,
  cloudRevision: initialPersistedLast.cloudRevision,
  syncedRecordCount: initialPersistedLast.syncedRecordCount,
  pendingCount: readPersistedPendingCount(),
  tableCounts: {},
  lastSyncedAt: initialPersistedLast.lastSyncedAt,
  lastCheckedAt: null,
  lastMessage: null,
  errorMessage: null,
  errorCode: null,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  environment: detectEnvironment(),
};

let isSyncInFlight = false;
let pendingMutationPush = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let activeRoleIsAdmin = false;
let redirectCheckFinished = false;
let lastVisibilitySyncAt = Date.now();

function emitState(patch: Partial<CloudSyncState>) {
  const nextStatus = patch.status ?? state.status;
  const nextPending = patch.pendingCount ?? state.pendingCount;
  if (patch.pendingCount !== undefined) {
    writePersistedPendingCount(nextPending);
  }
  state = {
    ...state,
    ...patch,
    status: nextStatus,
    statusLabel: statusToLabel(nextStatus),
    pendingCount: Math.max(0, Math.floor(nextPending)),
  };
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // ignore subscriber errors
    }
  }
}

function clearRetryTimer() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleRetrySync() {
  clearRetryTimer();
  if (!activeRoleIsAdmin || !getAuthToken() || !auth.currentUser?.emailVerified) return;
  const delays = [5000, 15000, 30000, 60000];
  const delay = delays[Math.min(retryAttempt, delays.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      scheduleRetrySync();
      return;
    }
    void syncWithFirestore('mutation');
  }, delay);
}

export function getCloudSyncState(): CloudSyncState {
  return state;
}

export function subscribeCloudSync(listener: SyncListener): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export function setCloudSyncAdminActive(isAdmin: boolean) {
  activeRoleIsAdmin = isAdmin;
  if (isAdmin && auth.currentUser?.emailVerified && getAuthToken()) {
    void syncWithFirestore('boot');
  }
}

function sanitizeRecord(row: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) {
      clean[k] = null;
    } else if (typeof v === 'number') {
      clean[k] = Number.isFinite(v) ? v : null;
    } else if (v === null || typeof v === 'string' || typeof v === 'boolean') {
      clean[k] = v;
    } else {
      try {
        clean[k] = JSON.stringify(v);
      } catch {
        clean[k] = String(v);
      }
    }
  }
  return clean;
}

function chunkTableRows(
  rows: Array<Record<string, unknown>>,
  maxRows = 50,
  maxBytes = 340000
): Array<Array<Record<string, unknown>>> {
  if (rows.length === 0) return [[]];
  const chunks: Array<Array<Record<string, unknown>>> = [];
  let current: Array<Record<string, unknown>> = [];
  let currentBytes = 2;

  for (const rawRow of rows) {
    const cleanRow = sanitizeRecord(rawRow);
    const rowBytes = JSON.stringify(cleanRow).length + 2;
    if (current.length > 0 && (current.length >= maxRows || currentBytes + rowBytes > maxBytes)) {
      chunks.push(current);
      current = [];
      currentBytes = 2;
    }
    current.push(cleanRow);
    currentBytes += rowBytes;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const raw = val === null || val === undefined ? '' : String(val).trim();
  const resolved = raw.length > 0 ? raw : fallback;
  return resolved.slice(0, maxLen);
}

function extractAuthErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return null;
}

function parseFriendlyAuthOrFirestoreError(err: unknown): { code: string | null; message: string } {
  const code = extractAuthErrorCode(err);
  const raw = err instanceof Error ? err.message : String(err);

  if (code === 'auth/popup-blocked') {
    return {
      code,
      message:
        'Your browser blocked the Google sign-in popup. Tap "Full-Page Sign-In" to sign in without popups.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code,
      message:
        'Google Sign-In popup was closed before finishing. If popups close automatically on your phone, tap "Full-Page Sign-In".',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      message: `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Open the app from its authorized Cloud Run URL.`,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message:
        'Google Sign-In provider is disabled in Firebase Console. Enable Google under Firebase Console -> Authentication -> Sign-in method.',
    };
  }
  if (code === 'auth/network-request-failed' || code === 'unavailable') {
    return {
      code: code || 'network-error',
      message:
        'Network temporarily unavailable while contacting Firebase Cloud Storage. Your changes are queued and will auto-retry when online.',
    };
  }
  if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') {
    return {
      code,
      message:
        'Browser storage or popups are restricted in this view. Open the app directly in Chrome/Safari and sign in again.',
    };
  }
  if (code === 'auth/internal-error') {
    return {
      code,
      message:
        'Google Sign-In could not complete inside this window. Tap "Full-Page Sign-In" or open the app in Chrome.',
    };
  }

  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return {
          code: 'permission-denied',
          message:
            'Signed in, but Firestore denied write access. Please sign in with the authorised school administrator Google account (pdnellagi2024@gmail.com).',
        };
      }
      return { code: code || 'firestore-error', message: parsed.error };
    }
  } catch {
    // plain message
  }

  if (raw.toLowerCase().includes('permission')) {
    return {
      code: 'permission-denied',
      message:
        'Firestore access denied. Please sign in with the authorised school administrator Google account (pdnellagi2024@gmail.com).',
    };
  }

  return { code, message: raw || 'Unable to synchronise with Google / Firebase Cloud Storage.' };
}

async function ensureAdminDoc(fbUser: User): Promise<void> {
  const ref = doc(db, 'admins', fbUser.uid);
  try {
    const snap = await getDocFromServer(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: fbUser.uid,
        email: clampString(fbUser.email, 160, 'admin@sbrpublicschool.in'),
        displayName: clampString(fbUser.displayName || fbUser.email, 120, 'School Administrator'),
        role: 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${fbUser.uid}`);
  }
}

async function readCloudMetaFromServer(): Promise<CloudMetaSnapshotInfo> {
  try {
    const metaSnap = await getDocFromServer(doc(db, 'schoolSnapshots', 'meta'));
    if (!metaSnap.exists()) {
      return {
        exists: false,
        revision: 0,
        checksum: '',
        totalRecords: 0,
        tableCounts: {},
        tableChecksums: {},
        exportedAt: null,
        syncedBy: null,
      };
    }
    const data = metaSnap.data() || {};
    const firstRecord =
      Array.isArray(data.records) && data.records.length > 0 && typeof data.records[0] === 'object'
        ? (data.records[0] as Record<string, unknown>)
        : {};
    const tableCounts =
      firstRecord.tableCounts && typeof firstRecord.tableCounts === 'object'
        ? (firstRecord.tableCounts as Record<string, number>)
        : {};
    const tableChecksums =
      firstRecord.tableChecksums && typeof firstRecord.tableChecksums === 'object'
        ? (firstRecord.tableChecksums as Record<string, string>)
        : {};
    const computedTotal =
      typeof firstRecord.totalRecords === 'number'
        ? firstRecord.totalRecords
        : Object.values(tableCounts).reduce((acc, n) => acc + Number(n || 0), 0);

    return {
      exists: true,
      revision: Math.max(0, Math.floor(Number(data.revision || 0))),
      checksum: String(data.checksum || ''),
      totalRecords: Math.max(0, Math.floor(computedTotal)),
      tableCounts,
      tableChecksums,
      exportedAt: typeof firstRecord.exportedAt === 'string' ? firstRecord.exportedAt : null,
      syncedBy: typeof firstRecord.syncedBy === 'string' ? firstRecord.syncedBy : null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'schoolSnapshots/meta');
  }
}

async function commitBatchedOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  maxOpsPerBatch = 18
): Promise<void> {
  for (let i = 0; i < ops.length; i += maxOpsPerBatch) {
    const slice = ops.slice(i, i + maxOpsPerBatch);
    const batch = writeBatch(db);
    for (const apply of slice) {
      apply(batch);
    }
    await batch.commit();
  }
}

async function pushDedicatedFeeCollections(
  exportData: ServerExportResponse,
  ownerUid: string,
  syncAccounts: boolean,
  syncPayments: boolean
): Promise<void> {
  if (!syncAccounts && !syncPayments) return;

  const studentsById = new Map<number, Record<string, unknown>>();
  for (const s of exportData.tables.students || []) {
    studentsById.set(Number(s.id), s);
  }
  const classesById = new Map<number, Record<string, unknown>>();
  for (const c of exportData.tables.classes || []) {
    classesById.set(Number(c.id), c);
  }

  // 1. Sync feeAccounts collection
  if (syncAccounts) {
    const existingAccountIds = new Set<string>();
    try {
      const accSnap = await getDocs(query(collection(db, 'feeAccounts'), limit(500)));
      accSnap.forEach((d) => existingAccountIds.add(d.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'feeAccounts');
    }

    const activeAccountIds = new Set<string>();
    const accountOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    for (const row of exportData.tables.fee_accounts || []) {
      const studentId = Math.floor(Number(row.student_id || 0));
      if (studentId <= 0) continue;
      const student = studentsById.get(studentId);
      const cls = student ? classesById.get(Number(student.class_id || 0)) : undefined;
      const academicYear = clampString(row.academic_year, 20, '2026-2027');
      const docId = `${studentId}_${academicYear.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
      activeAccountIds.add(docId);

      const statusRaw = String(row.fee_status || 'Unassigned');
      const feeStatus = ['Paid', 'Partial', 'Pending', 'Unassigned'].includes(statusRaw)
        ? statusRaw
        : 'Unassigned';

      const className = cls
        ? clampString(`${cls.name || ''}-${cls.section || ''}`, 60, 'Unassigned')
        : 'Unassigned';
      const studentCode = clampString(student?.student_code, 64, `STU-${studentId}`);
      const studentName = clampString(student?.full_name, 140, `Student #${studentId}`);

      const mutablePayload = {
        studentCode,
        studentName,
        className,
        totalAnnualFee: Math.max(0, Number(row.total_annual_fee || 0)),
        totalPaid: Math.max(0, Number(row.total_paid || 0)),
        pendingBalance: Math.max(0, Number(row.pending_balance || 0)),
        feeStatus,
        dueDate: clampString(row.due_date, 20),
        notes: clampString(row.notes, 400),
        updatedBy: clampString(row.updated_by, 120, 'School Office'),
        ownerUid,
        updatedAt: serverTimestamp(),
      };

      const ref = doc(db, 'feeAccounts', docId);
      const existsAlready = existingAccountIds.has(docId);
      accountOps.push((batch) => {
        if (existsAlready) {
          batch.update(ref, mutablePayload);
        } else {
          batch.set(ref, {
            studentId,
            academicYear,
            ...mutablePayload,
            createdAt: serverTimestamp(),
          });
        }
      });
    }

    for (const staleId of existingAccountIds) {
      if (!activeAccountIds.has(staleId)) {
        const ref = doc(db, 'feeAccounts', staleId);
        accountOps.push((batch) => batch.delete(ref));
      }
    }

    try {
      await commitBatchedOps(accountOps, 25);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'feeAccounts');
    }
  }

  // 2. Sync immutable feePayments ledger (create new only, delete removed)
  if (syncPayments) {
    const existingPaymentIds = new Set<string>();
    try {
      const paySnap = await getDocs(query(collection(db, 'feePayments'), limit(500)));
      paySnap.forEach((d) => existingPaymentIds.add(d.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'feePayments');
    }

    const activePaymentIds = new Set<string>();
    const paymentOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    for (const row of exportData.tables.fee_payments || []) {
      const transactionUid = clampString(row.transaction_uid, 64).replace(/[^a-zA-Z0-9_-]/g, '');
      if (transactionUid.length < 4) continue;
      activePaymentIds.add(transactionUid);
      if (existingPaymentIds.has(transactionUid)) {
        continue;
      }

      const paymentId = Math.floor(Number(row.id || 0));
      const studentId = Math.floor(Number(row.student_id || 0));
      const classId = Math.floor(Number(row.class_id || 1));
      const amount = Number(row.amount || 0);
      if (paymentId <= 0 || studentId <= 0 || classId <= 0 || amount <= 0) continue;

      const student = studentsById.get(studentId);
      const cls = classesById.get(classId);
      const modeRaw = String(row.payment_mode || 'Cash');
      const paymentMode = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card'].includes(modeRaw)
        ? modeRaw
        : 'Cash';

      const ref = doc(db, 'feePayments', transactionUid);
      paymentOps.push((batch) => {
        batch.set(ref, {
          paymentId,
          transactionUid,
          receiptNo: clampString(row.receipt_no, 64, `SBR-RCP-${paymentId}`),
          studentId,
          studentCode: clampString(student?.student_code, 64, `STU-${studentId}`),
          studentName: clampString(student?.full_name, 140, `Student #${studentId}`),
          classId,
          className: cls ? clampString(`${cls.name || ''}-${cls.section || ''}`, 60, 'Class') : 'Class',
          academicYear: clampString(row.academic_year, 20, '2026-2027'),
          feeCategory: clampString(row.fee_category, 80, 'Tuition Fee'),
          amount,
          paymentDate: clampString(row.payment_date, 20, new Date().toISOString().slice(0, 10)),
          paymentMode,
          referenceNo: clampString(row.reference_no, 100),
          remarks: clampString(row.remarks, 400),
          collectedBy: clampString(row.collected_by, 120, 'School Office'),
          ownerUid,
          createdAt: serverTimestamp(),
        });
      });
    }

    for (const stalePayId of existingPaymentIds) {
      if (!activePaymentIds.has(stalePayId)) {
        const ref = doc(db, 'feePayments', stalePayId);
        paymentOps.push((batch) => batch.delete(ref));
      }
    }

    try {
      await commitBatchedOps(paymentOps, 25);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'feePayments');
    }
  }
}

async function pushSnapshotToFirestore(
  fbUser: User,
  cloudMeta: CloudMetaSnapshotInfo,
  forceFullUpload = false
): Promise<{
  revision: number;
  totalRecords: number;
  tableCounts: Record<string, number>;
  updatedTablesCount: number;
}> {
  const exportData = await apiRequest<ServerExportResponse>('/api/admin/cloud-sync/export', {
    timeoutMs: 30000,
  });

  // Safety guard: never push an empty/corrupted local snapshot over cloud data
  const studentCount = Number(exportData.tableCounts?.students || 0);
  const classCount = Number(exportData.tableCounts?.classes || 0);
  if (studentCount === 0 || classCount === 0) {
    throw new Error('Local snapshot is incomplete (missing students or classes). Cloud push aborted to protect permanent cloud records.');
  }

  // Strictly monotonic revision prevents fresh container collisions
  const targetRevision = Math.max(
    1,
    Math.floor(Number(cloudMeta.revision || 0)),
    Math.floor(Number(exportData.revision || 0))
  ) + 1;

  const ownerUid = fbUser.uid;
  const existingSnapIds = new Set<string>();
  try {
    const existingDocs = await getDocs(query(collection(db, 'schoolSnapshots'), limit(500)));
    existingDocs.forEach((d) => existingSnapIds.add(d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'schoolSnapshots');
  }

  const prevChecksums = cloudMeta.tableChecksums || {};
  const hasPreviousMetaChecksums = Object.keys(prevChecksums).length > 0 && cloudMeta.exists;
  const shouldDiffTables = !forceFullUpload && hasPreviousMetaChecksums;

  const batchOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const tableCounts: Record<string, number> = {};
  const dirtyTables = new Set<string>();
  let totalChunkCount = 0;

  for (const [tableName, rows] of Object.entries(exportData.tables)) {
    const safeTable = tableName.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!safeTable) continue;
    const rowList = Array.isArray(rows) ? rows : [];
    tableCounts[safeTable] = rowList.length;

    const currentChecksum = exportData.tableChecksums?.[safeTable] || '';
    const existingChunksForTable = Array.from(existingSnapIds).filter((id) =>
      id.startsWith(`${safeTable}_`)
    );

    const isTableDirty =
      !shouldDiffTables ||
      existingChunksForTable.length === 0 ||
      prevChecksums[safeTable] !== currentChecksum;

    if (!isTableDirty) {
      totalChunkCount += existingChunksForTable.length;
      continue;
    }

    dirtyTables.add(safeTable);
    const chunks = chunkTableRows(rowList, 50, 340000);
    const totalChunks = Math.max(1, chunks.length);
    totalChunkCount += totalChunks;

    const newIdsForTable = new Set<string>();
    for (let idx = 0; idx < chunks.length; idx++) {
      const chunkRows = chunks[idx];
      const docId = `${safeTable}_${idx}`;
      newIdsForTable.add(docId);

      const ref = doc(db, 'schoolSnapshots', docId);
      const mutableFields = {
        totalChunks,
        revision: targetRevision,
        recordCount: chunkRows.length,
        records: chunkRows,
        checksum: clampString(currentChecksum || exportData.checksum, 128, 'sha256'),
        ownerUid,
        updatedAt: serverTimestamp(),
      };

      const existsAlready = existingSnapIds.has(docId);
      batchOps.push((batch) => {
        if (existsAlready) {
          batch.update(ref, mutableFields);
        } else {
          batch.set(ref, {
            tableName: safeTable,
            chunkIndex: idx,
            ...mutableFields,
            createdAt: serverTimestamp(),
          });
        }
      });
    }

    for (const staleChunkId of existingChunksForTable) {
      if (!newIdsForTable.has(staleChunkId)) {
        const ref = doc(db, 'schoolSnapshots', staleChunkId);
        batchOps.push((batch) => batch.delete(ref));
      }
    }
  }

  // Commit all dirty table chunks in fast Firestore batches (~300-600ms for single-table edits!)
  try {
    await commitBatchedOps(batchOps, 16);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'schoolSnapshots');
  }

  // Sync dedicated fee collections only when fee tables actually changed (or full sync)
  const shouldSyncFeeAccounts = !shouldDiffTables || dirtyTables.has('fee_accounts') || dirtyTables.has('students');
  const shouldSyncFeePayments = !shouldDiffTables || dirtyTables.has('fee_payments');
  await pushDedicatedFeeCollections(exportData, ownerUid, shouldSyncFeeAccounts, shouldSyncFeePayments);

  // Sync public school metadata
  const publicMetaRef = doc(db, 'publicSchoolMeta', 'config');
  try {
    const pubSnap = await getDoc(publicMetaRef);
    const pubMutable = {
      schoolName: clampString(exportData.schoolMeta?.schoolName, 160, 'SBR PUBLIC SCHOOL'),
      motto: clampString(
        exportData.schoolMeta?.motto,
        240,
        'Quality Education, Strong Values, Bright Futures.'
      ),
      revision: targetRevision,
      ownerUid,
      updatedAt: serverTimestamp(),
    };
    if (pubSnap.exists()) {
      await updateDoc(publicMetaRef, pubMutable);
    } else {
      await setDoc(publicMetaRef, {
        ...pubMutable,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicSchoolMeta/config');
  }

  // Commit authoritative schoolSnapshots/meta LAST so readers never see a half-written revision
  const metaRef = doc(db, 'schoolSnapshots', 'meta');
  const metaMutable = {
    totalChunks: Math.max(1, Math.min(500, totalChunkCount)),
    revision: targetRevision,
    recordCount: 1,
    records: [
      {
        exportedAt: exportData.exportedAt,
        chunkCount: totalChunkCount,
        syncedBy: fbUser.email || 'Administrator',
        totalRecords: exportData.totalRecords,
        tableCounts,
        tableChecksums: exportData.tableChecksums,
      },
    ],
    checksum: clampString(exportData.checksum, 128, 'sha256'),
    ownerUid,
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingSnapIds.has('meta')) {
      await updateDoc(metaRef, metaMutable);
    } else {
      await setDoc(metaRef, {
        tableName: 'meta',
        chunkIndex: 0,
        ...metaMutable,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(
      err,
      existingSnapIds.has('meta') ? OperationType.UPDATE : OperationType.CREATE,
      'schoolSnapshots/meta'
    );
  }

  // Mandatory live server readback verification: proves data is durably persisted on Firebase Firestore
  try {
    const verifySnap = await getDocFromServer(metaRef);
    if (!verifySnap.exists()) {
      throw new Error('Cloud verification readback failed: snapshot metadata document was not found on Firestore.');
    }
    const confirmedRev = Math.floor(Number(verifySnap.data()?.revision || 0));
    if (confirmedRev !== targetRevision) {
      throw new Error(
        `Cloud verification mismatch (expected rev #${targetRevision}, server returned #${confirmedRev}).`
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'schoolSnapshots/meta');
  }

  await apiRequest('/api/admin/cloud-sync/mark-synced', {
    method: 'POST',
    body: {
      revision: targetRevision,
      syncedBy: fbUser.email || 'Administrator',
    },
  });

  return {
    revision: targetRevision,
    totalRecords: exportData.totalRecords,
    tableCounts,
    updatedTablesCount: dirtyTables.size,
  };
}

async function restoreSnapshotFromFirestore(
  cloudRevision: number,
  fbUser: User
): Promise<{
  restoredStudents: number;
  restoredPayments: number;
  restoredRecords: number;
  tableCounts: Record<string, number>;
}> {
  let snapDocs;
  try {
    snapDocs = await getDocs(query(collection(db, 'schoolSnapshots'), limit(500)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'schoolSnapshots');
  }

  const chunksByTable = new Map<
    string,
    Array<{ index: number; rows: Array<Record<string, unknown>> }>
  >();
  snapDocs.forEach((docSnap) => {
    if (docSnap.id === 'meta') return;
    const data = docSnap.data();
    const tableName = String(data.tableName || '').trim();
    if (!tableName || tableName === 'meta') return;
    const chunkIndex = Number(data.chunkIndex ?? 0);
    const records = Array.isArray(data.records)
      ? (data.records as Array<Record<string, unknown>>)
      : [];
    const list = chunksByTable.get(tableName) || [];
    list.push({ index: chunkIndex, rows: records });
    chunksByTable.set(tableName, list);
  });

  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const [tableName, chunkList] of chunksByTable.entries()) {
    chunkList.sort((a, b) => a.index - b.index);
    tables[tableName] = chunkList.flatMap((c) => c.rows);
  }

  const res = await apiRequest<{
    success: boolean;
    revision: number;
    restoredStudents: number;
    restoredPayments: number;
    restoredRecords: number;
    tableCounts: Record<string, number>;
  }>('/api/admin/cloud-sync/restore', {
    method: 'POST',
    body: {
      revision: cloudRevision,
      syncedBy: fbUser.email || 'Administrator',
      tables,
    },
    timeoutMs: 45000,
  });

  window.dispatchEvent(
    new CustomEvent('sbr:cloud-restored', {
      detail: {
        revision: res.revision,
        restoredStudents: res.restoredStudents,
        restoredPayments: res.restoredPayments,
        restoredRecords: res.restoredRecords,
      },
    })
  );

  return {
    restoredStudents: res.restoredStudents,
    restoredPayments: res.restoredPayments,
    restoredRecords: res.restoredRecords || 0,
    tableCounts: res.tableCounts || {},
  };
}

export async function checkCloudConnection(): Promise<{ ok: boolean; message: string }> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    const msg = 'No Google administrator account is currently signed in.';
    emitState({
      status: 'not_connected',
      phase: 'disconnected',
      firestoreVerified: false,
      lastCheckedAt: new Date().toISOString(),
      errorMessage: null,
      lastMessage: msg,
    });
    return { ok: false, message: msg };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const msg = 'Device is currently offline. Connection will be verified automatically when internet returns.';
    emitState({
      status: state.pendingCount > 0 ? 'pending' : 'failed',
      phase: state.pendingCount > 0 ? 'pending' : 'error',
      isOnline: false,
      lastCheckedAt: new Date().toISOString(),
      errorMessage: msg,
    });
    return { ok: false, message: msg };
  }

  emitState({
    status: 'connecting',
    phase: 'connecting',
    lastMessage: 'Running live Firebase Auth & Firestore read/write health check...',
    errorMessage: null,
    errorCode: null,
  });

  try {
    // 1. Verify authorised admin write permission via live Firestore write + server readback
    await ensureAdminDoc(fbUser);
    const adminRef = doc(db, 'admins', fbUser.uid);
    await updateDoc(adminRef, {
      email: clampString(fbUser.email, 160, 'admin@sbrpublicschool.in'),
      updatedAt: serverTimestamp(),
    });
    const adminReadback = await getDocFromServer(adminRef);
    if (!adminReadback.exists()) {
      throw new Error('Firestore live readback verification failed.');
    }

    // 2. Read authoritative cloud snapshot metadata directly from Firestore server
    const cloudMeta = await readCloudMetaFromServer();
    const serverStatus = getAuthToken()
      ? await apiRequest<ServerSyncStatus>('/api/admin/cloud-sync/status')
      : null;

    const nowIso = new Date().toISOString();
    const totalRecords =
      cloudMeta.totalRecords || serverStatus?.totalRecords || state.syncedRecordCount;
    const tableCounts =
      Object.keys(cloudMeta.tableCounts).length > 0
        ? cloudMeta.tableCounts
        : serverStatus?.counts || state.tableCounts;

    // If cloud has data and current container is unhydrated, immediately restore!
    if (cloudMeta.revision > 0 && serverStatus && !serverStatus.hydratedFromCloud) {
      await syncWithFirestore('boot');
      return {
        ok: true,
        message: 'Live Firestore check passed and permanent cloud data was restored to this server.',
      };
    }

    const hasPending = state.pendingCount > 0;
    const msg = `Live Firestore read & write verified (${fbUser.email} · Rev #${cloudMeta.revision} · ${totalRecords.toLocaleString('en-IN')} records).`;
    emitState({
      status: hasPending ? 'pending' : 'connected',
      phase: hasPending ? 'pending' : 'synced',
      firebaseEmail: fbUser.email,
      firebaseVerified: fbUser.emailVerified,
      firestoreVerified: true,
      hydratedFromCloud: Boolean(serverStatus?.hydratedFromCloud ?? state.hydratedFromCloud),
      localRevision: serverStatus?.revision ?? state.localRevision,
      cloudRevision: cloudMeta.revision,
      syncedRecordCount: totalRecords,
      tableCounts,
      lastSyncedAt: cloudMeta.exportedAt || state.lastSyncedAt,
      lastCheckedAt: nowIso,
      lastMessage: msg,
      errorMessage: null,
      errorCode: null,
      isOnline: true,
    });
    return { ok: true, message: msg };
  } catch (err) {
    const parsed = parseFriendlyAuthOrFirestoreError(err);
    emitState({
      status: 'failed',
      phase: 'error',
      firestoreVerified: false,
      lastCheckedAt: new Date().toISOString(),
      errorMessage: parsed.message,
      errorCode: parsed.code,
      lastMessage: null,
    });
    return { ok: false, message: parsed.message };
  }
}

export async function syncWithFirestore(
  reason: 'boot' | 'mutation' | 'manual' = 'manual'
): Promise<void> {
  if (!activeRoleIsAdmin || !getAuthToken()) return;
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    emitState({
      status: 'not_connected',
      phase: 'disconnected',
      firebaseEmail: fbUser?.email || null,
      firebaseVerified: false,
      firestoreVerified: false,
    });
    return;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitState({
      status: 'pending',
      phase: 'pending',
      isOnline: false,
      pendingCount: Math.max(1, state.pendingCount),
      lastMessage: 'Offline — changes are saved in pending queue and will auto-sync when internet reconnects.',
      errorMessage: null,
    });
    scheduleRetrySync();
    return;
  }

  if (isSyncInFlight) {
    if (reason === 'mutation' || reason === 'manual') {
      pendingMutationPush = true;
    }
    return;
  }

  isSyncInFlight = true;
  clearRetryTimer();
  emitState({
    status:
      reason === 'mutation' || state.pendingCount > 0
        ? 'pending'
        : state.firestoreVerified
        ? 'connecting'
        : 'connecting',
    phase: 'syncing',
    firebaseEmail: fbUser.email,
    firebaseVerified: fbUser.emailVerified,
    isOnline: true,
    errorMessage: null,
    errorCode: null,
    lastMessage:
      reason === 'boot'
        ? 'Checking permanent Firebase Firestore records...'
        : 'Synchronising latest school changes to Firebase Firestore...',
  });

  try {
    // 1. Verify authorised administrator write access to Firestore
    await ensureAdminDoc(fbUser);

    // 2. Compare live server state vs authoritative Firestore server metadata
    const serverStatus = await apiRequest<ServerSyncStatus>('/api/admin/cloud-sync/status');
    const cloudMeta = await readCloudMetaFromServer();
    const localRevision = Math.floor(Number(serverStatus.revision || 0));
    const cloudRevision = cloudMeta.revision;

    // CRITICAL SAFETY RULE (PERMANENT FIX FOR DATA DISAPPEARING AFTER SERVER RESTARTS):
    // If Cloud Run restarted (hydratedFromCloud === false) and Firestore already holds saved
    // school records (cloudRevision > 0), NEVER push fresh container seed data over Firestore!
    // ALWAYS restore from Firestore first!
    const mustRestoreFromCloud =
      cloudRevision > 0 &&
      (!serverStatus.hydratedFromCloud ||
        (reason === 'boot' && cloudRevision > localRevision && state.pendingCount === 0));

    if (mustRestoreFromCloud) {
      emitState({
        status: 'restoring',
        phase: 'restoring',
        cloudRevision,
        localRevision,
        lastMessage: `Restoring permanent cloud data (Revision #${cloudRevision}) after server restart...`,
      });

      const restored = await restoreSnapshotFromFirestore(cloudRevision, fbUser);
      const nowIso = new Date().toISOString();
      retryAttempt = 0;

      writePersistedLastInfo({
        lastSyncedAt: cloudMeta.exportedAt || nowIso,
        syncedRecordCount: restored.restoredRecords,
        cloudRevision,
      });

      emitState({
        status: 'connected',
        phase: 'synced',
        firestoreVerified: true,
        hydratedFromCloud: true,
        localRevision: cloudRevision,
        cloudRevision,
        syncedRecordCount: restored.restoredRecords,
        tableCounts: restored.tableCounts,
        pendingCount: 0,
        lastSyncedAt: cloudMeta.exportedAt || nowIso,
        lastCheckedAt: nowIso,
        lastMessage: `Restored permanent cloud database (${restored.restoredStudents} students, ${restored.restoredPayments} fee receipts, ${restored.restoredRecords.toLocaleString('en-IN')} total records).`,
        errorMessage: null,
        errorCode: null,
      });
    } else if (
      reason === 'mutation' ||
      reason === 'manual' ||
      cloudRevision === 0 ||
      localRevision > cloudRevision ||
      state.pendingCount > 0
    ) {
      emitState({
        status: 'pending',
        phase: 'syncing',
        lastMessage:
          reason === 'manual'
            ? 'Verifying and syncing all school data tables to Firebase Firestore...'
            : 'Saving modified school records permanently to Firebase Firestore...',
      });

      const forceFull = reason === 'manual' || cloudRevision === 0;
      const pushed = await pushSnapshotToFirestore(fbUser, cloudMeta, forceFull);
      const nowIso = new Date().toISOString();
      retryAttempt = 0;

      writePersistedLastInfo({
        lastSyncedAt: nowIso,
        syncedRecordCount: pushed.totalRecords,
        cloudRevision: pushed.revision,
      });

      emitState({
        status: 'connected',
        phase: 'synced',
        firestoreVerified: true,
        hydratedFromCloud: true,
        localRevision: pushed.revision,
        cloudRevision: pushed.revision,
        syncedRecordCount: pushed.totalRecords,
        tableCounts: pushed.tableCounts,
        pendingCount: 0,
        lastSyncedAt: nowIso,
        lastCheckedAt: nowIso,
        lastMessage:
          pushed.updatedTablesCount > 0
            ? `Saved & verified ${pushed.totalRecords.toLocaleString('en-IN')} records (${pushed.updatedTablesCount} updated table${pushed.updatedTablesCount === 1 ? '' : 's'}) in Firebase Firestore.`
            : `Verified ${pushed.totalRecords.toLocaleString('en-IN')} records in Firebase Firestore — everything is up to date.`,
        errorMessage: null,
        errorCode: null,
      });
    } else {
      const nowIso = new Date().toISOString();
      const totalRecords = cloudMeta.totalRecords || serverStatus.totalRecords || state.syncedRecordCount;
      const tableCounts =
        Object.keys(cloudMeta.tableCounts).length > 0 ? cloudMeta.tableCounts : serverStatus.counts;

      writePersistedLastInfo({
        lastSyncedAt: cloudMeta.exportedAt || serverStatus.lastSyncedAt || nowIso,
        syncedRecordCount: totalRecords,
        cloudRevision,
      });

      emitState({
        status: 'connected',
        phase: 'synced',
        firestoreVerified: true,
        hydratedFromCloud: true,
        localRevision,
        cloudRevision,
        syncedRecordCount: totalRecords,
        tableCounts,
        pendingCount: 0,
        lastSyncedAt: cloudMeta.exportedAt || serverStatus.lastSyncedAt || nowIso,
        lastCheckedAt: nowIso,
        lastMessage: `Connected & verified (${totalRecords.toLocaleString('en-IN')} school records synced in Firebase Firestore).`,
        errorMessage: null,
        errorCode: null,
      });
    }
  } catch (err) {
    const parsed = parseFriendlyAuthOrFirestoreError(err);
    const keepPending = Math.max(state.pendingCount, reason === 'mutation' ? 1 : state.pendingCount);
    emitState({
      status: 'failed',
      phase: 'error',
      firestoreVerified: parsed.code === 'permission-denied' ? false : state.firestoreVerified,
      pendingCount: keepPending,
      errorMessage: parsed.message,
      errorCode: parsed.code,
      lastMessage: null,
    });
    if (keepPending > 0 && parsed.code !== 'permission-denied') {
      scheduleRetrySync();
    }
  } finally {
    isSyncInFlight = false;
    if (pendingMutationPush) {
      pendingMutationPush = false;
      scheduleCloudPush();
    }
  }
}

export function scheduleCloudPush(): void {
  if (!activeRoleIsAdmin || !getAuthToken()) return;
  const nextPending = state.pendingCount + 1;

  if (!auth.currentUser?.emailVerified) {
    emitState({
      status: 'not_connected',
      phase: 'disconnected',
      pendingCount: nextPending,
      lastMessage:
        'Changes saved locally on server, but Google Cloud Storage is not connected yet. Connect Google Account to back up permanently.',
    });
    return;
  }

  emitState({
    status: 'pending',
    phase: 'pending',
    pendingCount: nextPending,
    lastMessage: `Saving ${nextPending} pending change${nextPending === 1 ? '' : 's'} to Firebase Firestore...`,
    errorMessage: null,
    errorCode: null,
  });

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void syncWithFirestore('mutation');
  }, 350);
}

export function openPortalInSystemBrowser(): void {
  const url = typeof window !== 'undefined' ? window.location.href : '';
  if (!url) return;
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.openExternalUrl === 'function') {
    bridge.openExternalUrl(url);
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function connectCloudSync(
  preferredMode: 'auto' | 'popup' | 'redirect' = 'auto'
): Promise<void> {
  const env = detectEnvironment();
  emitState({
    status: 'connecting',
    phase: 'connecting',
    errorMessage: null,
    errorCode: null,
    environment: env,
    lastMessage: 'Preparing secure Google Sign-In...',
  });

  // Google explicitly blocks OAuth inside embedded Android WebViews (403 disallowed_useragent)
  if (env.isNativeAndroidWebView) {
    emitState({
      status: 'failed',
      phase: 'error',
      errorCode: 'webview-unsupported',
      errorMessage:
        'Google blocks Sign-In inside embedded WebViews for security. Tap "Open in Chrome / Custom Tab" to connect your Google Account cleanly.',
    });
    return;
  }

  await authPersistenceReady;

  // Redirect flow cannot run inside a cross-origin iframe (accounts.google.com blocks framing)
  if (preferredMode === 'redirect' && env.isInIframe) {
    emitState({
      status: 'failed',
      phase: 'error',
      errorCode: 'iframe-redirect-blocked',
      errorMessage:
        'Full-page Google redirect cannot open inside an embedded preview frame. Tap "Open in New Tab" and click Connect Google Account there.',
    });
    return;
  }

  // On standalone mobile PWA or explicit redirect mode, use same-origin redirect flow directly
  const shouldUseRedirectDirectly =
    preferredMode === 'redirect' || (preferredMode === 'auto' && env.isStandalonePwa && !env.isInIframe);

  if (shouldUseRedirectDirectly) {
    try {
      try {
        window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
      } catch {
        // ignore storage error
      }
      emitState({
        status: 'connecting',
        phase: 'connecting',
        lastMessage: 'Redirecting securely to Google Sign-In...',
      });
      await signInWithRedirect(auth, googleProvider);
      return;
    } catch (err) {
      try {
        window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      } catch {
        // ignore
      }
      const parsed = parseFriendlyAuthOrFirestoreError(err);
      emitState({
        status: 'failed',
        phase: 'error',
        errorCode: parsed.code,
        errorMessage: parsed.message,
      });
      return;
    }
  }

  // Primary flow: same-origin popup with automatic redirect fallback on mobile/popup-blocked browsers
  try {
    emitState({
      status: 'connecting',
      phase: 'connecting',
      lastMessage: 'Waiting for Google Sign-In confirmation...',
    });
    const result = await signInWithPopup(auth, googleProvider);
    const fbUser = result.user;
    emitState({
      firebaseEmail: fbUser.email,
      firebaseVerified: fbUser.emailVerified,
    });
    if (!fbUser.emailVerified) {
      emitState({
        status: 'failed',
        phase: 'error',
        errorCode: 'email-not-verified',
        errorMessage: 'Please sign in with a verified Google account to activate Cloud Storage.',
      });
      return;
    }
    await syncWithFirestore('boot');
  } catch (err) {
    const code = extractAuthErrorCode(err);

    const canFallbackToRedirect =
      !env.isInIframe &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/cancelled-popup-request');

    if (canFallbackToRedirect) {
      try {
        try {
          window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
        } catch {
          // ignore
        }
        emitState({
          status: 'connecting',
          phase: 'connecting',
          lastMessage: 'Popup blocked — switching to secure full-page Google Sign-In...',
        });
        await signInWithRedirect(auth, googleProvider);
        return;
      } catch (redirErr) {
        try {
          window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // ignore
        }
        const parsedRedir = parseFriendlyAuthOrFirestoreError(redirErr);
        emitState({
          status: 'failed',
          phase: 'error',
          errorCode: parsedRedir.code,
          errorMessage: parsedRedir.message,
        });
        return;
      }
    }

    const parsed = parseFriendlyAuthOrFirestoreError(err);
    emitState({
      status: 'failed',
      phase: 'error',
      errorCode: parsed.code,
      errorMessage: parsed.message,
    });
  }
}

export async function disconnectCloudSync(): Promise<void> {
  clearRetryTimer();
  try {
    await signOut(auth);
  } finally {
    emitState({
      status: 'not_connected',
      phase: 'disconnected',
      firebaseEmail: null,
      firebaseVerified: false,
      firestoreVerified: false,
      lastMessage:
        'Google Account disconnected on this browser. All school records remain safely stored in Firebase Firestore.',
      errorMessage: null,
      errorCode: null,
    });
  }
}

export async function downloadFullJsonBackup(): Promise<void> {
  const data = await apiRequest<ServerExportResponse>('/api/admin/cloud-sync/export', {
    timeoutMs: 45000,
  });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const datePart = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `SBR_Public_School_Full_Backup_${datePart}.json`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (link.parentNode) document.body.removeChild(link);
  }, 400);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

// Complete any pending Google OAuth redirect result on startup before settling auth state
async function initializeAuthLifecycle(): Promise<void> {
  if (typeof window === 'undefined') return;
  await authPersistenceReady;

  const wasRedirectPending = (() => {
    try {
      return window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';
    } catch {
      return false;
    }
  })();

  if (wasRedirectPending) {
    emitState({
      status: 'connecting',
      phase: 'connecting',
      lastMessage: 'Completing Google Sign-In...',
    });
  }

  try {
    const redirectResult = await getRedirectResult(auth);
    try {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    } catch {
      // ignore
    }
    if (redirectResult?.user) {
      emitState({
        status: 'connecting',
        phase: 'connecting',
        firebaseEmail: redirectResult.user.email,
        firebaseVerified: redirectResult.user.emailVerified,
        lastMessage: 'Google Sign-In verified — connecting to Firebase Firestore...',
      });
      if (activeRoleIsAdmin && getAuthToken()) {
        await syncWithFirestore('boot');
      }
    } else if (wasRedirectPending && !auth.currentUser) {
      emitState({
        status: 'failed',
        phase: 'error',
        errorCode: 'redirect-incomplete',
        errorMessage:
          'Google Sign-In redirect returned without an active session. Please try again in Chrome (ensure cookies are enabled).',
      });
    }
  } catch (err) {
    try {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    } catch {
      // ignore
    }
    const parsed = parseFriendlyAuthOrFirestoreError(err);
    emitState({
      status: 'failed',
      phase: 'error',
      errorCode: parsed.code,
      errorMessage: parsed.message,
    });
  } finally {
    redirectCheckFinished = true;
  }

  onAuthStateChanged(auth, (fbUser) => {
    if (fbUser && fbUser.emailVerified) {
      emitState({
        firebaseEmail: fbUser.email,
        firebaseVerified: true,
        status: state.firestoreVerified
          ? state.pendingCount > 0
            ? 'pending'
            : 'connected'
          : 'connecting',
      });
      if (activeRoleIsAdmin && getAuthToken()) {
        void syncWithFirestore('boot');
      }
    } else if (redirectCheckFinished) {
      emitState({
        status: state.status === 'failed' ? 'failed' : 'not_connected',
        phase: state.phase === 'error' ? 'error' : 'disconnected',
        firebaseEmail: null,
        firebaseVerified: false,
        firestoreVerified: false,
      });
    }
  });

  // Network & PWA lifecycle listeners: auto-reconnect Firebase, flush pending sync queue & detect cold Cloud Run boots
  window.addEventListener('online', () => {
    emitState({ isOnline: true });
    void reconnectFirebase().then(() => {
      if (activeRoleIsAdmin && getAuthToken() && auth.currentUser?.emailVerified) {
        void syncWithFirestore(state.pendingCount > 0 ? 'mutation' : 'boot');
      }
    });
  });

  window.addEventListener('offline', () => {
    emitState({
      isOnline: false,
      status: state.pendingCount > 0 ? 'pending' : state.status,
    });
  });

  const handleResumeLifecycle = (forceCheck = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const elapsed = Date.now() - lastVisibilitySyncAt;
    if (forceCheck || elapsed > 60 * 1000) {
      void reconnectFirebase().then(() => {
        if (!activeRoleIsAdmin || !getAuthToken() || !auth.currentUser?.emailVerified) return;
        if (state.pendingCount > 0) {
          lastVisibilitySyncAt = Date.now();
          void syncWithFirestore('mutation');
        } else if (forceCheck || elapsed > 3 * 60 * 1000) {
          // Re-verify server hydration when returning after 3+ minutes (handles Cloud Run idle restarts)
          lastVisibilitySyncAt = Date.now();
          void syncWithFirestore('boot');
        }
      });
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    handleResumeLifecycle(false);
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      handleResumeLifecycle(true);
    }
  });

  window.addEventListener('beforeunload', (event) => {
    if (activeRoleIsAdmin && (isSyncInFlight || state.pendingCount > 0)) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

if (typeof window !== 'undefined') {
  void initializeAuthLifecycle();
}
