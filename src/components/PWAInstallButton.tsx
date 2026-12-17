import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  MoreVertical,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { isNativeAndroidApp } from '../lib/api';
import { SchoolEmblem } from './SchoolArtwork';

interface PWAInstallButtonProps {
  variant?: 'hero' | 'sidebar' | 'footer';
}

export function PWAInstallButton({ variant = 'hero' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);
  const [copied, setCopied] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (isInstalled || isNativeAndroidApp()) return null;

  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        await install();
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowInstructions(true);
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored if clipboard permissions are restricted
    }
  };

  let buttonClassName = '';
  let label = isInstallable ? 'Install App on Phone' : 'Install on Android / Phone';

  if (variant === 'hero') {
    buttonClassName =
      'inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer';
  } else if (variant === 'sidebar') {
    label = isInstallable ? 'Install App' : 'Install on Phone';
    buttonClassName =
      'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-emerald-200 hover:bg-blue-900/80 hover:text-white transition-colors cursor-pointer';
  } else {
    label = 'Install Phone App (PWA)';
    buttonClassName =
      'inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-900 font-semibold cursor-pointer';
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        className={buttonClassName}
      >
        {variant === 'hero' ? (
          <Smartphone className="w-4 h-4 shrink-0" />
        ) : (
          <Download className="w-4 h-4 shrink-0" />
        )}
        <span>{installing ? 'Opening Install Prompt…' : label}</span>
      </button>

      {showInstructions && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowInstructions(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-blue-950 text-white px-6 py-5 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <SchoolEmblem className="w-11 h-11 shrink-0" />
                <div>
                  <h3 id="pwa-install-title" className="text-base font-bold leading-snug">
                    Install SBR School App
                  </h3>
                  <p className="text-xs text-blue-200 mt-0.5">
                    Add directly to your phone home screen — no Play Store needed
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                aria-label="Close install instructions"
                className="p-1 text-blue-200 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {isIOS ? (
                <ol className="space-y-3.5 text-sm text-slate-700">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Open this link in <strong>Safari</strong> on your iPhone or iPad.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      Tap the <strong>Share</strong> button{' '}
                      <Share className="w-4 h-4 inline text-blue-700" /> in Safari&apos;s toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      Select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-3.5 text-sm text-slate-700">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      Open the school link in a normal (non-Incognito) <strong>Google Chrome</strong>{' '}
                      tab on your Android phone
                      {isAndroid ? '' : ' (copy the link below and open it in Chrome on Android)'}.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      Tap Chrome&apos;s menu{' '}
                      <MoreVertical className="w-4 h-4 inline text-blue-700" /> in the top-right
                      corner and select <strong>Add to Home screen</strong> →{' '}
                      <strong>Install</strong> (or <strong>Create shortcut</strong>).
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      The <strong>SBR School</strong> icon will appear directly on your Android home
                      screen and open full-screen like an app.
                    </span>
                  </li>
                </ol>
              )}

              {appUrl && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                    School App Link (Share with Students &amp; Teachers)
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono text-slate-700 truncate bg-white border border-slate-200 rounded-lg px-2.5 py-2">
                      {appUrl}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="w-full py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 left-4 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold shadow-lg no-print"
    >
      <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
      <span>Offline Mode — Viewing cached school information.</span>
    </div>
  );
}
