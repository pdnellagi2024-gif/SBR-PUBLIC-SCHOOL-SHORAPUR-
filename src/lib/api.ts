export interface SbrAndroidBridge {
  isAndroidApp?: () => boolean;
  getAppVersion?: () => string;
  getSessionToken?: () => string;
  saveSessionToken?: (token: string) => void;
  clearSessionToken?: () => void;
  downloadBase64File?: (base64Data: string, filename: string, mimeType: string) => void;
  printCurrentPage?: (jobName: string) => void;
  openExternalUrl?: (url: string) => void;
  notifyUser?: (title: string, message: string) => void;
}

declare global {
  interface Window {
    SbrAndroidBridge?: SbrAndroidBridge;
  }
}

export function getAndroidBridge(): SbrAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.SbrAndroidBridge;
  return bridge && typeof bridge.isAndroidApp === 'function' && bridge.isAndroidApp() ? bridge : null;
}

export function isNativeAndroidApp(): boolean {
  return getAndroidBridge() !== null;
}

export function triggerNativePrint(jobName = 'SBR Public School Document'): void {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.printCurrentPage === 'function') {
    bridge.printCurrentPage(jobName);
    return;
  }
  window.print();
}

// Route all window.print() calls to Android PrintManager ONLY inside the native Android app
if (typeof window !== 'undefined') {
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.printCurrentPage === 'function') {
    window.print = () => {
      bridge.printCurrentPage?.(document.title || 'SBR Public School Document');
    };
  }
}

const SESSION_STORAGE_KEY = 'sbr_portal_session_token';

// Session token store: restored from Android Keystore (native app), localStorage (installed PWA),
// or sessionStorage so closing/reopening the PWA or returning from Google OAuth preserves login.
let authToken: string | null = (() => {
  try {
    const bridge = getAndroidBridge();
    const restored = bridge?.getSessionToken?.();
    if (restored && restored.trim().length > 0) return restored.trim();
  } catch {
    // ignore bridge error
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const savedLocal = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (savedLocal && savedLocal.trim().length > 0) return savedLocal.trim();
    }
  } catch {
    // ignore storage restriction
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const saved = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (saved && saved.trim().length > 0) return saved.trim();
    }
  } catch {
    // ignore storage restriction
  }
  return null;
})();
let sessionExpiredHandler: (() => void) | null = null;
let mutationSyncHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
  const trimmed = token && token.trim().length > 0 ? token.trim() : null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (trimmed) {
        window.localStorage.setItem(SESSION_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage restriction
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (trimmed) {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, trimmed);
      } else {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage restriction
  }
  try {
    const bridge = getAndroidBridge();
    if (!bridge) return;
    if (trimmed) {
      bridge.saveSessionToken?.(trimmed);
    } else {
      bridge.clearSessionToken?.();
    }
  } catch {
    // Non-fatal if bridge unavailable
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  sessionExpiredHandler = handler;
}

export function setMutationSyncHandler(handler: (() => void) | null): void {
  mutationSyncHandler = handler;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export type ServerConnectionStatus = 'ready' | 'waking' | 'offline' | 'unreachable';

export interface ServerConnectionState {
  status: ServerConnectionStatus;
  attempt: number;
  maxAttempts: number;
  message: string | null;
  lastHealthyAt: number | null;
}

type ConnectionListener = (state: ServerConnectionState) => void;

const connectionListeners = new Set<ConnectionListener>();
let connectionState: ServerConnectionState = {
  status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'ready',
  attempt: 0,
  maxAttempts: 5,
  message: null,
  lastHealthyAt: null,
};

function emitConnectionState(patch: Partial<ServerConnectionState>): void {
  const next: ServerConnectionState = { ...connectionState, ...patch };
  if (
    next.status === connectionState.status &&
    next.attempt === connectionState.attempt &&
    next.maxAttempts === connectionState.maxAttempts &&
    next.message === connectionState.message &&
    next.lastHealthyAt === connectionState.lastHealthyAt
  ) {
    return;
  }
  connectionState = next;
  for (const listener of connectionListeners) {
    try {
      listener(connectionState);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getServerConnectionState(): ServerConnectionState {
  return connectionState;
}

export function subscribeServerConnectionState(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  listener(connectionState);
  return () => {
    connectionListeners.delete(listener);
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504 || status === 520 || status === 522 || status === 524;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs = 15000,
  options: { expectJson?: boolean } = {}
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const maxAttempts = isRead ? 5 : 2;
  const backoffDelays = isRead ? [1500, 3000, 5000, 7000] : [2000];

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitConnectionState({
      status: 'offline',
      attempt: 0,
      maxAttempts,
      message: 'You are currently offline. Reconnecting automatically when internet returns.',
    });
    throw new ApiError(
      'You are currently offline. Please check your internet connection and tap Retry.',
      0
    );
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(url, init, timeoutMs);
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const isUnexpectedHtmlOnApi =
        Boolean(options.expectJson) &&
        (contentType.includes('text/html') || (!contentType.includes('application/json') && res.status === 200));

      // Cloud Run / proxy cold-start gateways may temporarily return 502/503/504 or an HTML wake/interstitial page
      if ((isRetryableStatus(res.status) || isUnexpectedHtmlOnApi) && attempt < maxAttempts) {
        emitConnectionState({
          status: 'waking',
          attempt,
          maxAttempts,
          message:
            attempt === 1
              ? 'Reconnecting to the SBR Public School server...'
              : `School server is waking up after inactivity (attempt ${attempt + 1} of ${maxAttempts})...`,
        });
        await new Promise((resolve) => setTimeout(resolve, backoffDelays[attempt - 1] || 3000));
        continue;
      }

      if (isUnexpectedHtmlOnApi) {
        emitConnectionState({
          status: 'unreachable',
          attempt,
          maxAttempts,
          message:
            'The school server did not finish waking up yet. Please tap Retry in a few seconds.',
        });
        throw new ApiError(
          'The school server is waking up after inactivity. Please tap Retry in a few seconds.',
          503
        );
      }

      if (isRetryableStatus(res.status)) {
        emitConnectionState({
          status: 'unreachable',
          attempt,
          maxAttempts,
          message: 'The school server is temporarily waking up. Please tap Retry in a moment.',
        });
      } else {
        emitConnectionState({
          status: 'ready',
          attempt: 0,
          maxAttempts,
          message: null,
          lastHealthyAt: Date.now(),
        });
      }

      return res;
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        emitConnectionState({
          status: 'offline',
          attempt,
          maxAttempts,
          message: 'Internet connection lost. Reconnecting automatically when online.',
        });
        throw new ApiError(
          'Internet connection lost. Please check your connection and tap Retry.',
          0
        );
      }
      if (attempt < maxAttempts && isRead) {
        emitConnectionState({
          status: 'waking',
          attempt,
          maxAttempts,
          message:
            attempt === 1
              ? 'Reconnecting to the SBR Public School server...'
              : `Waking up the school server (attempt ${attempt + 1} of ${maxAttempts})...`,
        });
        await new Promise((resolve) => setTimeout(resolve, backoffDelays[attempt - 1] || 3000));
        continue;
      }
      emitConnectionState({
        status: 'unreachable',
        attempt,
        maxAttempts,
        message: isTimeout
          ? 'The school server took too long to wake up. Please tap Retry.'
          : 'Unable to reach the school server right now. Please tap Retry.',
      });
      if (isTimeout) {
        throw new ApiError(
          'The school server took too long to respond while starting up. Please tap Retry in a moment.',
          504
        );
      }
      throw new ApiError(
        'Unable to connect to the school server. Please check your internet connection and tap Retry.',
        0
      );
    }
  }

  emitConnectionState({
    status: 'unreachable',
    attempt: maxAttempts,
    maxAttempts,
    message: 'The school server is temporarily waking up. Please wait a few seconds and tap Retry.',
  });
  throw new ApiError(
    'The school server is temporarily waking up. Please wait a few seconds and try again.',
    503
  );
}

let inFlightWakePromise: Promise<boolean> | null = null;

export async function wakeAndVerifyServer(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitConnectionState({
      status: 'offline',
      attempt: 0,
      maxAttempts: 5,
      message: 'You are currently offline.',
    });
    return false;
  }
  if (inFlightWakePromise) {
    return inFlightWakePromise;
  }
  inFlightWakePromise = (async () => {
    try {
      const res = await fetchWithRetry(
        `/api/health?t=${Date.now()}`,
        {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        },
        12000,
        { expectJson: true }
      );
      if (!res.ok) return false;
      const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      return Boolean(body?.ok);
    } catch {
      return false;
    } finally {
      inFlightWakePromise = null;
    }
  })();
  return inFlightWakePromise;
}

const CACHED_HOME_STORAGE_KEY = 'sbr_cached_public_home_v1';

export function readCachedPublicHome<T>(): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHED_HOME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (!parsed || !parsed.data || typeof parsed.savedAt !== 'number') return null;
    // Accept cached fallback up to 24 hours old while fresh live fetch loads in background
    if (Date.now() - parsed.savedAt > 24 * 60 * 60 * 1000) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCachedPublicHome(data: unknown): void {
  if (typeof window === 'undefined' || !data) return;
  try {
    window.localStorage.setItem(
      CACHED_HOME_STORAGE_KEY,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // ignore storage quota errors
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    formData?: FormData;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  let fetchBody: BodyInit | undefined;
  if (options.formData) {
    fetchBody = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const method = options.method || 'GET';
  const response = await fetchWithRetry(
    path,
    {
      method,
      headers,
      body: fetchBody,
      cache: 'no-store',
    },
    options.timeoutMs ?? 15000,
    { expectJson: path.startsWith('/api/') }
  );

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    // Only clear stored session token on a genuine JSON 401 from our backend (never on 5xx/proxy/HTML)
    if (response.status === 401 && isJson && authToken && !path.startsWith('/api/auth/')) {
      setAuthToken(null);
      sessionExpiredHandler?.();
    }
    if (isRetryableStatus(response.status)) {
      throw new ApiError(
        'The school server is temporarily waking up. Please wait a few seconds and try again.',
        response.status
      );
    }
    const msg =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(msg, response.status);
  }

  if (path.startsWith('/api/') && !isJson && response.status !== 204) {
    throw new ApiError(
      'Received an unexpected response while the server was waking up. Please tap Retry.',
      503
    );
  }

  if (
    (method === 'POST' || method === 'PUT' || method === 'DELETE') &&
    !path.startsWith('/api/auth/') &&
    !path.startsWith('/api/admin/cloud-sync/')
  ) {
    mutationSyncHandler?.();
  }

  return data as T;
}

function sanitizeDownloadFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned || 'SBR_Document.pdf';
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const response = await fetchWithRetry(url, { headers }, 45000);
  if (!response.ok) {
    if (response.status === 401 && authToken) {
      setAuthToken(null);
      sessionExpiredHandler?.();
    }
    let message = 'Unable to download file.';
    try {
      const errJson = await response.json();
      if (errJson?.error) message = errJson.error;
    } catch {
      if (response.status === 503 || response.status === 504) {
        message = 'The school server is temporarily waking up. Please try again in a few seconds.';
      }
    }
    throw new ApiError(message, response.status);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json') || contentType.includes('text/html')) {
    throw new ApiError('Server did not return a valid PDF document. Please sign in and try again.', 500);
  }

  const blob = await response.blob();
  if (!blob || blob.size === 0) {
    throw new ApiError('Generated document was empty. Please try again.', 500);
  }

  const resolvedMime =
    contentType.includes('application/pdf') || fallbackFilename.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : blob.type || contentType || 'application/octet-stream';

  const pdfBlob =
    resolvedMime === 'application/pdf'
      ? new Blob([blob], { type: 'application/pdf' })
      : blob;

  const safeFilename = sanitizeDownloadFilename(fallbackFilename);
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.downloadBase64File === 'function') {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Unable to encode document for Android download.'));
        }
      };
      reader.onerror = () => reject(new Error('Unable to read document for Android download.'));
      reader.readAsDataURL(pdfBlob);
    });
    bridge.downloadBase64File(base64Data, safeFilename, resolvedMime);
    return;
  }

  const objectUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = safeFilename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (link.parentNode) {
      document.body.removeChild(link);
    }
  }, 500);
  // Keep Blob URL alive for 30s so Android Chrome download manager completes cleanly
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
}

export async function downloadAndroidProjectZip(): Promise<void> {
  const url = `/api/download/android-project.zip?v=${Date.now()}`;
  const response = await fetchWithRetry(
    url,
    {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/zip, application/octet-stream',
      },
    },
    60000
  );

  if (!response.ok) {
    throw new ApiError(
      `Unable to download Android project archive (status ${response.status}). Please try again.`,
      response.status
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new ApiError(
      'The server returned a web page instead of the ZIP archive. Please open the app directly in Chrome and try again.',
      500
    );
  }

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isValidZipHeader =
    bytes.length > 1000 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  if (!isValidZipHeader) {
    throw new ApiError(
      'Downloaded file failed ZIP verification. Please refresh the page and try again.',
      500
    );
  }

  const filename = 'SBR_Public_School_Android_Project.zip';
  const zipBlob = new Blob([buffer], { type: 'application/zip' });
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.downloadBase64File === 'function') {
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Unable to encode ZIP file.'));
      };
      reader.onerror = () => reject(new Error('Unable to read ZIP file.'));
      reader.readAsDataURL(zipBlob);
    });
    bridge.downloadBase64File(base64Data, filename, 'application/zip');
    return;
  }

  const objectUrl = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (link.parentNode) {
      document.body.removeChild(link);
    }
  }, 500);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}

export function buildPdfUrl(
  reportType: string,
  params: Record<string, string | number | boolean | null | undefined> = {}
): string {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      query.set(k, String(v));
    }
  }
  const qs = query.toString();
  return qs ? `/api/reports/pdf/${reportType}?${qs}` : `/api/reports/pdf/${reportType}`;
}

export function buildLeavePdfUrl(
  docType: string,
  params: Record<string, string | number | boolean | null | undefined> = {}
): string {
  return buildPdfUrl(`staff-leave/${docType}`, params);
}

export function buildHallTicketPdfUrl(hallTicketId: number): string {
  return `/api/reports/pdf/hall-ticket/${hallTicketId}`;
}

export function buildBatchHallTicketsPdfUrl(
  params: Record<string, string | number | boolean | null | undefined> = {}
): string {
  return buildPdfUrl('hall-tickets/batch', params);
}

export function buildFeeReceiptPdfUrl(paymentId: number): string {
  return `/api/reports/pdf/fee-receipt/${paymentId}`;
}
