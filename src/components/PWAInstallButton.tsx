import React, { useEffect, useState } from 'react';
import {
  CloudOff,
  Download,
  MoreVertical,
  RefreshCw,
  Share,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useOfflineSync } from '../context/OfflineSyncContext';
import { ResponsiveModal } from './MobilePrimitives';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) && !(window as unknown as { MSStream?: unknown }).MSStream;
  const isFirefox = /Firefox\//i.test(ua);
  const isAndroid = /Android/i.test(ua);

  useEffect(() => {
    const checkInstalled = () => {
      if (
        window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true
      ) {
        setIsInstalled(true);
      }
    };
    checkInstalled();

    const mql = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) setIsInstalled(true);
    };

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
    mql.addEventListener?.('change', handleDisplayChange);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
      mql.removeEventListener?.('change', handleDisplayChange);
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
      return;
    }
    setShowGuide(true);
  };

  if (compact && !deferredPrompt && !isIos && !isFirefox) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 bg-white text-[#0F1E36] hover:bg-slate-50 rounded-md cursor-pointer"
        title="Install ASETRA on phone or desktop"
      >
        <Download className="w-3.5 h-3.5 text-teal-600" />
        <span className="hidden sm:inline">Install App</span>
      </button>

      {showGuide && (
        <ResponsiveModal
          onClose={() => setShowGuide(false)}
          title="Install ASETRA on Your Device"
          maxWidthClass="sm:max-w-md"
        >
          <div className="space-y-4 text-xs text-slate-600 leading-relaxed">
            {isIos ? (
              <div className="space-y-2.5">
                <p className="font-semibold text-[#0F1E36]">iPhone & iPad (Safari)</p>
                <ol className="list-decimal pl-4 space-y-2">
                  <li>
                    Tap the{' '}
                    <span className="inline-flex items-center font-semibold text-[#0F1E36]">
                      <Share className="w-3.5 h-3.5 mx-1 text-teal-700" />
                      Share
                    </span>{' '}
                    button in Safari’s bottom or top toolbar.
                  </li>
                  <li>
                    Scroll down the share sheet and tap{' '}
                    <span className="font-semibold text-[#0F1E36]">Add to Home Screen</span>.
                  </li>
                  <li>
                    Tap <span className="font-semibold text-[#0F1E36]">Add</span> to launch ASETRA full-screen from your Home Screen.
                  </li>
                </ol>
              </div>
            ) : isFirefox && isAndroid ? (
              <div className="space-y-2.5">
                <p className="font-semibold text-[#0F1E36]">Firefox on Android</p>
                <ol className="list-decimal pl-4 space-y-2">
                  <li>
                    Tap the{' '}
                    <span className="inline-flex items-center font-semibold text-[#0F1E36]">
                      <MoreVertical className="w-3.5 h-3.5 mx-0.5 text-teal-700" />
                      Menu
                    </span>{' '}
                    icon in Firefox’s address toolbar.
                  </li>
                  <li>
                    Select <span className="font-semibold text-[#0F1E36]">Install</span> or{' '}
                    <span className="font-semibold text-[#0F1E36]">Add app to Home screen</span>.
                  </li>
                  <li>
                    Confirm <span className="font-semibold text-[#0F1E36]">Add</span> to install ASETRA on your device.
                  </li>
                </ol>
              </div>
            ) : isFirefox ? (
              <div className="space-y-2.5">
                <p className="font-semibold text-[#0F1E36]">Firefox Desktop</p>
                <p>
                  Desktop Firefox does not provide a built-in standalone app installer by default. For full desktop app installation with shortcuts and offline window controls, open ASETRA in <span className="font-semibold text-[#0F1E36]">Chrome</span> or <span className="font-semibold text-[#0F1E36]">Microsoft Edge</span> and choose <span className="font-semibold text-[#0F1E36]">Install ASETRA</span> from the address bar.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="font-semibold text-[#0F1E36]">Chrome, Edge & Android</p>
                <ol className="list-decimal pl-4 space-y-2">
                  <li>
                    Open your browser’s address bar install icon or menu (<MoreVertical className="inline w-3.5 h-3.5" />).
                  </li>
                  <li>
                    Select <span className="font-semibold text-[#0F1E36]">Install ASETRA</span> or{' '}
                    <span className="font-semibold text-[#0F1E36]">Add to Home Screen</span>.
                  </li>
                </ol>
              </div>
            )}

            <div className="pt-2 flex justify-end border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold bg-[#0F1E36] text-white rounded-md cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </ResponsiveModal>
      )}
    </>
  );
};

export const OfflineStatusChip: React.FC<{ onClick?: () => void }> = ({ onClick }) => {
  const { isOnline, pendingCount, conflictCount, failedCount, isSyncing, syncProgress } =
    useOfflineSync();
  const totalAttention = pendingCount + conflictCount + failedCount;

  const statusLabel = !isOnline
    ? 'Offline Mode'
    : isSyncing
    ? syncProgress
      ? `Syncing ${syncProgress.current}/${syncProgress.total}`
      : 'Syncing'
    : conflictCount > 0
    ? 'Conflict'
    : 'Online';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
        !isOnline
          ? 'bg-amber-50 border-amber-300 text-amber-900'
          : conflictCount > 0 || failedCount > 0
          ? 'bg-red-50 border-red-200 text-red-800'
          : isSyncing || pendingCount > 0
          ? 'bg-sky-50 border-sky-200 text-sky-800'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
      }`}
      title="Open Offline & Sync Center"
    >
      {isSyncing ? (
        <RefreshCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
      ) : isOnline ? (
        <Wifi className="w-3.5 h-3.5" />
      ) : (
        <CloudOff className="w-3.5 h-3.5" />
      )}
      <span className="hidden sm:inline">{statusLabel}</span>
      {totalAttention > 0 && (
        <span className="px-1.5 py-0.5 rounded bg-white/80 font-mono font-bold text-[10px]">
          {totalAttention} queued
        </span>
      )}
    </button>
  );
};

export const OfflineConnectivityBanner: React.FC<{
  onOpenSyncCenter: () => void;
}> = ({ onOpenSyncCenter }) => {
  const {
    isOnline,
    isSyncing,
    syncProgress,
    pendingCount,
    failedCount,
    conflictCount,
    unsyncedTotal,
    lastSyncedAt,
    syncNow,
  } = useOfflineSync();

  // Always show when offline, syncing, or attention needed; otherwise keep subtle if synced info exists
  const showBanner = !isOnline || isSyncing || unsyncedTotal > 0;
  if (!showBanner) return null;

  const lastSyncedLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Never synced';

  const toneClass = !isOnline
    ? 'bg-amber-50 border-b border-amber-200 text-amber-950'
    : conflictCount > 0
    ? 'bg-red-50 border-b border-red-200 text-red-900'
    : failedCount > 0
    ? 'bg-amber-50 border-b border-amber-200 text-amber-950'
    : 'bg-sky-50 border-b border-sky-200 text-sky-950';

  const statusText = !isOnline
    ? 'Offline Mode — Changes saved locally as drafts (not official until synced).'
    : isSyncing
    ? `Syncing offline operations${syncProgress ? ` (${syncProgress.current} of ${syncProgress.total})` : '…'}`
    : conflictCount > 0
    ? `${conflictCount} sync conflict(s) require manual review.`
    : failedCount > 0
    ? `${failedCount} queued operation(s) failed and need retry.`
    : `${pendingCount} pending offline operation(s) ready to synchronise.`;

  return (
    <div
      role="status"
      className={`px-3 sm:px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2 no-print ${toneClass}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isSyncing ? (
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
        ) : !isOnline ? (
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Wifi className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="font-medium truncate">{statusText}</span>
        <span className="hidden md:inline text-[11px] opacity-80">
          · Last synced: {lastSyncedLabel}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isOnline && (pendingCount > 0 || failedCount > 0) && !isSyncing && (
          <button
            type="button"
            onClick={() => void syncNow()}
            className="min-h-[36px] px-2.5 py-1 text-[11px] font-semibold rounded bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
          >
            Sync Now
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSyncCenter}
          className="min-h-[36px] px-2.5 py-1 text-[11px] font-semibold rounded border border-current/25 bg-white/70 hover:bg-white cursor-pointer"
        >
          {conflictCount > 0 ? 'Resolve Conflicts' : 'Sync Center'}
        </button>
      </div>
    </div>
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
          className="min-h-[44px] sm:min-h-0 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 rounded font-semibold cursor-pointer"
        >
          Reload to Update
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-1 text-slate-300 hover:text-white cursor-pointer"
          aria-label="Dismiss update notification"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
