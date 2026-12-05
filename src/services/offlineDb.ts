import { openDB, IDBPDatabase } from 'idb';
import {
  ActivityLogEntry,
  AppSettings,
  BaleIncomingMessage,
  BaleSendHistoryEntry,
  BaleSubscriber,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MaintenanceReminder,
  StatusDefinition,
  SyncQueueItem,
} from '../types';

const DB_NAME = 'rcg-machine-manager-db';
const DB_VERSION = 1;

export interface PersistedSnapshot {
  machines: Machine[];
  fields: FieldDefinition[];
  presets: FieldPreset[];
  statuses: StatusDefinition[];
  customers: CustomerLead[];
  baleSubscribers?: BaleSubscriber[];
  baleMessages?: BaleIncomingMessage[];
  baleSendHistory?: BaleSendHistoryEntry[];
  reminders: MaintenanceReminder[];
  activityLog: ActivityLogEntry[];
  settings: AppSettings;
  lastSyncedAt?: string;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('snapshot')) {
          db.createObjectStore('snapshot');
        }
        if (!db.objectStoreNames.contains('syncQueue')) {
          db.createObjectStore('syncQueue', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('imageCache')) {
          db.createObjectStore('imageCache');
        }
      },
    });
  }
  return dbPromise;
}

export async function saveSnapshot(snapshot: PersistedSnapshot): Promise<void> {
  try {
    const db = await getDb();
    await db.put('snapshot', snapshot, 'main');
  } catch (err) {
    console.warn('IndexedDB saveSnapshot error:', err);
  }
}

export async function loadSnapshot(): Promise<PersistedSnapshot | null> {
  try {
    const db = await getDb();
    const res = await db.get('snapshot', 'main');
    return (res as PersistedSnapshot) || null;
  } catch {
    return null;
  }
}

export async function enqueueSyncItem(item: SyncQueueItem): Promise<void> {
  const db = await getDb();
  await db.put('syncQueue', item);
}

export async function getSyncQueue(): Promise<SyncQueueItem[]> {
  try {
    const db = await getDb();
    return (await db.getAll('syncQueue')) as SyncQueueItem[];
  } catch {
    return [];
  }
}

export async function removeSyncItem(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('syncQueue', id);
}

export async function clearSyncQueue(): Promise<void> {
  const db = await getDb();
  await db.clear('syncQueue');
}

export async function getCachedDriveImage(fileId: string): Promise<string | null> {
  try {
    const db = await getDb();
    const dataUrl = await db.get('imageCache', fileId);
    return typeof dataUrl === 'string' ? dataUrl : null;
  } catch {
    return null;
  }
}

export async function setCachedDriveImage(fileId: string, dataUrl: string): Promise<void> {
  try {
    const db = await getDb();
    await db.put('imageCache', dataUrl, fileId);
  } catch {
    // ignore storage quota errors
  }
}
