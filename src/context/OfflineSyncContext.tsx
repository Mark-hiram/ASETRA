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
  clearAllOfflineData,
  enqueueOfflineOperation,
  listOfflineQueue,
  loadOfflineBundle,
  makeOfflineScopeKey,
  removeQueuedOperation,
  saveOfflineBundle,
  updateQueuedOperation,
} from '../lib/offlineDb';
import type { QueuedOfflineOperation } from '../lib/offlineDb';
import type {
  OfflineBundlePayload,
  OfflineOperationType,
  OfflineSyncResultItem,
} from '../types/client';

interface OfflineSyncContextValue {
  isOnline: boolean;
  bundle: OfflineBundlePayload | null;
  queue: QueuedOfflineOperation[];
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  isSyncing: boolean;
  isDownloadingBundle: boolean;
  lastSyncSummary: string | null;
  syncError: string | null;
  downloadBundle: () => Promise<void>;
  enqueueAction: (input: {
    operationType: OfflineOperationType;
    payload: Record<string, unknown>;
    clientBaseUpdatedAt?: string;
  }) => Promise<QueuedOfflineOperation>;
  syncNow: () => Promise<void>;
  resolveConflict: (
    operationId: string,
    resolution: 'discard' | 'retry_latest'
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

export const OfflineSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authUser, activeOrg, getToken } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [bundle, setBundle] = useState<OfflineBundlePayload | null>(null);
  const [queue, setQueue] = useState<QueuedOfflineOperation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDownloadingBundle, setIsDownloadingBundle] = useState(false);
  const [lastSyncSummary, setLastSyncSummary] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const reloadLocalCache = useCallback(async () => {
    if (!authUser || !activeOrg) {
      setBundle(null);
      setQueue([]);
      return;
    }
    try {
      const [storedBundle, storedQueue] = await Promise.all([
        loadOfflineBundle(authUser.id, activeOrg.organisation.id),
        listOfflineQueue(authUser.id, activeOrg.organisation.id),
      ]);
      setBundle(storedBundle);
      setQueue(storedQueue);
    } catch {
      // Ignore restricted IndexedDB storage errors
    }
  }, [authUser, activeOrg]);

  // Isolate and clear IndexedDB whenever authUser signs out
  useEffect(() => {
    if (!authUser) {
      clearAllOfflineData().catch(() => {});
      setBundle(null);
      setQueue([]);
      setLastSyncSummary(null);
      setSyncError(null);
      return;
    }
    reloadLocalCache();
  }, [authUser, activeOrg, reloadLocalCache]);

  const downloadBundle = useCallback(async () => {
    if (!authUser || !activeOrg) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncError('Cannot refresh offline cache while offline.');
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
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to cache organisation records for offline access.');
    } finally {
      setIsDownloadingBundle(false);
    }
  }, [authUser, activeOrg, getToken]);

  // Initial background bundle warm-up when online and authenticated
  useEffect(() => {
    if (!authUser || !activeOrg || !isOnline) return;
    let active = true;
    loadOfflineBundle(authUser.id, activeOrg.organisation.id)
      .then((existing) => {
        if (!active) return;
        if (!existing) {
          downloadBundle();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authUser, activeOrg, isOnline, downloadBundle]);

  const syncNow = useCallback(async () => {
    if (!authUser || !activeOrg || syncingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncError('Device is offline. Pending actions will synchronise when online.');
      return;
    }

    const currentQueue = await listOfflineQueue(authUser.id, activeOrg.organisation.id);
    const eligible = currentQueue.filter(
      (item) => item.status === 'pending' || item.status === 'failed'
    );
    if (eligible.length === 0) {
      await downloadBundle();
      return;
    }

    syncingRef.current = true;
    setIsSyncing(true);
    setSyncError(null);
    try {
      const token = await getToken();
      const response = await apiRequest<{
        syncedAt: string;
        results: OfflineSyncResultItem[];
      }>('/api/offline/sync', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          operations: eligible.map((op) => ({
            operationId: op.operationId,
            operationType: op.operationType,
            clientBaseUpdatedAt: op.clientBaseUpdatedAt,
            createdAt: op.createdAt,
            payload: op.payload,
          })),
        },
      });

      let applied = 0;
      let duplicates = 0;
      let conflicts = 0;
      let rejected = 0;

      for (const res of response.results) {
        const match = eligible.find((e) => e.operationId === res.operationId);
        if (!match) continue;

        if (res.status === 'applied' || res.status === 'duplicate') {
          if (res.status === 'applied') applied += 1;
          else duplicates += 1;
          await removeQueuedOperation(res.operationId);
        } else if (res.status === 'conflict') {
          conflicts += 1;
          await updateQueuedOperation({
            ...match,
            status: 'conflict',
            attempts: match.attempts + 1,
            errorMessage: res.message,
            serverRecord: res.serverRecord,
          });
        } else {
          rejected += 1;
          await updateQueuedOperation({
            ...match,
            status: 'failed',
            attempts: match.attempts + 1,
            errorMessage: res.message,
          });
        }
      }

      setLastSyncSummary(
        `Sync complete: ${applied} applied${duplicates ? `, ${duplicates} deduplicated` : ''}${conflicts ? `, ${conflicts} conflict(s)` : ''}${rejected ? `, ${rejected} rejected` : ''}.`
      );
      await reloadLocalCache();
      await downloadBundle();
    } catch (err: any) {
      setSyncError(err?.message || 'Synchronisation attempt failed; items remain queued.');
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [authUser, activeOrg, getToken, downloadBundle, reloadLocalCache]);

  // Network listeners + automatic retry on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncNow();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncNow]);

  const enqueueAction = useCallback(
    async (input: {
      operationType: OfflineOperationType;
      payload: Record<string, unknown>;
      clientBaseUpdatedAt?: string;
    }) => {
      if (!authUser || !activeOrg) {
        throw new Error('Active authenticated organisation is required to queue offline actions.');
      }
      const item: QueuedOfflineOperation = {
        operationId: makeOperationId(),
        scopeKey: makeOfflineScopeKey(authUser.id, activeOrg.organisation.id),
        userId: authUser.id,
        organisationId: activeOrg.organisation.id,
        operationType: input.operationType,
        clientBaseUpdatedAt: input.clientBaseUpdatedAt,
        createdAt: new Date().toISOString(),
        status: 'pending',
        attempts: 0,
        payload: input.payload,
      };
      await enqueueOfflineOperation(item);
      await reloadLocalCache();
      return item;
    },
    [authUser, activeOrg, reloadLocalCache]
  );

  const resolveConflict = useCallback(
    async (operationId: string, resolution: 'discard' | 'retry_latest') => {
      const target = queue.find((q) => q.operationId === operationId);
      if (!target) return;
      if (resolution === 'discard') {
        await removeQueuedOperation(operationId);
        await reloadLocalCache();
        return;
      }

      const latestUpdated =
        typeof target.serverRecord?.updatedAt === 'string'
          ? target.serverRecord.updatedAt
          : new Date().toISOString();

      await updateQueuedOperation({
        ...target,
        status: 'pending',
        clientBaseUpdatedAt: latestUpdated,
        errorMessage: undefined,
      });
      await reloadLocalCache();
      if (isOnline) {
        await syncNow();
      }
    },
    [queue, reloadLocalCache, isOnline, syncNow]
  );

  const discardOperation = useCallback(
    async (operationId: string) => {
      await removeQueuedOperation(operationId);
      await reloadLocalCache();
    },
    [reloadLocalCache]
  );

  const pendingCount = queue.filter((q) => q.status === 'pending').length;
  const failedCount = queue.filter((q) => q.status === 'failed').length;
  const conflictCount = queue.filter((q) => q.status === 'conflict').length;

  return (
    <OfflineSyncContext.Provider
      value={{
        isOnline,
        bundle,
        queue,
        pendingCount,
        failedCount,
        conflictCount,
        isSyncing,
        isDownloadingBundle,
        lastSyncSummary,
        syncError,
        downloadBundle,
        enqueueAction,
        syncNow,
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
