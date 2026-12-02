import React, { useEffect, useState } from 'react';
import {
  CloudOff,
  Download,
  RefreshCw,
  Share,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useOfflineSync } from '../context/OfflineSyncContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  const isIos =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as any).MSStream;

  useEffect(() => {
    const checkInstalled = () => {
      if (
        window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as any).standalone === true
      ) {
        setIsInstalled(true);
      }
    };
    checkInstalled();

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md">
        <Smartphone className="w-3.5 h-3.5" />
        <span>Installed App</span>
      </span>
    );
  }

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const result = await deferredPrompt.userChoice;
      if (result.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } else if (isIos) {
      setShowIosGuide(true);
    } else {
      setShowIosGuide(true);
    }
  };

  if (compact && !deferredPrompt && !isIos) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 bg-white text-[#0F1E36] hover:bg-slate-50 rounded-md cursor-pointer"
        title="Install ASETRA as an app"
      >
        <Download className="w-3.5 h-3.5 text-teal-600" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showIosGuide && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F1E36]">Install ASETRA on Device</h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIos ? (
              <div className="text-xs text-slate-600 space-y-2">
                <p>To install ASETRA on iOS Safari:</p>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>
                    Tap the <span className="inline-flex items-center font-semibold"><Share className="w-3 h-3 mx-1" />Share</span> button in Safari.
                  </li>
                  <li>Scroll down and tap <span className="font-semibold">Add to Home Screen</span>.</li>
                  <li>Tap <span className="font-semibold">Add</span> to launch ASETRA standalone.</li>
                </ol>
              </div>
            ) : (
              <div className="text-xs text-slate-600 space-y-2">
                <p>
                  To install ASETRA on desktop or Android, use your browser menu and select{' '}
                  <span className="font-semibold">Install ASETRA</span> or{' '}
                  <span className="font-semibold">Add to Home Screen</span>.
                </p>
              </div>
            )}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="px-3.5 py-1.5 text-xs font-semibold bg-[#0F1E36] text-white rounded-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineStatusChip: React.FC<{ onClick?: () => void }> = ({ onClick }) => {
  const { isOnline, pendingCount, conflictCount, failedCount, isSyncing } = useOfflineSync();
  const totalAttention = pendingCount + conflictCount + failedCount;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
        !isOnline
          ? 'bg-amber-50 border-amber-300 text-amber-900'
          : conflictCount > 0 || failedCount > 0
          ? 'bg-red-50 border-red-200 text-red-800'
          : pendingCount > 0
          ? 'bg-sky-50 border-sky-200 text-sky-800'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
      }`}
      title="Open Offline & Sync Center"
    >
      {isOnline ? (
        isSyncing ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Wifi className="w-3.5 h-3.5" />
        )
      ) : (
        <CloudOff className="w-3.5 h-3.5" />
      )}
      <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline'}</span>
      {totalAttention > 0 && (
        <span className="px-1.5 py-0.5 rounded bg-white/80 font-mono font-bold text-[10px]">
          {totalAttention} queued
        </span>
      )}
    </button>
  );
};

export const ServiceWorkerUpdateBanner: React.FC = () => {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div className="bg-[#0F1E36] text-white px-4 py-2 text-xs flex items-center justify-between gap-3 no-print">
      <span>A newer version of ASETRA is available.</span>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => updateServiceWorker(true)}
          className="px-2.5 py-1 bg-teal-600 hover:bg-teal-500 rounded font-semibold cursor-pointer"
        >
          Reload to Update
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="p-1 text-slate-300 hover:text-white cursor-pointer"
          aria-label="Dismiss update notification"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
