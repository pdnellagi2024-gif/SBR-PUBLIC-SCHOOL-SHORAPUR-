import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, getStorage, ref as storageRef, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

// Use same-origin authDomain when running over HTTPS on authorized Cloud Run domains
// (proxied via Express /__/auth/* to Firebase Auth) so third-party cookie/storage partitioning
// in Chrome 115+, Safari, Android Chrome, and installed PWAs never breaks Google Sign-In.
const resolvedAuthDomain = (() => {
  if (typeof window === 'undefined') return firebaseConfig.authDomain;
  const { protocol, hostname, host } = window.location;
  const isAuthorizedCloudRunHost =
    protocol === 'https:' &&
    hostname.endsWith('.run.app') &&
    (hostname.startsWith('ais-dev-') ||
      hostname.startsWith('ais-pre-') ||
      hostname.startsWith('ais-mob-'));
  return isAuthorizedCloudRunHost ? host : firebaseConfig.authDomain;
})();

const runtimeFirebaseConfig = {
  ...firebaseConfig,
  authDomain: resolvedAuthDomain,
};

const app = getApps().length > 0 ? getApp() : initializeApp(runtimeFirebaseConfig);

// Always bind explicitly to the provisioned named Firestore database
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_RUNTIME_INFO = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId,
  authDomain: resolvedAuthDomain,
  upstreamAuthDomain: firebaseConfig.authDomain,
};

// Persist Firebase Auth session across page refreshes and app restarts
export const authPersistenceReady: Promise<void> = (async () => {
  if (typeof window === 'undefined') return;
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, indexedDBLocalPersistence);
    } catch {
      try {
        await setPersistence(auth, browserSessionPersistence);
      } catch {
        // Fallback to in-memory persistence if browser blocks all storage
      }
    }
  }
})();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let lastConnectionCheckAt = 0;
let inFlightReconnect: Promise<boolean> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Firebase reconnect timeout')), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function testFirestoreConnection(force = false): Promise<boolean> {
  if (!force && lastConnectionCheckAt > 0 && Date.now() - lastConnectionCheckAt < 60000) {
    return true;
  }
  try {
    await withTimeout(getDocFromServer(doc(db, 'publicSchoolMeta', 'config')), 8000);
    lastConnectionCheckAt = Date.now();
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore client appears offline — will reconnect automatically when online.');
      return false;
    }
    // Non-offline errors (e.g. missing doc) still prove Firestore server is reachable
    lastConnectionCheckAt = Date.now();
    return true;
  }
}

/**
 * Re-establishes Firestore network channel and refreshes expired 1-hour Firebase ID tokens
 * when the installed PWA resumes from background / Android Doze / sleep.
 */
export async function reconnectFirebase(): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  if (inFlightReconnect) return inFlightReconnect;

  inFlightReconnect = (async () => {
    try {
      await authPersistenceReady;
      await withTimeout(enableNetwork(db), 6000).catch(() => {});
      if (auth.currentUser) {
        // Firebase ID tokens expire after 1 hour; refresh proactively on PWA resume
        await withTimeout(auth.currentUser.getIdToken(true), 8000).catch(() => {});
      }
      return await testFirestoreConnection(true);
    } catch {
      return false;
    } finally {
      inFlightReconnect = null;
    }
  })();

  return inFlightReconnect;
}

/**
 * Best-effort upload of a transparent PNG signature to Firebase Storage and reference sync
 * in Firestore `digitalSignatures/{docId}` when Firebase Auth is connected.
 * Gracefully falls back when offline or when a non-Firebase-signed-in teacher saves a signature
 * (the server database & Firestore cloud snapshot still persist it permanently).
 */
export async function syncDigitalSignatureToFirebase(params: {
  ownerRole: 'teacher' | 'admin';
  ownerId: number;
  ownerCode: string;
  ownerName: string;
  signatureSlot: 'teacher' | 'coordinator' | 'headmaster';
  designation: string;
  pngDataUrl: string;
}): Promise<{ storageUrl: string; storagePath: string }> {
  const empty = { storageUrl: '', storagePath: '' };
  if (typeof window === 'undefined') return empty;
  if (!auth.currentUser || !auth.currentUser.emailVerified) return empty;

  const docId = `${params.ownerRole}_${params.ownerId}_${params.signatureSlot}`;
  const filePath = `signatures/${docId}.png`;
  let storageUrl = '';
  let storagePath = '';

  try {
    const res = await fetch(params.pngDataUrl);
    const blob = await res.blob();
    const sRef = storageRef(storage, filePath);
    await withTimeout(
      uploadBytes(sRef, blob, { contentType: 'image/png', cacheControl: 'private, max-age=3600' }),
      8000
    );
    storageUrl = await withTimeout(getDownloadURL(sRef), 6000);
    storagePath = filePath;
  } catch {
    // Storage upload is best-effort; continue to Firestore metadata sync if possible
  }

  try {
    const refDoc = doc(db, 'digitalSignatures', docId);
    const snap = await withTimeout(getDoc(refDoc), 6000);
    if (snap.exists()) {
      await withTimeout(
        updateDoc(refDoc, {
          ownerCode: params.ownerCode.slice(0, 64),
          ownerName: params.ownerName.slice(0, 140),
          designation: params.designation.slice(0, 120),
          storagePath: storagePath.slice(0, 240),
          storageUrl: storageUrl.slice(0, 800),
          ownerUid: auth.currentUser.uid,
          updatedAt: serverTimestamp(),
        }),
        6000
      );
    } else {
      await withTimeout(
        setDoc(refDoc, {
          ownerRole: params.ownerRole,
          ownerId: params.ownerId,
          ownerCode: params.ownerCode.slice(0, 64),
          ownerName: params.ownerName.slice(0, 140),
          signatureSlot: params.signatureSlot,
          designation: params.designation.slice(0, 120),
          storagePath: storagePath.slice(0, 240),
          storageUrl: storageUrl.slice(0, 800),
          ownerUid: auth.currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        6000
      );
    }
  } catch {
    // Best-effort Firestore reference sync; full table snapshot sync also backs up every signature
  }

  return { storageUrl, storagePath };
}

if (typeof window !== 'undefined') {
  void testFirestoreConnection();
}
