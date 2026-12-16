import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { apiRequest } from '../lib/api';
import {
  blobToDataUrl,
  clearAllOfflineData,
  dataUrlToBlob,
  enqueueOfflineOperation,
  listOfflineQueue,
  loadOfflineBundle,
  loadOfflinePhotoBlob,
  loadOfflineSyncMeta,
  makeOfflinePhotoBlobKey,
  makeOfflineScopeKey,
  removeOfflinePhotoBlob,
  removeQueuedOperation,
  saveOfflineBundle,
  saveOfflinePhotoBlob,
  saveOfflineSyncMeta,
  updateQueuedOperation,
} from '../lib/offlineDb';
import type { QueuedOfflineOperation } from '../lib/offlineDb';
import type {
  OfflineBundlePayload,
  OfflineOperationType,
  OfflineSyncResultItem,
} from '../types/client';

export type ConflictResolutionChoice =
  | 'keep_server'
  | 'apply_mine'
  | 'merge_notes'
  | 'discard'
  | 'retry_latest';

export interface OfflineSyncProgress {
  current: number;
  total: number;
}

interface OfflineSyncContextValue {
  isOnline: boolean;
  isServerReachable: boolean;
  bundle: OfflineBundlePayload | null;
  queue: QueuedOfflineOperation[];
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  unsyncedTotal: number;
  isSyncing: boolean;
  syncProgress: OfflineSyncProgress | null;
  isDownloadingBundle: boolean;
  lastSyncedAt: string | null;
  lastSyncSummary: string | null;
  syncError: string | null;
  checkConnectivity: () => Promise<boolean>;
  downloadBundle: () => Promise<void>;
  enqueueAction: (input: {
    operationType: OfflineOperationType;
    payload: Record<string, unknown>;
    clientBaseUpdatedAt?: string;
  }) => Promise<QueuedOfflineOperation>;
  syncNow: () => Promise<void>;
  retryOperation: (operationId: string) => Promise<void>;
  resolveConflict: (
    operationId: string,
    resolution: ConflictResolutionChoice,
    mergedPayload?: Record<string, unknown>
  ) => Promise<void>;
  discardOperation: (operationId: string) => Promise<void>;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

function makeOperationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `op-${crypto.randomUUID()}`;
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function probeServerConnectivity(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (typeof fetch === 'undefined') {
    return true;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 4500)
      : null;
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }
}

export const OfflineSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authUser, activeOrg, getToken } = useAuth();
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isServerReachable, setIsServerReachable] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const isOnline = browserOnline && isServerReachable;

  const [bundle, setBundle] = useState<OfflineBundlePayload | null>(null);
  const [queue, setQueue] = useState<QueuedOfflineOperation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<OfflineSyncProgress | null>(null);
  const [isDownloadingBundle, setIsDownloadingBundle] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncSummary, setLastSyncSummary] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const syncingRef = useRef(false);
  const retryAttemptsRef = useRef(0);
  const backoffTimerRef = useRef<number | null>(null);

  const checkConnectivity = useCallback(async () => {
    const navOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setBrowserOnline(navOnline);
    if (!navOnline) {
      setIsServerReachable(false);
      return false;
    }
    const reachable = await probeServerConnectivity();
    setIsServerReachable(reachable);
    return reachable;
  }, []);

  const reloadLocalCache = useCallback(async () => {
    if (!authUser || !activeOrg) {
      setBundle(null);
      setQueue([]);
      setLastSyncedAt(null);
      return;
    }
    try {
      const [storedBundle, storedQueue, meta] = await Promise.all([
        loadOfflineBundle(authUser.id, activeOrg.organisation.id),
        listOfflineQueue(authUser.id, activeOrg.organisation.id),
        loadOfflineSyncMeta(authUser.id, activeOrg.organisation.id),
      ]);
      setBundle(storedBundle);
      setQueue(storedQueue);
      setLastSyncedAt(meta?.lastSyncedAt ?? storedBundle?.syncedAt ?? null);
      if (meta?.lastSummary) {
        setLastSyncSummary((prev) => prev ?? meta.lastSummary);
      }
    } catch {
      // Ignore restricted IndexedDB storage errors
    }
  }, [authUser, activeOrg]);

  // Clear IndexedDB only when user signs out; keep organisation scopes isolated when switching orgs
  useEffect(() => {
    if (!authUser) {
      clearAllOfflineData().catch(() => {});
      setBundle(null);
      setQueue([]);
      setLastSyncedAt(null);
      setLastSyncSummary(null);
      setSyncError(null);
      return;
    }
    reloadLocalCache();
  }, [authUser, activeOrg, reloadLocalCache]);

  const downloadBundle = useCallback(async () => {
    if (!authUser || !activeOrg) return;
    const reachable = await checkConnectivity();
    if (!reachable) {
      setSyncError('Cannot refresh offline cache while offline or server is unreachable.');
      return;
    }
    setIsDownloadingBundle(true);
    setSyncError(null);
    try {
      const token = await getToken();
      const data = await apiRequest<OfflineBundlePayload>('/api/offline/bundle', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      await saveOfflineBundle(authUser.id, activeOrg.organisation.id, data);
      setBundle(data);
      const nextSyncedAt = data.syncedAt || new Date().toISOString();
      setLastSyncedAt((prev) => prev ?? nextSyncedAt);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : null;
      setSyncError(msg || 'Failed to cache organisation records for offline access.');
    } finally {
      setIsDownloadingBundle(false);
    }
  }, [authUser, activeOrg, getToken, checkConnectivity]);

  // Initial background bundle warm-up when online and authenticated
  useEffect(() => {
    if (!authUser || !activeOrg || !isOnline) return;
    let active = true;
    loadOfflineBundle(authUser.id, activeOrg.organisation.id)
      .then((existing) => {
        if (!active) return;
        if (!existing) {
          void downloadBundle();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authUser, activeOrg, isOnline, downloadBundle]);

  const hydratePayloadForSync = useCallback(async (op: QueuedOfflineOperation) => {
    const payloadCopy = { ...op.payload };
    if (op.photoBlobKey && (!payloadCopy.photoUrl || payloadCopy.photoUrl === '')) {
      const blobRecord = await loadOfflinePhotoBlob(op.photoBlobKey);
      if (blobRecord?.blob) {
        payloadCopy.photoUrl = await blobToDataUrl(blobRecord.blob);
      }
    }
    const resolutionFlag =
      typeof payloadCopy.__conflictResolution === 'string'
        ? (payloadCopy.__conflictResolution as 'apply_mine' | 'merge_notes')
        : undefined;
    if ('__conflictResolution' in payloadCopy) {
      delete payloadCopy.__conflictResolution;
    }
    return { payloadCopy, conflictResolution: resolutionFlag };
  }, []);

  const syncOperationsList = useCallback(
    async (eligible: QueuedOfflineOperation[]) => {
      if (!authUser || !activeOrg || syncingRef.current) return;
      const reachable = await checkConnectivity();
      if (!reachable) {
        setSyncError('Device is offline. Pending actions remain safely queued locally.');
        return;
      }

      if (eligible.length === 0) {
        await downloadBundle();
        return;
      }

      syncingRef.current = true;
      setIsSyncing(true);
      setSyncProgress({ current: 0, total: eligible.length });
      setSyncError(null);

      let applied = 0;
      let duplicates = 0;
      let conflicts = 0;
      let rejected = 0;

      try {
        // Process strictly in FIFO order, requesting a fresh token on each sync run
        for (let i = 0; i < eligible.length; i += 1) {
          const op = eligible[i];
          setSyncProgress({ current: i + 1, total: eligible.length });

          const token = await getToken();
          const { payloadCopy, conflictResolution } = await hydratePayloadForSync(op);

          const response = await apiRequest<{
            syncedAt: string;
            results: OfflineSyncResultItem[];
          }>('/api/offline/sync', {
            method: 'POST',
            token,
            organisationId: activeOrg.organisation.id,
            body: {
              operations: [
                {
                  operationId: op.operationId,
                  operationType: op.operationType,
                  clientBaseUpdatedAt: op.clientBaseUpdatedAt,
                  conflictResolution,
                  createdAt: op.createdAt,
                  payload: payloadCopy,
                },
              ],
            },
          });

          const res = response.results[0];
          if (!res) continue;

          if (res.status === 'applied' || res.status === 'duplicate') {
            if (res.status === 'applied') applied += 1;
            else duplicates += 1;
            if (op.photoBlobKey) {
              await removeOfflinePhotoBlob(op.photoBlobKey).catch(() => {});
            }
            await removeQueuedOperation(res.operationId);
          } else if (res.status === 'conflict') {
            conflicts += 1;
            await updateQueuedOperation({
              ...op,
              status: 'conflict',
              attempts: op.attempts + 1,
              lastAttemptAt: new Date().toISOString(),
              errorMessage: res.message,
              serverRecord: res.serverRecord,
            });
          } else {
            rejected += 1;
            await updateQueuedOperation({
              ...op,
              status: 'failed',
              attempts: op.attempts + 1,
              lastAttemptAt: new Date().toISOString(),
              errorMessage: res.message,
            });
          }
        }

        const nowIso = new Date().toISOString();
        const summary = `Sync complete: ${applied} applied${duplicates ? `, ${duplicates} deduplicated` : ''}${conflicts ? `, ${conflicts} conflict(s)` : ''}${rejected ? `, ${rejected} rejected` : ''}.`;
        retryAttemptsRef.current = 0;
        setLastSyncedAt(nowIso);
        setLastSyncSummary(summary);
        await saveOfflineSyncMeta({
          scopeKey: makeOfflineScopeKey(authUser.id, activeOrg.organisation.id),
          lastSyncedAt: nowIso,
          lastSummary: summary,
        }).catch(() => {});
        await reloadLocalCache();
        await downloadBundle();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : null;
        setSyncError(msg || 'Synchronisation attempt failed; items remain safely queued.');
        retryAttemptsRef.current = Math.min(retryAttemptsRef.current + 1, 5);
        const delayMs = Math.min(60_000, 2000 * Math.pow(2, retryAttemptsRef.current - 1));
        if (typeof window !== 'undefined') {
          if (backoffTimerRef.current !== null) {
            window.clearTimeout(backoffTimerRef.current);
          }
          backoffTimerRef.current = window.setTimeout(() => {
            backoffTimerRef.current = null;
            void checkConnectivity();
          }, delayMs);
        }
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
        setSyncProgress(null);
      }
    },
    [authUser, activeOrg, checkConnectivity, downloadBundle, getToken, hydratePayloadForSync, reloadLocalCache]
  );

  const syncNow = useCallback(async () => {
    if (!authUser || !activeOrg) return;
    const currentQueue = await listOfflineQueue(authUser.id, activeOrg.organisation.id);
    const eligible = currentQueue.filter(
      (item) => item.status === 'pending' || item.status === 'failed'
    );
    await syncOperationsList(eligible);
  }, [authUser, activeOrg, syncOperationsList]);

  const retryOperation = useCallback(
    async (operationId: string) => {
      if (!authUser || !activeOrg) return;
      const currentQueue = await listOfflineQueue(authUser.id, activeOrg.organisation.id);
      const target = currentQueue.find((q) => q.operationId === operationId);
      if (!target) return;
      await syncOperationsList([target]);
    },
    [authUser, activeOrg, syncOperationsList]
  );

  // Periodic connectivity verification + automatic sync on reconnect
  useEffect(() => {
    if (typeof window === 'undefined') return;

    void checkConnectivity();

    const handleOnline = async () => {
      const reachable = await checkConnectivity();
      if (reachable) {
        void syncNow();
      }
    };
    const handleOffline = () => {
      setBrowserOnline(false);
      setIsServerReachable(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const probeInterval = window.setInterval(async () => {
      const wasReachable = isServerReachable;
      const reachable = await checkConnectivity();
      if (!wasReachable && reachable && authUser && activeOrg) {
        void syncNow();
      }
    }, 30_000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(probeInterval);
      if (backoffTimerRef.current !== null) {
        window.clearTimeout(backoffTimerRef.current);
        backoffTimerRef.current = null;
      }
    };
  }, [authUser, activeOrg, checkConnectivity, isServerReachable, syncNow]);

  const enqueueAction = useCallback(
    async (input: {
      operationType: OfflineOperationType;
      payload: Record<string, unknown>;
      clientBaseUpdatedAt?: string;
    }) => {
      if (!authUser || !activeOrg) {
        throw new Error('Active authenticated organisation is required to queue offline actions.');
      }
      const operationId = makeOperationId();
      const scopeKey = makeOfflineScopeKey(authUser.id, activeOrg.organisation.id);
      const payloadToStore: Record<string, unknown> = { ...input.payload };
      let photoBlobKey: string | undefined;

      if (
        typeof payloadToStore.photoUrl === 'string' &&
        payloadToStore.photoUrl.startsWith('data:image/')
      ) {
        const blob = dataUrlToBlob(payloadToStore.photoUrl);
        photoBlobKey = makeOfflinePhotoBlobKey(scopeKey, operationId);
        await saveOfflinePhotoBlob({
          blobKey: photoBlobKey,
          scopeKey,
          operationId,
          mimeType: blob.type || 'image/jpeg',
          sizeBytes: blob.size,
          createdAt: new Date().toISOString(),
          blob,
        });
        payloadToStore.photoUrl = '';
      }

      const item: QueuedOfflineOperation = {
        operationId,
        scopeKey,
        userId: authUser.id,
        organisationId: activeOrg.organisation.id,
        operationType: input.operationType,
        clientBaseUpdatedAt: input.clientBaseUpdatedAt,
        createdAt: new Date().toISOString(),
        status: 'pending',
        attempts: 0,
        photoBlobKey,
        payload: payloadToStore,
      };
      await enqueueOfflineOperation(item);
      await reloadLocalCache();
      return item;
    },
    [authUser, activeOrg, reloadLocalCache]
  );

  const resolveConflict = useCallback(
    async (
      operationId: string,
      resolution: ConflictResolutionChoice,
      mergedPayload?: Record<string, unknown>
    ) => {
      const target = queue.find((q) => q.operationId === operationId);
      if (!target || !authUser || !activeOrg) return;

      const normalized =
        resolution === 'discard'
          ? 'keep_server'
          : resolution === 'retry_latest'
          ? 'apply_mine'
          : resolution;

      if (normalized === 'keep_server') {
        if (isOnline) {
          try {
            const token = await getToken();
            await apiRequest('/api/offline/conflicts/resolve', {
              method: 'POST',
              token,
              organisationId: activeOrg.organisation.id,
              body: {
                operationId: target.operationId,
                operationType: target.operationType,
                resolution: 'keep_server',
                entityType: 'work_order',
                entityId: String(
                  target.serverRecord?.id ?? target.payload.workOrderId ?? ''
                ),
                summary: `Kept server record and discarded conflicting offline ${target.operationType} (${target.operationId}).`,
              },
            });
          } catch {
            // Best-effort audit record if reachable
          }
        }
        if (target.photoBlobKey) {
          await removeOfflinePhotoBlob(target.photoBlobKey).catch(() => {});
        }
        await removeQueuedOperation(operationId);
        await reloadLocalCache();
        return;
      }

      const latestUpdated =
        typeof target.serverRecord?.updatedAt === 'string'
          ? target.serverRecord.updatedAt
          : new Date().toISOString();

      const nextPayload = mergedPayload ? { ...mergedPayload } : { ...target.payload };
      nextPayload.__conflictResolution = normalized;

      const updatedOp: QueuedOfflineOperation = {
        ...target,
        status: 'pending',
        clientBaseUpdatedAt: latestUpdated,
        errorMessage: undefined,
        payload: nextPayload,
      };

      await updateQueuedOperation(updatedOp);
      await reloadLocalCache();
      if (await checkConnectivity()) {
        await syncOperationsList([updatedOp]);
      }
    },
    [
      queue,
      authUser,
      activeOrg,
      isOnline,
      getToken,
      reloadLocalCache,
      checkConnectivity,
      syncOperationsList,
    ]
  );

  const discardOperation = useCallback(
    async (operationId: string) => {
      const target = queue.find((q) => q.operationId === operationId);
      if (target?.photoBlobKey) {
        await removeOfflinePhotoBlob(target.photoBlobKey).catch(() => {});
      }
      await removeQueuedOperation(operationId);
      await reloadLocalCache();
    },
    [queue, reloadLocalCache]
  );

  const pendingCount = queue.filter((q) => q.status === 'pending').length;
  const failedCount = queue.filter((q) => q.status === 'failed').length;
  const conflictCount = queue.filter((q) => q.status === 'conflict').length;
  const unsyncedTotal = pendingCount + failedCount + conflictCount;

  return (
    <OfflineSyncContext.Provider
      value={{
        isOnline,
        isServerReachable,
        bundle,
        queue,
        pendingCount,
        failedCount,
        conflictCount,
        unsyncedTotal,
        isSyncing,
        syncProgress,
        isDownloadingBundle,
        lastSyncedAt,
        lastSyncSummary,
        syncError,
        checkConnectivity,
        downloadBundle,
        enqueueAction,
        syncNow,
        retryOperation,
        resolveConflict,
        discardOperation,
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
};

export function useOfflineSync() {
  const ctx = useContext(OfflineSyncContext);
  if (!ctx) throw new Error('useOfflineSync must be used inside OfflineSyncProvider');
  return ctx;
}
