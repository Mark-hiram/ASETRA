import type { OfflineBundlePayload, OfflineOperationType } from '../types/client';

const DB_NAME = 'asetra-offline-v1';
const DB_VERSION = 2;
const STORE_BUNDLES = 'bundles';
const STORE_QUEUE = 'queue';
const STORE_PHOTO_BLOBS = 'photoBlobs';
const STORE_META = 'meta';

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
  lastAttemptAt?: string;
  errorMessage?: string;
  photoBlobKey?: string;
  serverRecord?: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export interface OfflinePhotoBlobRecord {
  blobKey: string;
  scopeKey: string;
  operationId: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  blob: Blob;
}

export interface OfflineSyncMetaRecord {
  scopeKey: string;
  lastSyncedAt: string | null;
  lastSummary: string | null;
}

export function makeOfflineScopeKey(userId: number, organisationId: number): string {
  return `${userId}:${organisationId}`;
}

export function makeOfflinePhotoBlobKey(scopeKey: string, operationId: string): string {
  return `${scopeKey}:${operationId}`;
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
      if (!db.objectStoreNames.contains(STORE_PHOTO_BLOBS)) {
        const photoStore = db.createObjectStore(STORE_PHOTO_BLOBS, { keyPath: 'blobKey' });
        photoStore.createIndex('scopeKey', 'scopeKey', { unique: false });
        photoStore.createIndex('operationId', 'operationId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'scopeKey' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB.'));
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid image data URL.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;]+);base64$/i);
  const mimeType = mimeMatch?.[1] || 'image/jpeg';
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode offline photo blob.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read offline photo blob.'));
    reader.readAsDataURL(blob);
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

export async function saveOfflineSyncMeta(record: OfflineSyncMetaRecord): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to persist sync metadata.'));
  });
}

export async function loadOfflineSyncMeta(
  userId: number,
  organisationId: number
): Promise<OfflineSyncMetaRecord | null> {
  const db = await openOfflineDatabase();
  if (!db) return null;

  const scopeKey = makeOfflineScopeKey(userId, organisationId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(scopeKey);
    req.onsuccess = () => resolve((req.result as OfflineSyncMetaRecord | undefined) ?? null);
    req.onerror = () => reject(req.error || new Error('Failed to load sync metadata.'));
  });
}

export async function saveOfflinePhotoBlob(record: OfflinePhotoBlobRecord): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) {
    throw new Error('IndexedDB photo storage is unavailable.');
  }

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PHOTO_BLOBS, 'readwrite');
    tx.objectStore(STORE_PHOTO_BLOBS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store offline photo blob.'));
  });
}

export async function loadOfflinePhotoBlob(blobKey: string): Promise<OfflinePhotoBlobRecord | null> {
  const db = await openOfflineDatabase();
  if (!db) return null;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PHOTO_BLOBS, 'readonly');
    const req = tx.objectStore(STORE_PHOTO_BLOBS).get(blobKey);
    req.onsuccess = () => resolve((req.result as OfflinePhotoBlobRecord | undefined) ?? null);
    req.onerror = () => reject(req.error || new Error('Failed to read offline photo blob.'));
  });
}

export async function removeOfflinePhotoBlob(blobKey: string): Promise<void> {
  const db = await openOfflineDatabase();
  if (!db) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PHOTO_BLOBS, 'readwrite');
    tx.objectStore(STORE_PHOTO_BLOBS).delete(blobKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to remove offline photo blob.'));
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

export async function listAllQueuedOfflineOperations(): Promise<QueuedOfflineOperation[]> {
  const db = await openOfflineDatabase();
  if (!db) return [];

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readonly');
    const req = tx.objectStore(STORE_QUEUE).getAll();
    req.onsuccess = () => {
      const items = (req.result as QueuedOfflineOperation[]) || [];
      items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Failed to list offline operations.'));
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
    const tx = db.transaction(
      [STORE_BUNDLES, STORE_QUEUE, STORE_PHOTO_BLOBS, STORE_META],
      'readwrite'
    );
    tx.objectStore(STORE_BUNDLES).clear();
    tx.objectStore(STORE_QUEUE).clear();
    tx.objectStore(STORE_PHOTO_BLOBS).clear();
    tx.objectStore(STORE_META).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to clear offline data.'));
  });
}
