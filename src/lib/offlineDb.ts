import type { OfflineBundlePayload, OfflineOperationType } from '../types/client';

const DB_NAME = 'asetra-offline-v1';
const DB_VERSION = 1;
const STORE_BUNDLES = 'bundles';
const STORE_QUEUE = 'queue';

export interface QueuedOfflineOperation {
  operationId: string;
  scopeKey: string; // `${userId}:${organisationId}`
  userId: number;
  organisationId: number;
  operationType: OfflineOperationType;
  clientBaseUpdatedAt?: string;
  createdAt: string;
  status: 'pending' | 'failed' | 'conflict';
  attempts: number;
  errorMessage?: string;
  serverRecord?: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export function makeOfflineScopeKey(userId: number, organisationId: number): string {
  return `${userId}:${organisationId}`;
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_BUNDLES)) {
        db.createObjectStore(STORE_BUNDLES, { keyPath: 'scopeKey' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        const queueStore = db.createObjectStore(STORE_QUEUE, { keyPath: 'operationId' });
        queueStore.createIndex('scopeKey', 'scopeKey', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB.'));
  });
}

export async function saveOfflineBundle(
  userId: number,
  organisationId: number,
  bundle: OfflineBundlePayload
): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) return;

  const scopeKey = makeOfflineScopeKey(userId, organisationId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BUNDLES, 'readwrite');
    tx.objectStore(STORE_BUNDLES).put({ scopeKey, bundle });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store offline bundle.'));
  });
}

export async function loadOfflineBundle(
  userId: number,
  organisationId: number
): Promise<OfflineBundlePayload | null> {
  const db = await openOfflineDatabase();
  if (!db) return null;

  const scopeKey = makeOfflineScopeKey(userId, organisationId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BUNDLES, 'readonly');
    const req = tx.objectStore(STORE_BUNDLES).get(scopeKey);
    req.onsuccess = () => {
      const result = req.result as { scopeKey: string; bundle: OfflineBundlePayload } | undefined;
      resolve(result?.bundle ?? null);
    };
    req.onerror = () => reject(req.error || new Error('Failed to read offline bundle.'));
  });
}

export async function enqueueOfflineOperation(
  op: QueuedOfflineOperation
): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) {
    throw new Error('IndexedDB offline storage is unavailable in this browser environment.');
  }

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(op);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to enqueue offline operation.'));
  });
}

export async function listOfflineQueue(
  userId: number,
  organisationId: number
): Promise<QueuedOfflineOperation[]> {
  const db = await openOfflineDatabase();
  if (!db) return [];

  const scopeKey = makeOfflineScopeKey(userId, organisationId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readonly');
    const idx = tx.objectStore(STORE_QUEUE).index('scopeKey');
    const req = idx.getAll(scopeKey);
    req.onsuccess = () => {
      const items = (req.result as QueuedOfflineOperation[]) || [];
      items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Failed to read offline queue.'));
  });
}

export async function updateQueuedOperation(
  operation: QueuedOfflineOperation
): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(operation);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to update offline queue item.'));
  });
}

export async function removeQueuedOperation(operationId: string): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(operationId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to remove offline queue item.'));
  });
}

export async function clearAllOfflineData(): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_BUNDLES, STORE_QUEUE], 'readwrite');
    tx.objectStore(STORE_BUNDLES).clear();
    tx.objectStore(STORE_QUEUE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to clear offline data.'));
  });
}
