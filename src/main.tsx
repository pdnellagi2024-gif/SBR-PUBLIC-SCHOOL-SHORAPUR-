import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

// Safely remove obsolete legacy caches (never touches IndexedDB or Firebase Firestore data)
async function cleanupLegacyAppCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    const obsoleteKeys = keys.filter(
      (key) =>
        key.includes('api-cache') ||
        key.includes('sbr-api') ||
        key.includes('sbr-app-shell-v1') ||
        key.includes('sbr-static-assets-v1')
    );
    await Promise.all(obsoleteKeys.map((key) => window.caches.delete(key)));
  } catch {
    // Non-fatal if Cache Storage is unavailable
  }
}

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    void cleanupLegacyAppCaches();

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        // Activate new SW cleanly in background WITHOUT forcing a reload loop mid-session.
        // The next natural app open will automatically run the newest bundle.
        void updateSW(false);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        let lastSwCheck = Date.now();
        // Gently check for SW updates on resume only after 30+ minutes and only when online
        document.addEventListener('visibilitychange', () => {
          if (
            document.visibilityState === 'visible' &&
            navigator.onLine &&
            Date.now() - lastSwCheck > 30 * 60 * 1000
          ) {
            lastSwCheck = Date.now();
            registration.update().catch(() => {});
          }
        });
      },
      onRegisterError(err) {
        console.warn('Service worker registration skipped:', err);
      },
    });
  } else {
    // Clear any previously registered dev service worker so stale responses are never served
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          reg.unregister().catch(() => {});
        }
      })
      .catch(() => {});
  }
}

// Recover cleanly ONCE (max once every 5 minutes) if a stale tab requests a chunk from a prior deploy.
// Time-bounded guard makes infinite reload loops impossible.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const reloadKey = 'sbr_chunk_reload_at';
  try {
    const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
    const now = Date.now();
    if (!lastReload || now - lastReload > 5 * 60 * 1000) {
      sessionStorage.setItem(reloadKey, String(now));
      window.location.reload();
    }
  } catch {
    // Do not force-reload if storage is restricted
  }
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
