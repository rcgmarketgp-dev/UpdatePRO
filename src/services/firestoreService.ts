import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  ActivityLogEntry,
  AppSettings,
  BaleIncomingMessage,
  BaleSendCategory,
  BaleSendHistoryEntry,
  BaleSendHistoryMachineItem,
  BaleSendHistoryRecipientItem,
  BaleSubscriber,
  CardDisplayConfig,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MachineDocument,
  MachinePhoto,
  MaintenanceReminder,
  StatusDefinition,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

const DEMO_MACHINE_IDS = new Set(['rcg_m_101', 'rcg_m_102', 'rcg_m_103', 'rcg_m_104']);
const DEMO_CUSTOMER_IDS = new Set(['cust_1', 'cust_2']);
const DEMO_REMINDER_IDS = new Set(['rem_1', 'rem_2']);
const DEMO_ACTIVITY_IDS = new Set(['act_1', 'act_2', 'act_3']);

// Track synced photo blobs & hydrated machines in memory to avoid redundant Firestore reads/writes
const syncedPhotoBlobSignatures = new Set<string>();
const hydratedMachinePhotoIds = new Set<string>();

export function resetFirestoreSyncSessionCaches(): void {
  syncedPhotoBlobSignatures.clear();
  hydratedMachinePhotoIds.clear();
}

function ensureValidDocId(id: string, prefix: string): string {
  const cleaned = (id || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  if (cleaned && VALID_ID_RE.test(cleaned)) return cleaned;
  return `${prefix}_${Date.now().toString(36)}`;
}

function isoFromFirestoreValue(val: unknown, fallback = new Date().toISOString()): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  return fallback;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== 'object') return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === undefined) return undefined as unknown as T;
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return undefined as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => stripUndefinedDeep(item))
      .filter((item) => item !== undefined) as unknown as T;
  }
  if (isPlainRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const cleaned = stripUndefinedDeep(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out as T;
  }
  // Preserve Firestore sentinels (serverTimestamp / FieldValue) & Timestamp instances
  return value;
}

function sanitizeSpecsMap(
  specs: Record<string, string | number | boolean | string[]> | undefined
): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {};
  if (!specs || typeof specs !== 'object') return out;
  const entries = Object.entries(specs).slice(0, 60);
  for (const [k, v] of entries) {
    if (!k || v === undefined || v === null) continue;
    const cleanKey = k.slice(0, 80);
    if (typeof v === 'string') {
      out[cleanKey] = v.slice(0, 1500);
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[cleanKey] = v;
    } else if (typeof v === 'boolean') {
      out[cleanKey] = v;
    } else if (Array.isArray(v)) {
      out[cleanKey] = v.map((x) => String(x).slice(0, 200)).slice(0, 30);
    }
  }
  return out;
}

function sanitizePhotosForFirestore(photos: MachinePhoto[] | undefined): MachinePhoto[] {
  if (!Array.isArray(photos)) return [];
  return photos.slice(0, 80).map((p, idx) => {
    const safeUrl =
      typeof p.url === 'string' && p.url.startsWith('data:') && p.url.length > 2000
        ? ''
        : String(p.url || '').slice(0, 1000);
    const safeThumb =
      typeof p.thumbnailUrl === 'string' && p.thumbnailUrl.startsWith('data:') && p.thumbnailUrl.length > 2000
        ? ''
        : p.thumbnailUrl
        ? String(p.thumbnailUrl).slice(0, 1000)
        : undefined;

    const clean: MachinePhoto = {
      id: ensureValidDocId(String(p.id || `ph_${idx}`), 'ph'),
      url: safeUrl,
      name: String(p.name || `photo-${idx + 1}.jpg`).slice(0, 200),
      category: p.category === 'before' || p.category === 'after' ? p.category : 'other',
      order: typeof p.order === 'number' ? p.order : idx,
      createdAt: String(p.createdAt || new Date().toISOString()).slice(0, 64),
    };
    if (p.driveFileId) clean.driveFileId = String(p.driveFileId).slice(0, 200);
    if (safeThumb) clean.thumbnailUrl = safeThumb;
    if (p.folderPath) clean.folderPath = String(p.folderPath).slice(0, 300);
    return clean;
  });
}

function sanitizeDocsForFirestore(docs: MachineDocument[] | undefined): MachineDocument[] {
  if (!Array.isArray(docs)) return [];
  return docs.slice(0, 50).map((d, idx) => {
    const safeUrl =
      typeof d.url === 'string' && d.url.startsWith('data:') && d.url.length > 2000
        ? '#'
        : String(d.url || '#').slice(0, 1000);
    const item: MachineDocument = {
      id: String(d.id || `doc_${idx}`).slice(0, 128),
      name: String(d.name || 'document').slice(0, 200),
      mimeType: String(d.mimeType || 'application/octet-stream').slice(0, 120),
      size: typeof d.size === 'number' ? d.size : 0,
      url: safeUrl,
      uploadedAt: String(d.uploadedAt || new Date().toISOString()).slice(0, 64),
    };
    if (d.driveFileId) item.driveFileId = String(d.driveFileId).slice(0, 200);
    return item;
  });
}

async function shrinkDataUrlForFirestore(dataUrl: string, maxChars = 780000): Promise<string> {
  if (!dataUrl || dataUrl.length <= maxChars || typeof document === 'undefined') {
    return dataUrl.slice(0, 880000);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const attempts = [
          { maxDim: 1200, quality: 0.72 },
          { maxDim: 900, quality: 0.62 },
          { maxDim: 720, quality: 0.5 },
        ];
        for (const step of attempts) {
          let { width, height } = img;
          if (width > step.maxDim || height > step.maxDim) {
            const scale = Math.min(step.maxDim / width, step.maxDim / height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const candidate = canvas.toDataURL('image/jpeg', step.quality);
          if (candidate.length <= maxChars) {
            resolve(candidate);
            return;
          }
        }
        resolve(dataUrl.slice(0, maxChars));
      } catch {
        resolve(dataUrl.slice(0, maxChars));
      }
    };
    img.onerror = () => resolve(dataUrl.slice(0, maxChars));
    img.src = dataUrl;
  });
}

function buildMachineFirestoreDoc(machine: Machine, ownerId: string, includeCreatedAt: boolean) {
  const id = ensureValidDocId(machine.id, 'rcg');
  const payload: Record<string, unknown> = {
    id,
    ownerId,
    model: (machine.model || 'دستگاه صنعتی').trim().slice(0, 200),
    brand: (machine.brand || '').trim().slice(0, 120),
    machineType: (machine.machineType || 'سایر').trim().slice(0, 120),
    statusId: (machine.statusId || 'overhauling').trim().slice(0, 80),
    specs: sanitizeSpecsMap(machine.specs),
    photos: sanitizePhotosForFirestore(machine.photos),
    overhaulLogs: stripUndefinedDeep((machine.overhaulLogs || []).slice(0, 100)),
    documents: sanitizeDocsForFirestore(machine.documents),
    statusHistory: stripUndefinedDeep((machine.statusHistory || []).slice(0, 100)),
    notes: (machine.notes || '').slice(0, 4000),
    isDeleted: Boolean(machine.isDeleted),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  if (typeof machine.sheetRowIndex === 'number' && Number.isFinite(machine.sheetRowIndex)) {
    payload.sheetRowIndex = machine.sheetRowIndex;
  }
  if (machine.coverPhotoId) payload.coverPhotoId = String(machine.coverPhotoId).slice(0, 160);
  if (Array.isArray(machine.previewPhotoIds)) {
    payload.previewPhotoIds = machine.previewPhotoIds
      .filter((x) => typeof x === 'string' && x.length > 0)
      .map((x) => String(x).slice(0, 160))
      .slice(0, 50);
  }
  if (machine.photoDirectoryPath) {
    payload.photoDirectoryPath = machine.photoDirectoryPath.slice(0, 500);
  }
  if (machine.photoDirectoryDriveId) {
    payload.photoDirectoryDriveId = machine.photoDirectoryDriveId.slice(0, 200);
  }
  if (machine.driveFolderId) payload.driveFolderId = machine.driveFolderId.slice(0, 200);
  if (machine.beforeFolderId) payload.beforeFolderId = machine.beforeFolderId.slice(0, 200);
  if (machine.afterFolderId) payload.afterFolderId = machine.afterFolderId.slice(0, 200);
  if (machine.docsFolderId) payload.docsFolderId = machine.docsFolderId.slice(0, 200);
  if (machine.soldInfo) payload.soldInfo = stripUndefinedDeep(machine.soldInfo);
  if (machine.publicShare) payload.publicShare = stripUndefinedDeep(machine.publicShare);
  if (machine.deletedAt) payload.deletedAt = String(machine.deletedAt).slice(0, 64);

  return stripUndefinedDeep(payload);
}

function buildCustomerFirestoreDoc(
  customer: CustomerLead,
  ownerId: string,
  includeCreatedAt: boolean
) {
  const id = ensureValidDocId(customer.id, 'cust');
  const payload: Record<string, unknown> = {
    id,
    ownerId,
    name: (customer.name || 'مشتری').trim().slice(0, 160),
    phone: (customer.phone || '-').trim().slice(0, 60),
    interestedMachineIds: (customer.interestedMachineIds || [])
      .filter((x) => typeof x === 'string' && x.length > 0)
      .map((x) => String(x).slice(0, 128))
      .slice(0, 20),
    status: customer.status || 'new',
    notes: (customer.notes || '').slice(0, 3000),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) payload.createdAt = serverTimestamp();
  if (customer.company) payload.company = customer.company.slice(0, 160);
  if (customer.city) payload.city = customer.city.slice(0, 100);
  if (customer.nextFollowUp) payload.nextFollowUp = customer.nextFollowUp.slice(0, 40);

  return stripUndefinedDeep(payload);
}

function buildReminderFirestoreDoc(
  rem: MaintenanceReminder,
  ownerId: string,
  includeCreatedAt: boolean
) {
  const id = ensureValidDocId(rem.id, 'rem');
  const payload: Record<string, unknown> = {
    id,
    ownerId,
    machineId: (rem.machineId || '').slice(0, 128),
    title: (rem.title || 'یادآور سرویس').trim().slice(0, 200),
    dueDate: (rem.dueDate || new Date().toISOString().slice(0, 10)).slice(0, 40),
    completed: Boolean(rem.completed),
    priority: rem.priority || 'medium',
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) payload.createdAt = serverTimestamp();
  if (rem.notes) payload.notes = rem.notes.slice(0, 1000);
  return stripUndefinedDeep(payload);
}

function buildBaleSubscriberFirestoreDoc(
  sub: BaleSubscriber,
  ownerId: string,
  includeCreatedAt: boolean
) {
  const id = ensureValidDocId(sub.id, 'bale');
  const firstName = (sub.firstName || sub.fullName || 'کاربر بله').trim().slice(0, 160) || 'کاربر بله';
  const fullName =
    (sub.fullName || `${firstName}${sub.lastName ? ` ${sub.lastName}` : ''}`).trim().slice(0, 240) ||
    firstName;
  const payload: Record<string, unknown> = {
    id,
    ownerId,
    chatId: (sub.chatId || id).trim().slice(0, 120) || id,
    firstName,
    fullName,
    startedAt: (sub.startedAt || new Date().toISOString()).slice(0, 64),
    hasStartedBot: Boolean(sub.hasStartedBot),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) payload.createdAt = serverTimestamp();
  if (sub.lastName) payload.lastName = sub.lastName.trim().slice(0, 160);
  if (sub.username) payload.username = sub.username.trim().slice(0, 120);
  if (sub.phone !== undefined && sub.phone !== null) payload.phone = String(sub.phone).trim().slice(0, 60);
  if (sub.lastMessageAt) payload.lastMessageAt = sub.lastMessageAt.slice(0, 64);
  if (sub.lastText) payload.lastText = sub.lastText.slice(0, 1000);
  if (sub.notes !== undefined && sub.notes !== null) payload.notes = String(sub.notes).slice(0, 2000);
  if (sub.linkedCustomerId) payload.linkedCustomerId = sub.linkedCustomerId.slice(0, 128);

  return stripUndefinedDeep(payload);
}

function buildBaleSendHistoryFirestoreDoc(
  entry: BaleSendHistoryEntry,
  ownerId: string,
  includeCreatedAt: boolean
) {
  const id = ensureValidDocId(entry.id, 'hist');
  const machinesList: BaleSendHistoryMachineItem[] = (entry.machines || [])
    .slice(0, 20)
    .map((m) => ({
      machineId: String(m.machineId || '').slice(0, 128),
      model: String(m.model || 'دستگاه').slice(0, 200),
      brand: String(m.brand || '').slice(0, 120),
      machineType: String(m.machineType || '').slice(0, 120),
      photoCount: Number.isFinite(Number(m.photoCount)) ? Math.max(0, Number(m.photoCount)) : 0,
    }));

  const recipientsList: BaleSendHistoryRecipientItem[] = (entry.recipients || [])
    .slice(0, 50)
    .map((r) => {
      const item: BaleSendHistoryRecipientItem = {
        chatId: String(r.chatId || '').slice(0, 120),
        name: String(r.name || r.chatId || 'گیرنده').slice(0, 200),
        targetType: r.targetType || 'subscriber',
        ok: Boolean(r.ok),
      };
      if (r.phone) item.phone = String(r.phone).slice(0, 60);
      if (typeof r.messageId === 'number' && Number.isFinite(r.messageId)) item.messageId = r.messageId;
      if (typeof r.albumSent === 'boolean') item.albumSent = r.albumSent;
      if (r.error) item.error = String(r.error).slice(0, 300);
      return item;
    });

  const payload: Record<string, unknown> = {
    id,
    ownerId,
    category: entry.category || 'single_contact',
    machines: machinesList,
    recipients: recipientsList,
    captionPreview: (entry.captionPreview || '').slice(0, 1500),
    totalSent: Math.min(1000, Math.max(0, Number(entry.totalSent) || 0)),
    totalFailed: Math.min(1000, Math.max(0, Number(entry.totalFailed) || 0)),
    totalPhotos: Math.min(500, Math.max(0, Number(entry.totalPhotos) || 0)),
    status: entry.status || 'success',
    source: entry.source || 'machines_list',
    displayOrder: Number.isFinite(Number(entry.displayOrder)) ? Number(entry.displayOrder) : 0,
    sentAt: (entry.sentAt || new Date().toISOString()).slice(0, 64),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) payload.createdAt = serverTimestamp();
  if (entry.campaignLabel) payload.campaignLabel = entry.campaignLabel.trim().slice(0, 120);
  if (entry.pinned !== undefined) payload.pinned = Boolean(entry.pinned);

  return stripUndefinedDeep(payload);
}

function buildActivityLogFirestoreDoc(entry: ActivityLogEntry, ownerId: string) {
  const id = ensureValidDocId(entry.id, 'act');
  const payload: Record<string, unknown> = {
    id,
    ownerId,
    action: (entry.action || 'عملیات سامانه').trim().slice(0, 160) || 'عملیات سامانه',
    details: (entry.details || '').slice(0, 1000),
    timestamp: (entry.timestamp || new Date().toISOString()).slice(0, 64),
    user: (entry.user || 'کاربر RCG').trim().slice(0, 160) || 'کاربر RCG',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (entry.machineId) payload.machineId = String(entry.machineId).slice(0, 128);
  if (entry.machineModel) payload.machineModel = String(entry.machineModel).slice(0, 200);
  return stripUndefinedDeep(payload);
}

const VALID_BALE_MSG_TYPES = new Set(['text', 'contact', 'photo', 'document', 'other']);

function buildBaleIncomingMessageFirestoreDoc(
  msg: BaleIncomingMessage,
  ownerId: string,
  includeCreatedAt: boolean
) {
  const id = ensureValidDocId(msg.id, 'bmsg');
  const chatId = (msg.chatId || id).trim().slice(0, 120) || id;
  const senderName = (msg.senderName || 'کاربر بله').trim().slice(0, 240) || 'کاربر بله';
  const text = (msg.text || 'پیام دریافتی').trim().slice(0, 2000) || 'پیام دریافتی';
  const messageType = VALID_BALE_MSG_TYPES.has(msg.messageType) ? msg.messageType : 'text';
  const receivedAt = (msg.receivedAt || new Date().toISOString()).trim().slice(0, 64) || new Date().toISOString();
  const updateId =
    typeof msg.updateId === 'number' && Number.isFinite(msg.updateId) && msg.updateId >= 0
      ? msg.updateId
      : 0;

  const payload: Record<string, unknown> = {
    id,
    ownerId,
    updateId,
    chatId,
    senderName,
    text,
    messageType,
    receivedAt,
    isRead: Boolean(msg.isRead),
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) payload.createdAt = serverTimestamp();
  if (typeof msg.messageId === 'number' && Number.isFinite(msg.messageId)) {
    payload.messageId = msg.messageId;
  }
  if (msg.username) payload.username = String(msg.username).trim().slice(0, 120);
  if (msg.phone) payload.phone = String(msg.phone).trim().slice(0, 60);
  if (msg.linkedSubscriberId) {
    payload.linkedSubscriberId = String(msg.linkedSubscriberId).trim().slice(0, 128);
  }
  if (msg.linkedCustomerId) {
    payload.linkedCustomerId = String(msg.linkedCustomerId).trim().slice(0, 128);
  }

  return stripUndefinedDeep(payload);
}

// ============================================================================
// User Profile & Private Workspace Config
// ============================================================================

export async function syncUserProfileToFirestore(
  fbUser: User,
  settings: AppSettings
): Promise<void> {
  if (!fbUser.emailVerified) return;
  const uid = ensureValidDocId(fbUser.uid, 'usr');

  const publicRef = doc(db, 'users', uid);
  try {
    const existingPublic = await getDoc(publicRef);
    const displayName = (fbUser.displayName || 'کاربر RCG').slice(0, 120);
    const photoURL = fbUser.photoURL ? fbUser.photoURL.slice(0, 600) : undefined;
    if (!existingPublic.exists()) {
      const createPayload: Record<string, unknown> = {
        uid,
        displayName,
        role: settings.userRole === 'viewer' ? 'viewer' : 'editor',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) createPayload.photoURL = photoURL;
      await setDoc(publicRef, createPayload);
    } else {
      const updatePayload: Record<string, unknown> = {
        displayName,
        updatedAt: serverTimestamp(),
      };
      if (photoURL) updatePayload.photoURL = photoURL;
      await updateDoc(publicRef, updatePayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  const privateRef = doc(db, 'users', uid, 'private', 'profile');
  try {
    const privatePayload: Record<string, unknown> = {
      uid,
      email: (fbUser.email || '').slice(0, 200),
      companyName: (settings.companyName || '').slice(0, 160),
      contactPhone: (settings.contactPhone || '').slice(0, 120),
      contactAddress: (settings.contactAddress || '').slice(0, 400),
      companyTagline: (settings.companyTagline || '').slice(0, 300),
      notificationsEnabled: Boolean(settings.notificationsEnabled),
      updatedAt: serverTimestamp(),
    };
    if (settings.shareCaptionTemplate) {
      privatePayload.shareCaptionTemplate = settings.shareCaptionTemplate.slice(0, 2000);
    }
    if (settings.emailSubjectTemplate) {
      privatePayload.emailSubjectTemplate = settings.emailSubjectTemplate.slice(0, 250);
    }
    if (settings.spreadsheetId) {
      privatePayload.spreadsheetId = settings.spreadsheetId.slice(0, 200);
    }
    if (settings.spreadsheetName) {
      privatePayload.spreadsheetName = settings.spreadsheetName.slice(0, 200);
    }
    if (settings.sheetTabName) {
      privatePayload.sheetTabName = settings.sheetTabName.slice(0, 120);
    }
    if (settings.driveRootFolderId) {
      privatePayload.driveRootFolderId = settings.driveRootFolderId.slice(0, 200);
    }
    if (settings.driveRootFolderName) {
      privatePayload.driveRootFolderName = settings.driveRootFolderName.slice(0, 200);
    }
    if (
      settings.autoBackupSchedule === 'off' ||
      settings.autoBackupSchedule === 'daily' ||
      settings.autoBackupSchedule === 'weekly'
    ) {
      privatePayload.autoBackupSchedule = settings.autoBackupSchedule;
    }
    if (settings.lastBackupAt) {
      privatePayload.lastBackupAt = String(settings.lastBackupAt).slice(0, 64);
    }
    if (settings.themeMode === 'light' || settings.themeMode === 'dark' || settings.themeMode === 'auto') {
      privatePayload.themeMode = settings.themeMode;
    }
    if (settings.colorTheme) {
      privatePayload.colorTheme = String(settings.colorTheme).slice(0, 40);
    }
    if (
      settings.layoutStyle === 'sidebar' ||
      settings.layoutStyle === 'topbar-grid' ||
      settings.layoutStyle === 'compact-table' ||
      settings.layoutStyle === 'mobile-tabs'
    ) {
      privatePayload.layoutStyle = settings.layoutStyle;
    }
    if (settings.fontSize === 'sm' || settings.fontSize === 'md' || settings.fontSize === 'lg') {
      privatePayload.fontSize = settings.fontSize;
    }
    if (settings.density === 'compact' || settings.density === 'comfortable') {
      privatePayload.density = settings.density;
    }
    if (settings.calendar === 'jalali' || settings.calendar === 'gregorian') {
      privatePayload.calendar = settings.calendar;
    }
    if (settings.currency === 'toman' || settings.currency === 'rial') {
      privatePayload.currency = settings.currency;
    }
    await setDoc(privateRef, privatePayload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/profile`);
  }
}

export async function fetchUserPrivateProfile(
  uidInput: string
): Promise<Partial<AppSettings> | null> {
  const uid = ensureValidDocId(uidInput, 'usr');
  const path = `users/${uid}/private/profile`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const patch: Partial<AppSettings> = {};
    if (typeof data.companyName === 'string' && data.companyName) patch.companyName = data.companyName;
    if (typeof data.contactPhone === 'string' && data.contactPhone) patch.contactPhone = data.contactPhone;
    if (typeof data.contactAddress === 'string' && data.contactAddress) {
      patch.contactAddress = data.contactAddress;
    }
    if (typeof data.companyTagline === 'string' && data.companyTagline) {
      patch.companyTagline = data.companyTagline;
    }
    if (typeof data.shareCaptionTemplate === 'string' && data.shareCaptionTemplate) {
      patch.shareCaptionTemplate = data.shareCaptionTemplate;
    }
    if (typeof data.emailSubjectTemplate === 'string' && data.emailSubjectTemplate) {
      patch.emailSubjectTemplate = data.emailSubjectTemplate;
    }
    if (typeof data.spreadsheetId === 'string' && data.spreadsheetId) {
      patch.spreadsheetId = data.spreadsheetId;
    }
    if (typeof data.spreadsheetName === 'string' && data.spreadsheetName) {
      patch.spreadsheetName = data.spreadsheetName;
    }
    if (typeof data.sheetTabName === 'string' && data.sheetTabName) {
      patch.sheetTabName = data.sheetTabName;
    }
    if (typeof data.driveRootFolderId === 'string' && data.driveRootFolderId) {
      patch.driveRootFolderId = data.driveRootFolderId;
    }
    if (typeof data.driveRootFolderName === 'string' && data.driveRootFolderName) {
      patch.driveRootFolderName = data.driveRootFolderName;
    }
    if (
      data.autoBackupSchedule === 'off' ||
      data.autoBackupSchedule === 'daily' ||
      data.autoBackupSchedule === 'weekly'
    ) {
      patch.autoBackupSchedule = data.autoBackupSchedule;
    }
    if (typeof data.lastBackupAt === 'string' && data.lastBackupAt) {
      patch.lastBackupAt = data.lastBackupAt;
    }
    if (typeof data.notificationsEnabled === 'boolean') {
      patch.notificationsEnabled = data.notificationsEnabled;
    }
    if (data.themeMode === 'light' || data.themeMode === 'dark' || data.themeMode === 'auto') {
      patch.themeMode = data.themeMode;
    }
    if (
      data.colorTheme === 'rcg-navy' ||
      data.colorTheme === 'industrial-orange' ||
      data.colorTheme === 'forest' ||
      data.colorTheme === 'graphite' ||
      data.colorTheme === 'purple'
    ) {
      patch.colorTheme = data.colorTheme;
    }
    if (
      data.layoutStyle === 'sidebar' ||
      data.layoutStyle === 'topbar-grid' ||
      data.layoutStyle === 'compact-table' ||
      data.layoutStyle === 'mobile-tabs'
    ) {
      patch.layoutStyle = data.layoutStyle;
    }
    if (data.fontSize === 'sm' || data.fontSize === 'md' || data.fontSize === 'lg') {
      patch.fontSize = data.fontSize;
    }
    if (data.density === 'compact' || data.density === 'comfortable') {
      patch.density = data.density;
    }
    if (data.calendar === 'jalali' || data.calendar === 'gregorian') {
      patch.calendar = data.calendar;
    }
    if (data.currency === 'toman' || data.currency === 'rial') {
      patch.currency = data.currency;
    }
    return patch;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export interface UserWorkspaceSnapshot {
  fields: FieldDefinition[];
  presets: FieldPreset[];
  statuses: StatusDefinition[];
  cardDisplayConfig?: CardDisplayConfig;
  customLogoDataUrl?: string;
}

export async function saveUserWorkspaceToFirestore(
  uidInput: string,
  workspace: UserWorkspaceSnapshot
): Promise<void> {
  const uid = ensureValidDocId(uidInput, 'usr');
  const path = `users/${uid}/private/workspace`;
  try {
    const payload: Record<string, unknown> = {
      uid,
      fields: stripUndefinedDeep((workspace.fields || []).slice(0, 100)),
      presets: stripUndefinedDeep((workspace.presets || []).slice(0, 50)),
      statuses: stripUndefinedDeep((workspace.statuses || []).slice(0, 50)),
      updatedAt: serverTimestamp(),
    };
    if (workspace.cardDisplayConfig) {
      payload.cardDisplayConfig = stripUndefinedDeep(workspace.cardDisplayConfig);
    }
    if (workspace.customLogoDataUrl) {
      const safeLogo =
        workspace.customLogoDataUrl.length <= 240000
          ? workspace.customLogoDataUrl
          : await shrinkDataUrlForFirestore(workspace.customLogoDataUrl, 230000);
      if (safeLogo.length <= 245000) {
        payload.customLogoDataUrl = safeLogo;
      }
    }
    await setDoc(doc(db, 'users', uid, 'private', 'workspace'), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchUserWorkspaceFromFirestore(
  uidInput: string
): Promise<Partial<UserWorkspaceSnapshot> | null> {
  const uid = ensureValidDocId(uidInput, 'usr');
  const path = `users/${uid}/private/workspace`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'workspace'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const out: Partial<UserWorkspaceSnapshot> = {};
    if (Array.isArray(data.fields) && data.fields.length > 0) {
      out.fields = data.fields as FieldDefinition[];
    }
    if (Array.isArray(data.presets) && data.presets.length > 0) {
      out.presets = data.presets as FieldPreset[];
    }
    if (Array.isArray(data.statuses) && data.statuses.length > 0) {
      out.statuses = data.statuses as StatusDefinition[];
    }
    if (data.cardDisplayConfig && typeof data.cardDisplayConfig === 'object') {
      out.cardDisplayConfig = data.cardDisplayConfig as CardDisplayConfig;
    }
    if (typeof data.customLogoDataUrl === 'string' && data.customLogoDataUrl) {
      out.customLogoDataUrl = data.customLogoDataUrl;
    }
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

// ============================================================================
// Machine Inline Photo Blobs Subcollection (/machines/{machineId}/photos/{photoId})
// ============================================================================

export async function syncMachineInlinePhotosToFirestore(
  machine: Machine,
  ownerId: string
): Promise<void> {
  const machineId = ensureValidDocId(machine.id, 'rcg');
  const inlinePhotos = (machine.photos || []).filter(
    (p) => typeof p.url === 'string' && p.url.startsWith('data:') && p.url.length > 2000
  );
  if (inlinePhotos.length === 0) return;

  for (const photo of inlinePhotos.slice(0, 30)) {
    const photoId = ensureValidDocId(photo.id, 'ph');
    const sig = `${machineId}:${photoId}:${photo.url.length}`;
    if (syncedPhotoBlobSignatures.has(sig)) continue;

    const compactDataUrl = await shrinkDataUrlForFirestore(photo.url, 780000);
    const ref = doc(db, 'machines', machineId, 'photos', photoId);
    const path = `machines/${machineId}/photos/${photoId}`;
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          id: photoId,
          ownerId,
          machineId,
          dataUrl: compactDataUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          dataUrl: compactDataUrl,
          updatedAt: serverTimestamp(),
        });
      }
      syncedPhotoBlobSignatures.add(sig);
    } catch (err) {
      // Do not break primary machine sync if an optional subcollection blob fails, log clearly
      console.warn(`Photo blob sync skipped for ${path}:`, err);
    }
  }
}

export async function deleteMachinePhotoBlobFromFirestore(
  machineId: string,
  photoId: string
): Promise<void> {
  const mId = ensureValidDocId(machineId, 'rcg');
  const pId = ensureValidDocId(photoId, 'ph');
  try {
    await deleteDoc(doc(db, 'machines', mId, 'photos', pId));
  } catch {
    // Photo may not have had a blob doc (e.g. Drive-backed or local sample)
  }
}

export async function hydrateMachineInlinePhotos(
  machines: Machine[],
  ownerId: string
): Promise<Machine[]> {
  const targets = machines.filter(
    (m) =>
      !hydratedMachinePhotoIds.has(m.id) &&
      m.photos.some((p) => !p.url && !p.driveFileId)
  );
  if (targets.length === 0) return machines;

  const blobMapByMachine = new Map<string, Map<string, string>>();
  await Promise.all(
    targets.slice(0, 40).map(async (m) => {
      const machineId = ensureValidDocId(m.id, 'rcg');
      hydratedMachinePhotoIds.add(m.id);
      try {
        const snap = await getDocs(
          query(collection(db, 'machines', machineId, 'photos'), where('ownerId', '==', ownerId))
        );
        if (!snap.empty) {
          const map = new Map<string, string>();
          snap.docs.forEach((d) => {
            const data = d.data() as Record<string, unknown>;
            if (typeof data.dataUrl === 'string' && data.dataUrl) {
              map.set(d.id, data.dataUrl);
            }
          });
          blobMapByMachine.set(m.id, map);
        }
      } catch (err) {
        console.warn(`Failed to hydrate inline photos for machine ${machineId}:`, err);
      }
    })
  );

  if (blobMapByMachine.size === 0) return machines;

  return machines.map((m) => {
    const map = blobMapByMachine.get(m.id);
    if (!map) return m;
    return {
      ...m,
      photos: m.photos.map((p) => {
        if (p.url) return p;
        const pid = ensureValidDocId(p.id, 'ph');
        const restoredUrl = map.get(pid) || map.get(p.id);
        if (!restoredUrl) return p;
        return {
          ...p,
          url: restoredUrl,
          thumbnailUrl: p.thumbnailUrl || restoredUrl,
        };
      }),
    };
  });
}

// ============================================================================
// Machines, Customers, Reminders, Bale & Activity Log CRUD
// ============================================================================

export function mergeRemoteMachinesWithLocalPhotos(
  remoteMachines: Machine[],
  localMachines: Machine[]
): Machine[] {
  const localMap = new Map(localMachines.map((m) => [m.id, m]));
  return remoteMachines.map((remote) => {
    const local = localMap.get(remote.id);
    if (!local) return remote;

    const localPhotoMap = new Map(local.photos.map((p) => [p.id, p]));
    const mergedPhotos = remote.photos.map((rp) => {
      const lp = localPhotoMap.get(rp.id);
      if (!lp) return rp;
      return {
        ...rp,
        url: rp.url || lp.url,
        thumbnailUrl: rp.thumbnailUrl || lp.thumbnailUrl,
      };
    });

    const localDocMap = new Map(local.documents.map((d) => [d.id, d]));
    const mergedDocs = remote.documents.map((rd) => {
      const ld = localDocMap.get(rd.id);
      if (!ld) return rd;
      return {
        ...rd,
        url: rd.url && rd.url !== '#' ? rd.url : ld.url,
      };
    });

    return {
      ...remote,
      photos: mergedPhotos,
      documents: mergedDocs,
    };
  });
}

export async function saveMachineToFirestore(
  machine: Machine,
  ownerId: string,
  localFallbackPhotos?: MachinePhoto[]
): Promise<void> {
  const id = ensureValidDocId(machine.id, 'rcg');
  const ref = doc(db, 'machines', id);
  const path = `machines/${id}`;

  const mergedMachine =
    localFallbackPhotos && localFallbackPhotos.length > 0 && machine.photos.length === 0
      ? { ...machine, photos: localFallbackPhotos }
      : machine;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload = buildMachineFirestoreDoc(mergedMachine, ownerId, true);
      await setDoc(ref, payload);
    } else {
      const payload = buildMachineFirestoreDoc(mergedMachine, ownerId, false);
      delete payload.id;
      delete payload.ownerId;
      await updateDoc(ref, payload);
    }
    await syncMachineInlinePhotosToFirestore(mergedMachine, ownerId);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMachineFieldsInFirestore(
  machineId: string,
  patch: Partial<Machine>,
  fallbackMachine?: Machine,
  ownerId?: string
): Promise<void> {
  const id = ensureValidDocId(machineId, 'rcg');
  const ref = doc(db, 'machines', id);
  const path = `machines/${id}`;
  const cleanPatch: Record<string, unknown> = {};

  if (patch.model !== undefined) cleanPatch.model = patch.model.trim().slice(0, 200);
  if (patch.brand !== undefined) cleanPatch.brand = patch.brand.trim().slice(0, 120);
  if (patch.machineType !== undefined) cleanPatch.machineType = patch.machineType.trim().slice(0, 120);
  if (patch.statusId !== undefined) cleanPatch.statusId = patch.statusId.trim().slice(0, 80);
  if (patch.specs !== undefined) cleanPatch.specs = sanitizeSpecsMap(patch.specs);
  if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, 4000);
  if (patch.sheetRowIndex !== undefined) cleanPatch.sheetRowIndex = patch.sheetRowIndex;
  if (patch.photos !== undefined) cleanPatch.photos = sanitizePhotosForFirestore(patch.photos);
  if (patch.coverPhotoId !== undefined) cleanPatch.coverPhotoId = patch.coverPhotoId.slice(0, 160);
  if (patch.previewPhotoIds !== undefined) {
    cleanPatch.previewPhotoIds = patch.previewPhotoIds.map((x) => String(x).slice(0, 160)).slice(0, 50);
  }
  const shouldClearPhotoDir = 'photoDirectoryPath' in patch && !patch.photoDirectoryPath;
  if (patch.photoDirectoryPath) {
    cleanPatch.photoDirectoryPath = patch.photoDirectoryPath.slice(0, 500);
  }
  if (patch.photoDirectoryDriveId !== undefined) {
    cleanPatch.photoDirectoryDriveId = patch.photoDirectoryDriveId.slice(0, 200);
  }
  if (patch.driveFolderId !== undefined) cleanPatch.driveFolderId = patch.driveFolderId.slice(0, 200);
  if (patch.beforeFolderId !== undefined) cleanPatch.beforeFolderId = patch.beforeFolderId.slice(0, 200);
  if (patch.afterFolderId !== undefined) cleanPatch.afterFolderId = patch.afterFolderId.slice(0, 200);
  if (patch.docsFolderId !== undefined) cleanPatch.docsFolderId = patch.docsFolderId.slice(0, 200);
  if (patch.overhaulLogs !== undefined) {
    cleanPatch.overhaulLogs = stripUndefinedDeep(patch.overhaulLogs.slice(0, 100));
  }
  if (patch.documents !== undefined) cleanPatch.documents = sanitizeDocsForFirestore(patch.documents);
  if (patch.statusHistory !== undefined) {
    cleanPatch.statusHistory = stripUndefinedDeep(patch.statusHistory.slice(0, 100));
  }
  if (patch.soldInfo !== undefined) cleanPatch.soldInfo = stripUndefinedDeep(patch.soldInfo);
  if (patch.publicShare !== undefined) cleanPatch.publicShare = stripUndefinedDeep(patch.publicShare);
  if (patch.isDeleted !== undefined) cleanPatch.isDeleted = Boolean(patch.isDeleted);

  const shouldClearDeletedAt = 'deletedAt' in patch && !patch.deletedAt;
  if (patch.deletedAt) {
    cleanPatch.deletedAt = String(patch.deletedAt).slice(0, 64);
  }

  const finalPatch = stripUndefinedDeep(cleanPatch) as Record<string, unknown>;
  finalPatch.updatedAt = serverTimestamp();
  if (shouldClearDeletedAt) finalPatch.deletedAt = deleteField();
  if (shouldClearPhotoDir) finalPatch.photoDirectoryPath = deleteField();

  try {
    await updateDoc(ref, finalPatch);
    if (patch.photos && ownerId) {
      const targetMachine: Machine = fallbackMachine || {
        id,
        model: '',
        brand: '',
        machineType: '',
        statusId: '',
        specs: {},
        photos: patch.photos,
        overhaulLogs: [],
        documents: [],
        statusHistory: [],
        notes: '',
        createdAt: '',
        updatedAt: '',
      };
      await syncMachineInlinePhotosToFirestore(targetMachine, ownerId);
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' && fallbackMachine && ownerId) {
      await saveMachineToFirestore(fallbackMachine, ownerId);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function batchUpsertMachinesToFirestore(
  machines: Machine[],
  ownerId: string
): Promise<void> {
  if (machines.length === 0) return;
  const path = 'machines';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('ownerId', '==', ownerId))
    );
    const existingStatusById = new Map<string, string>();
    existingSnap.docs.forEach((d) => {
      const status = (d.data() as Record<string, unknown>).statusId;
      existingStatusById.set(d.id, typeof status === 'string' ? status : '');
    });

    const items = machines.slice(0, 200);
    const CHUNK = 350;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      let ops = 0;
      for (const m of slice) {
        const id = ensureValidDocId(m.id, 'rcg');
        const ref = doc(db, path, id);
        if (!existingStatusById.has(id)) {
          batch.set(ref, buildMachineFirestoreDoc(m, ownerId, true));
          ops++;
        } else if (existingStatusById.get(id) !== 'sold') {
          const payload = buildMachineFirestoreDoc(m, ownerId, false);
          delete payload.id;
          delete payload.ownerId;
          batch.update(ref, payload);
          ops++;
        }
      }
      if (ops > 0) await batch.commit();
    }

    for (const m of items) {
      await syncMachineInlinePhotosToFirestore(m, ownerId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function batchUpsertCustomersToFirestore(
  customers: CustomerLead[],
  ownerId: string
): Promise<void> {
  if (customers.length === 0) return;
  const path = 'customers';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('ownerId', '==', ownerId))
    );
    const existingStatusById = new Map<string, string>();
    existingSnap.docs.forEach((d) => {
      const status = (d.data() as Record<string, unknown>).status;
      existingStatusById.set(d.id, typeof status === 'string' ? status : '');
    });

    const items = customers.slice(0, 200);
    const CHUNK = 350;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      let ops = 0;
      for (const c of slice) {
        const id = ensureValidDocId(c.id, 'cust');
        const ref = doc(db, path, id);
        const existingStatus = existingStatusById.get(id);
        if (existingStatus === undefined) {
          batch.set(ref, buildCustomerFirestoreDoc(c, ownerId, true));
          ops++;
        } else if (existingStatus === 'won' || existingStatus === 'lost') {
          const followUpPatch: Record<string, unknown> = {
            notes: (c.notes || '').slice(0, 3000),
            updatedAt: serverTimestamp(),
          };
          if (c.nextFollowUp) followUpPatch.nextFollowUp = c.nextFollowUp.slice(0, 40);
          batch.update(ref, followUpPatch);
          ops++;
        } else {
          const payload = buildCustomerFirestoreDoc(c, ownerId, false);
          delete payload.id;
          delete payload.ownerId;
          batch.update(ref, payload);
          ops++;
        }
      }
      if (ops > 0) await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function batchUpsertRemindersToFirestore(
  reminders: MaintenanceReminder[],
  ownerId: string
): Promise<void> {
  if (reminders.length === 0) return;
  const path = 'reminders';
  try {
    const [existingRemSnap, existingMachineSnap] = await Promise.all([
      getDocs(query(collection(db, path), where('ownerId', '==', ownerId))),
      getDocs(query(collection(db, 'machines'), where('ownerId', '==', ownerId))),
    ]);
    const existingIds = new Set<string>(existingRemSnap.docs.map((d) => d.id));
    const machineIds = new Set<string>(existingMachineSnap.docs.map((d) => d.id));

    const items = reminders.slice(0, 200);
    const CHUNK = 350;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const r of slice) {
        const id = ensureValidDocId(r.id, 'rem');
        const safeMachineId =
          r.machineId && machineIds.has(ensureValidDocId(r.machineId, 'rcg'))
            ? ensureValidDocId(r.machineId, 'rcg')
            : '';
        const cleanRem = { ...r, machineId: safeMachineId };
        const ref = doc(db, path, id);
        if (!existingIds.has(id)) {
          batch.set(ref, buildReminderFirestoreDoc(cleanRem, ownerId, true));
        } else {
          const payload = buildReminderFirestoreDoc(cleanRem, ownerId, false);
          delete payload.id;
          delete payload.ownerId;
          batch.update(ref, payload);
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteMachineFromFirestore(machineId: string): Promise<void> {
  const id = ensureValidDocId(machineId, 'rcg');
  const path = `machines/${id}`;
  try {
    await deleteDoc(doc(db, 'machines', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCustomerToFirestore(
  customer: CustomerLead,
  ownerId: string
): Promise<void> {
  const id = ensureValidDocId(customer.id, 'cust');
  const ref = doc(db, 'customers', id);
  const path = `customers/${id}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildCustomerFirestoreDoc(customer, ownerId, true));
    } else {
      const payload = buildCustomerFirestoreDoc(customer, ownerId, false);
      delete payload.id;
      delete payload.ownerId;
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateCustomerInFirestore(
  customerId: string,
  patch: Partial<CustomerLead>,
  fallbackCustomer?: CustomerLead,
  ownerId?: string
): Promise<void> {
  const id = ensureValidDocId(customerId, 'cust');
  const ref = doc(db, 'customers', id);
  const path = `customers/${id}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.name !== undefined) cleanPatch.name = patch.name.trim().slice(0, 160);
  if (patch.phone !== undefined) cleanPatch.phone = patch.phone.trim().slice(0, 60);
  if (patch.company !== undefined) cleanPatch.company = patch.company.slice(0, 160);
  if (patch.city !== undefined) cleanPatch.city = patch.city.slice(0, 100);
  if (patch.interestedMachineIds !== undefined) {
    cleanPatch.interestedMachineIds = patch.interestedMachineIds.slice(0, 20);
  }
  if (patch.status !== undefined) cleanPatch.status = patch.status;
  if (patch.nextFollowUp !== undefined) cleanPatch.nextFollowUp = patch.nextFollowUp.slice(0, 40);
  if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, 3000);

  try {
    await updateDoc(ref, stripUndefinedDeep(cleanPatch));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' && fallbackCustomer && ownerId) {
      await saveCustomerToFirestore(fallbackCustomer, ownerId);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCustomerFromFirestore(customerId: string): Promise<void> {
  const id = ensureValidDocId(customerId, 'cust');
  const path = `customers/${id}`;
  try {
    await deleteDoc(doc(db, 'customers', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveReminderToFirestore(
  rem: MaintenanceReminder,
  ownerId: string
): Promise<void> {
  const id = ensureValidDocId(rem.id, 'rem');
  const ref = doc(db, 'reminders', id);
  const path = `reminders/${id}`;
  try {
    let safeMachineId = rem.machineId ? ensureValidDocId(rem.machineId, 'rcg') : '';
    if (safeMachineId) {
      const mSnap = await getDoc(doc(db, 'machines', safeMachineId)).catch(() => null);
      if (!mSnap || !mSnap.exists()) {
        safeMachineId = '';
      }
    }
    const cleanRem = { ...rem, machineId: safeMachineId };
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildReminderFirestoreDoc(cleanRem, ownerId, true));
    } else {
      const payload = buildReminderFirestoreDoc(cleanRem, ownerId, false);
      delete payload.id;
      delete payload.ownerId;
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateReminderInFirestore(
  reminderId: string,
  patch: Partial<MaintenanceReminder>,
  fallbackReminder?: MaintenanceReminder,
  ownerId?: string
): Promise<void> {
  const id = ensureValidDocId(reminderId, 'rem');
  const ref = doc(db, 'reminders', id);
  const path = `reminders/${id}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.completed !== undefined) cleanPatch.completed = Boolean(patch.completed);
  if (patch.title !== undefined) cleanPatch.title = patch.title.trim().slice(0, 200);
  if (patch.dueDate !== undefined) cleanPatch.dueDate = patch.dueDate.slice(0, 40);
  if (patch.priority !== undefined) cleanPatch.priority = patch.priority;
  if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, 1000);
  if (patch.machineId !== undefined) cleanPatch.machineId = patch.machineId.slice(0, 128);

  try {
    await updateDoc(ref, stripUndefinedDeep(cleanPatch));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' && fallbackReminder && ownerId) {
      await saveReminderToFirestore(fallbackReminder, ownerId);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteReminderFromFirestore(reminderId: string): Promise<void> {
  const id = ensureValidDocId(reminderId, 'rem');
  const path = `reminders/${id}`;
  try {
    await deleteDoc(doc(db, 'reminders', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveBaleSubscriberToFirestore(
  sub: BaleSubscriber,
  ownerId: string
): Promise<void> {
  const id = ensureValidDocId(sub.id, 'bale');
  const ref = doc(db, 'baleSubscribers', id);
  const path = `baleSubscribers/${id}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildBaleSubscriberFirestoreDoc(sub, ownerId, true));
    } else {
      const payload = buildBaleSubscriberFirestoreDoc(sub, ownerId, false);
      delete payload.id;
      delete payload.ownerId;
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateBaleSubscriberInFirestore(
  subId: string,
  patch: Partial<BaleSubscriber>,
  fallbackSub?: BaleSubscriber,
  ownerId?: string
): Promise<void> {
  const id = ensureValidDocId(subId, 'bale');
  const ref = doc(db, 'baleSubscribers', id);
  const path = `baleSubscribers/${id}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.chatId !== undefined && patch.chatId.trim()) cleanPatch.chatId = patch.chatId.trim().slice(0, 120);
  if (patch.firstName !== undefined && patch.firstName.trim()) cleanPatch.firstName = patch.firstName.trim().slice(0, 160);
  if (patch.lastName !== undefined) cleanPatch.lastName = patch.lastName.trim().slice(0, 160);
  if (patch.fullName !== undefined && patch.fullName.trim()) cleanPatch.fullName = patch.fullName.trim().slice(0, 240);
  if (patch.username !== undefined) cleanPatch.username = patch.username.trim().slice(0, 120);
  if (patch.phone !== undefined) cleanPatch.phone = patch.phone.trim().slice(0, 60);
  if (patch.startedAt !== undefined && patch.startedAt.trim()) cleanPatch.startedAt = patch.startedAt.slice(0, 64);
  if (patch.lastMessageAt !== undefined) cleanPatch.lastMessageAt = patch.lastMessageAt.slice(0, 64);
  if (patch.lastText !== undefined) cleanPatch.lastText = patch.lastText.slice(0, 1000);
  if (patch.hasStartedBot !== undefined) cleanPatch.hasStartedBot = Boolean(patch.hasStartedBot);
  if (patch.notes !== undefined) cleanPatch.notes = patch.notes.slice(0, 2000);
  if (patch.linkedCustomerId !== undefined) cleanPatch.linkedCustomerId = patch.linkedCustomerId.slice(0, 128);

  try {
    await updateDoc(ref, stripUndefinedDeep(cleanPatch));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' && fallbackSub && ownerId) {
      await saveBaleSubscriberToFirestore(fallbackSub, ownerId);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBaleSubscriberFromFirestore(subId: string): Promise<void> {
  const id = ensureValidDocId(subId, 'bale');
  const path = `baleSubscribers/${id}`;
  try {
    await deleteDoc(doc(db, 'baleSubscribers', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveBaleSendHistoryToFirestore(
  entry: BaleSendHistoryEntry,
  ownerId: string
): Promise<void> {
  const id = ensureValidDocId(entry.id, 'hist');
  const ref = doc(db, 'baleSendHistory', id);
  const path = `baleSendHistory/${id}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildBaleSendHistoryFirestoreDoc(entry, ownerId, true));
    } else {
      const payload = buildBaleSendHistoryFirestoreDoc(entry, ownerId, false);
      delete payload.id;
      delete payload.ownerId;
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateBaleSendHistoryInFirestore(
  historyId: string,
  patch: Partial<Pick<BaleSendHistoryEntry, 'category' | 'campaignLabel' | 'displayOrder' | 'pinned'>>,
  fallbackEntry?: BaleSendHistoryEntry,
  ownerId?: string
): Promise<void> {
  const id = ensureValidDocId(historyId, 'hist');
  const ref = doc(db, 'baleSendHistory', id);
  const path = `baleSendHistory/${id}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.category !== undefined) cleanPatch.category = patch.category;
  if (patch.campaignLabel !== undefined) {
    cleanPatch.campaignLabel = String(patch.campaignLabel).trim().slice(0, 120);
  }
  if (patch.displayOrder !== undefined && Number.isFinite(patch.displayOrder)) {
    cleanPatch.displayOrder = patch.displayOrder;
  }
  if (patch.pinned !== undefined) cleanPatch.pinned = Boolean(patch.pinned);

  try {
    await updateDoc(ref, stripUndefinedDeep(cleanPatch));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' && fallbackEntry && ownerId) {
      await saveBaleSendHistoryToFirestore(fallbackEntry, ownerId);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBaleSendHistoryFromFirestore(historyId: string): Promise<void> {
  const id = ensureValidDocId(historyId, 'hist');
  const path = `baleSendHistory/${id}`;
  try {
    await deleteDoc(doc(db, 'baleSendHistory', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveActivityLogToFirestore(
  entry: ActivityLogEntry,
  ownerId: string
): Promise<void> {
  const id = ensureValidDocId(entry.id, 'act');
  const ref = doc(db, 'activityLogs', id);
  const path = `activityLogs/${id}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildActivityLogFirestoreDoc(entry, ownerId));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function batchUpsertActivityLogsToFirestore(
  entries: ActivityLogEntry[],
  ownerId: string
): Promise<void> {
  if (entries.length === 0) return;
  const path = 'activityLogs';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('ownerId', '==', ownerId), limit(200))
    );
    const existingIds = new Set<string>(existingSnap.docs.map((d) => d.id));
    const toCreate = entries
      .slice(0, 120)
      .filter((e) => !existingIds.has(ensureValidDocId(e.id, 'act')));
    if (toCreate.length === 0) return;

    const CHUNK = 350;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const slice = toCreate.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const entry of slice) {
        const id = ensureValidDocId(entry.id, 'act');
        batch.set(doc(db, path, id), buildActivityLogFirestoreDoc(entry, ownerId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveBaleIncomingMessageToFirestore(
  msg: BaleIncomingMessage,
  ownerId: string
): Promise<void> {
  const id = ensureValidDocId(msg.id, 'bmsg');
  const ref = doc(db, 'baleMessages', id);
  const path = `baleMessages/${id}`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, buildBaleIncomingMessageFirestoreDoc(msg, ownerId, true));
    } else {
      const cleanPatch: Record<string, unknown> = {
        isRead: Boolean(msg.isRead),
        updatedAt: serverTimestamp(),
      };
      if (msg.phone !== undefined) cleanPatch.phone = String(msg.phone).trim().slice(0, 60);
      if (msg.linkedSubscriberId !== undefined) {
        cleanPatch.linkedSubscriberId = String(msg.linkedSubscriberId).trim().slice(0, 128);
      }
      if (msg.linkedCustomerId !== undefined) {
        cleanPatch.linkedCustomerId = String(msg.linkedCustomerId).trim().slice(0, 128);
      }
      await updateDoc(ref, stripUndefinedDeep(cleanPatch));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function batchUpsertBaleMessagesToFirestore(
  messages: BaleIncomingMessage[],
  ownerId: string
): Promise<void> {
  if (messages.length === 0) return;
  const path = 'baleMessages';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('ownerId', '==', ownerId), limit(250))
    );
    const existingIds = new Set<string>(existingSnap.docs.map((d) => d.id));
    const toCreate = messages
      .slice(0, 150)
      .filter((m) => !existingIds.has(ensureValidDocId(m.id, 'bmsg')));
    if (toCreate.length === 0) return;

    const CHUNK = 350;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const slice = toCreate.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const m of slice) {
        const id = ensureValidDocId(m.id, 'bmsg');
        batch.set(doc(db, path, id), buildBaleIncomingMessageFirestoreDoc(m, ownerId, true));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateBaleIncomingMessageInFirestore(
  msgId: string,
  patch: Partial<Pick<BaleIncomingMessage, 'isRead' | 'linkedCustomerId' | 'linkedSubscriberId' | 'phone'>>,
  fallbackMsg?: BaleIncomingMessage,
  ownerId?: string
): Promise<void> {
  const id = ensureValidDocId(msgId, 'bmsg');
  const ref = doc(db, 'baleMessages', id);
  const path = `baleMessages/${id}`;
  const cleanPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.isRead !== undefined) cleanPatch.isRead = Boolean(patch.isRead);
  if (patch.linkedCustomerId !== undefined) {
    cleanPatch.linkedCustomerId = String(patch.linkedCustomerId).trim().slice(0, 128);
  }
  if (patch.linkedSubscriberId !== undefined) {
    cleanPatch.linkedSubscriberId = String(patch.linkedSubscriberId).trim().slice(0, 128);
  }
  if (patch.phone !== undefined) {
    cleanPatch.phone = String(patch.phone).trim().slice(0, 60);
  }

  try {
    await updateDoc(ref, stripUndefinedDeep(cleanPatch));
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' && fallbackMsg && ownerId) {
      await saveBaleIncomingMessageToFirestore(fallbackMsg, ownerId);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBaleIncomingMessageFromFirestore(msgId: string): Promise<void> {
  const id = ensureValidDocId(msgId, 'bmsg');
  const path = `baleMessages/${id}`;
  try {
    await deleteDoc(doc(db, 'baleMessages', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// Initial Account Seeding + Pre-Login User Data Preservation
// ============================================================================

export async function seedMachinesAndCustomersIfEmpty(params: {
  ownerId: string;
  localMachines: Machine[];
  localCustomers: CustomerLead[];
  localReminders?: MaintenanceReminder[];
  localBaleSubscribers?: BaleSubscriber[];
  localBaleMessages?: BaleIncomingMessage[];
  localBaleSendHistory?: BaleSendHistoryEntry[];
  localActivityLog?: ActivityLogEntry[];
}): Promise<{
  seededMachines: boolean;
  seededCustomers: boolean;
  seededReminders: boolean;
  seededBaleSubscribers: boolean;
  mergedPreLoginCount: number;
}> {
  const {
    ownerId,
    localMachines,
    localCustomers,
    localReminders = [],
    localBaleSubscribers = [],
    localBaleMessages = [],
    localBaleSendHistory = [],
    localActivityLog = [],
  } = params;

  let seededMachines = false;
  let seededCustomers = false;
  let seededReminders = false;
  let seededBaleSubscribers = false;
  let mergedPreLoginCount = 0;

  // 1. Machines: seed all if empty, otherwise push any user-created non-demo local machines
  const machinesPath = 'machines';
  const existingMachineIds = new Set<string>();
  try {
    const mSnap = await getDocs(query(collection(db, machinesPath), where('ownerId', '==', ownerId)));
    mSnap.docs.forEach((d) => existingMachineIds.add(d.id));

    const machinesToUpload = mSnap.empty
      ? localMachines.slice(0, 100)
      : localMachines.filter((m) => {
          const id = ensureValidDocId(m.id, 'rcg');
          return !existingMachineIds.has(id) && !DEMO_MACHINE_IDS.has(id);
        });

    if (machinesToUpload.length > 0) {
      const batch = writeBatch(db);
      for (const m of machinesToUpload.slice(0, 100)) {
        const id = ensureValidDocId(m.id, 'rcg');
        existingMachineIds.add(id);
        batch.set(doc(db, machinesPath, id), buildMachineFirestoreDoc(m, ownerId, true));
      }
      await batch.commit();
      for (const m of machinesToUpload.slice(0, 100)) {
        await syncMachineInlinePhotosToFirestore(m, ownerId);
      }
      if (mSnap.empty) seededMachines = true;
      else mergedPreLoginCount += machinesToUpload.length;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, machinesPath);
  }

  // 2. Customers: seed all if empty, otherwise merge user-created non-demo leads
  const customersPath = 'customers';
  try {
    const cSnap = await getDocs(query(collection(db, customersPath), where('ownerId', '==', ownerId)));
    const existingCustomerIds = new Set<string>(cSnap.docs.map((d) => d.id));
    const customersToUpload = cSnap.empty
      ? localCustomers.slice(0, 100)
      : localCustomers.filter((c) => {
          const id = ensureValidDocId(c.id, 'cust');
          return !existingCustomerIds.has(id) && !DEMO_CUSTOMER_IDS.has(id);
        });

    if (customersToUpload.length > 0) {
      const batch = writeBatch(db);
      for (const c of customersToUpload.slice(0, 100)) {
        const id = ensureValidDocId(c.id, 'cust');
        batch.set(doc(db, customersPath, id), buildCustomerFirestoreDoc(c, ownerId, true));
      }
      await batch.commit();
      if (cSnap.empty) seededCustomers = true;
      else mergedPreLoginCount += customersToUpload.length;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, customersPath);
  }

  // 3. Reminders
  const remindersPath = 'reminders';
  try {
    const rSnap = await getDocs(query(collection(db, remindersPath), where('ownerId', '==', ownerId)));
    const existingReminderIds = new Set<string>(rSnap.docs.map((d) => d.id));
    const remindersToUpload = rSnap.empty
      ? localReminders.slice(0, 100)
      : localReminders.filter((r) => {
          const id = ensureValidDocId(r.id, 'rem');
          return !existingReminderIds.has(id) && !DEMO_REMINDER_IDS.has(id);
        });

    if (remindersToUpload.length > 0) {
      const batch = writeBatch(db);
      let count = 0;
      for (const r of remindersToUpload.slice(0, 100)) {
        const safeMachineId =
          r.machineId && existingMachineIds.has(ensureValidDocId(r.machineId, 'rcg'))
            ? ensureValidDocId(r.machineId, 'rcg')
            : '';
        const id = ensureValidDocId(r.id, 'rem');
        batch.set(
          doc(db, remindersPath, id),
          buildReminderFirestoreDoc({ ...r, machineId: safeMachineId }, ownerId, true)
        );
        count++;
      }
      if (count > 0) {
        await batch.commit();
        if (rSnap.empty) seededReminders = true;
        else mergedPreLoginCount += count;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, remindersPath);
  }

  // 4. Bale Subscribers (all are user-fetched/created)
  const balePath = 'baleSubscribers';
  try {
    const bSnap = await getDocs(query(collection(db, balePath), where('ownerId', '==', ownerId)));
    const existingSubIds = new Set<string>(bSnap.docs.map((d) => d.id));
    const subsToUpload = localBaleSubscribers.filter(
      (sub) => !existingSubIds.has(ensureValidDocId(sub.id, 'bale'))
    );
    if (subsToUpload.length > 0) {
      const batch = writeBatch(db);
      for (const sub of subsToUpload.slice(0, 100)) {
        const id = ensureValidDocId(sub.id, 'bale');
        batch.set(doc(db, balePath, id), buildBaleSubscriberFirestoreDoc(sub, ownerId, true));
      }
      await batch.commit();
      if (bSnap.empty) seededBaleSubscribers = true;
      else mergedPreLoginCount += subsToUpload.length;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, balePath);
  }

  // 5. Bale Send History
  const histPath = 'baleSendHistory';
  try {
    const hSnap = await getDocs(query(collection(db, histPath), where('ownerId', '==', ownerId)));
    const existingHistIds = new Set<string>(hSnap.docs.map((d) => d.id));
    const historyToUpload = localBaleSendHistory.filter(
      (h) => !existingHistIds.has(ensureValidDocId(h.id, 'hist'))
    );
    if (historyToUpload.length > 0) {
      const batch = writeBatch(db);
      for (const h of historyToUpload.slice(0, 100)) {
        const id = ensureValidDocId(h.id, 'hist');
        batch.set(doc(db, histPath, id), buildBaleSendHistoryFirestoreDoc(h, ownerId, true));
      }
      await batch.commit();
      if (!hSnap.empty) mergedPreLoginCount += historyToUpload.length;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, histPath);
  }

  // 6. Activity Logs
  const actPath = 'activityLogs';
  try {
    const aSnap = await getDocs(
      query(collection(db, actPath), where('ownerId', '==', ownerId), limit(150))
    );
    const existingActIds = new Set<string>(aSnap.docs.map((d) => d.id));
    const actsToUpload = aSnap.empty
      ? localActivityLog.slice(0, 100)
      : localActivityLog.filter((a) => {
          const id = ensureValidDocId(a.id, 'act');
          return !existingActIds.has(id) && !DEMO_ACTIVITY_IDS.has(id);
        });
    if (actsToUpload.length > 0) {
      const batch = writeBatch(db);
      for (const act of actsToUpload.slice(0, 100)) {
        const id = ensureValidDocId(act.id, 'act');
        batch.set(doc(db, actPath, id), buildActivityLogFirestoreDoc(act, ownerId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, actPath);
  }

  // 7. Bale Incoming Messages
  if (localBaleMessages.length > 0) {
    await batchUpsertBaleMessagesToFirestore(localBaleMessages, ownerId);
  }

  return {
    seededMachines,
    seededCustomers,
    seededReminders,
    seededBaleSubscribers,
    mergedPreLoginCount,
  };
}

export async function pushFullAccountSnapshotToFirestore(params: {
  fbUser: User;
  settings: AppSettings;
  fields: FieldDefinition[];
  presets: FieldPreset[];
  statuses: StatusDefinition[];
  machines: Machine[];
  customers: CustomerLead[];
  reminders: MaintenanceReminder[];
  baleSubscribers: BaleSubscriber[];
  baleMessages?: BaleIncomingMessage[];
  baleSendHistory: BaleSendHistoryEntry[];
  activityLog: ActivityLogEntry[];
}): Promise<void> {
  const {
    fbUser,
    settings,
    fields,
    presets,
    statuses,
    machines,
    customers,
    reminders,
    baleSubscribers,
    baleMessages = [],
    baleSendHistory,
    activityLog,
  } = params;
  if (!fbUser.emailVerified) return;
  const ownerId = ensureValidDocId(fbUser.uid, 'usr');

  await syncUserProfileToFirestore(fbUser, settings);
  await saveUserWorkspaceToFirestore(ownerId, {
    fields,
    presets,
    statuses,
    cardDisplayConfig: settings.cardDisplayConfig,
    customLogoDataUrl: settings.customLogoDataUrl,
  });

  await batchUpsertMachinesToFirestore(machines, ownerId);
  await batchUpsertCustomersToFirestore(customers, ownerId);
  await batchUpsertRemindersToFirestore(reminders, ownerId);

  if (baleSubscribers.length > 0) {
    await Promise.all(
      baleSubscribers.slice(0, 100).map((sub) => saveBaleSubscriberToFirestore(sub, ownerId))
    );
  }
  if (baleMessages.length > 0) {
    await batchUpsertBaleMessagesToFirestore(baleMessages, ownerId);
  }
  if (baleSendHistory.length > 0) {
    await Promise.all(
      baleSendHistory.slice(0, 100).map((h) => saveBaleSendHistoryToFirestore(h, ownerId))
    );
  }
  if (activityLog.length > 0) {
    await batchUpsertActivityLogsToFirestore(activityLog, ownerId);
  }
}

// ============================================================================
// Real-Time Firestore Subscriptions
// ============================================================================

export function subscribeMachinesRealtime(
  ownerId: string,
  onData: (machines: Machine[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'machines';
  const q = query(collection(db, path), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Machine[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: String(data.id || d.id),
          sheetRowIndex: typeof data.sheetRowIndex === 'number' ? data.sheetRowIndex : undefined,
          model: String(data.model || ''),
          brand: String(data.brand || ''),
          machineType: String(data.machineType || 'سایر'),
          statusId: String(data.statusId || 'overhauling'),
          specs: (data.specs as Machine['specs']) || {},
          photos: Array.isArray(data.photos) ? (data.photos as MachinePhoto[]) : [],
          coverPhotoId: typeof data.coverPhotoId === 'string' ? data.coverPhotoId : undefined,
          previewPhotoIds: Array.isArray(data.previewPhotoIds)
            ? (data.previewPhotoIds as string[])
            : undefined,
          photoDirectoryPath:
            typeof data.photoDirectoryPath === 'string' ? data.photoDirectoryPath : undefined,
          photoDirectoryDriveId:
            typeof data.photoDirectoryDriveId === 'string' ? data.photoDirectoryDriveId : undefined,
          driveFolderId: typeof data.driveFolderId === 'string' ? data.driveFolderId : undefined,
          beforeFolderId:
            typeof data.beforeFolderId === 'string' ? data.beforeFolderId : undefined,
          afterFolderId: typeof data.afterFolderId === 'string' ? data.afterFolderId : undefined,
          docsFolderId: typeof data.docsFolderId === 'string' ? data.docsFolderId : undefined,
          overhaulLogs: Array.isArray(data.overhaulLogs)
            ? (data.overhaulLogs as Machine['overhaulLogs'])
            : [],
          documents: Array.isArray(data.documents)
            ? (data.documents as Machine['documents'])
            : [],
          statusHistory: Array.isArray(data.statusHistory)
            ? (data.statusHistory as Machine['statusHistory'])
            : [],
          notes: String(data.notes || ''),
          soldInfo: (data.soldInfo as Machine['soldInfo']) || undefined,
          publicShare: (data.publicShare as Machine['publicShare']) || undefined,
          isDeleted: Boolean(data.isDeleted),
          deletedAt: typeof data.deletedAt === 'string' ? data.deletedAt : undefined,
          createdAt: isoFromFirestoreValue(data.createdAt),
          updatedAt: isoFromFirestoreValue(data.updatedAt),
        };
      });
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeCustomersRealtime(
  ownerId: string,
  onData: (customers: CustomerLead[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'customers';
  const q = query(collection(db, path), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CustomerLead[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: String(data.id || d.id),
          name: String(data.name || ''),
          phone: String(data.phone || ''),
          company: typeof data.company === 'string' ? data.company : undefined,
          city: typeof data.city === 'string' ? data.city : undefined,
          interestedMachineIds: Array.isArray(data.interestedMachineIds)
            ? (data.interestedMachineIds as string[])
            : [],
          status: (data.status as CustomerLead['status']) || 'new',
          nextFollowUp: typeof data.nextFollowUp === 'string' ? data.nextFollowUp : undefined,
          notes: String(data.notes || ''),
          createdAt: isoFromFirestoreValue(data.createdAt),
        };
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeRemindersRealtime(
  ownerId: string,
  onData: (reminders: MaintenanceReminder[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'reminders';
  const q = query(collection(db, path), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: MaintenanceReminder[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: String(data.id || d.id),
          machineId: String(data.machineId || ''),
          title: String(data.title || ''),
          dueDate: String(data.dueDate || ''),
          completed: Boolean(data.completed),
          priority: (data.priority as MaintenanceReminder['priority']) || 'medium',
          notes: typeof data.notes === 'string' ? data.notes : undefined,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeBaleSubscribersRealtime(
  ownerId: string,
  onData: (subscribers: BaleSubscriber[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'baleSubscribers';
  const q = query(collection(db, path), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: BaleSubscriber[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: String(data.id || d.id),
          chatId: String(data.chatId || ''),
          firstName: String(data.firstName || ''),
          lastName: typeof data.lastName === 'string' && data.lastName ? data.lastName : undefined,
          fullName: String(data.fullName || data.firstName || ''),
          username: typeof data.username === 'string' && data.username ? data.username : undefined,
          phone: typeof data.phone === 'string' && data.phone ? data.phone : undefined,
          startedAt: String(data.startedAt || isoFromFirestoreValue(data.createdAt)),
          lastMessageAt:
            typeof data.lastMessageAt === 'string' && data.lastMessageAt
              ? data.lastMessageAt
              : undefined,
          lastText: typeof data.lastText === 'string' && data.lastText ? data.lastText : undefined,
          hasStartedBot: Boolean(data.hasStartedBot),
          notes: typeof data.notes === 'string' && data.notes ? data.notes : undefined,
          linkedCustomerId:
            typeof data.linkedCustomerId === 'string' && data.linkedCustomerId
              ? data.linkedCustomerId
              : undefined,
        };
      });
      list.sort((a, b) =>
        (b.lastMessageAt || b.startedAt).localeCompare(a.lastMessageAt || a.startedAt)
      );
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeBaleSendHistoryRealtime(
  ownerId: string,
  onData: (history: BaleSendHistoryEntry[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'baleSendHistory';
  const q = query(collection(db, path), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: BaleSendHistoryEntry[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: String(data.id || d.id),
          category: (data.category as BaleSendCategory) || 'single_contact',
          campaignLabel:
            typeof data.campaignLabel === 'string' && data.campaignLabel
              ? data.campaignLabel
              : undefined,
          machines: Array.isArray(data.machines)
            ? (data.machines as BaleSendHistoryMachineItem[])
            : [],
          recipients: Array.isArray(data.recipients)
            ? (data.recipients as BaleSendHistoryRecipientItem[])
            : [],
          captionPreview: String(data.captionPreview || ''),
          totalSent: typeof data.totalSent === 'number' ? data.totalSent : 0,
          totalFailed: typeof data.totalFailed === 'number' ? data.totalFailed : 0,
          totalPhotos: typeof data.totalPhotos === 'number' ? data.totalPhotos : 0,
          status:
            data.status === 'partial' || data.status === 'failed' ? data.status : 'success',
          source:
            data.source === 'bale_settings' || data.source === 'share_wizard'
              ? data.source
              : 'machines_list',
          displayOrder: typeof data.displayOrder === 'number' ? data.displayOrder : 0,
          pinned: Boolean(data.pinned),
          sentAt: String(data.sentAt || isoFromFirestoreValue(data.createdAt)),
        };
      });
      list.sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
        return b.sentAt.localeCompare(a.sentAt);
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeActivityLogsRealtime(
  ownerId: string,
  onData: (logs: ActivityLogEntry[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'activityLogs';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ActivityLogEntry[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: String(data.id || d.id),
          machineId: typeof data.machineId === 'string' && data.machineId ? data.machineId : undefined,
          machineModel:
            typeof data.machineModel === 'string' && data.machineModel
              ? data.machineModel
              : undefined,
          action: String(data.action || ''),
          details: String(data.details || ''),
          timestamp: String(data.timestamp || isoFromFirestoreValue(data.createdAt)),
          user: String(data.user || 'کاربر RCG'),
        };
      });
      list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeBaleMessagesRealtime(
  ownerId: string,
  onData: (messages: BaleIncomingMessage[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'baleMessages';
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: BaleIncomingMessage[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const rawType = String(data.messageType || 'text');
        const messageType: BaleIncomingMessage['messageType'] =
          rawType === 'contact' || rawType === 'photo' || rawType === 'document' || rawType === 'other'
            ? rawType
            : 'text';
        return {
          id: String(data.id || d.id),
          updateId: typeof data.updateId === 'number' ? data.updateId : 0,
          messageId: typeof data.messageId === 'number' ? data.messageId : undefined,
          chatId: String(data.chatId || ''),
          senderName: String(data.senderName || 'کاربر بله'),
          username: typeof data.username === 'string' && data.username ? data.username : undefined,
          phone: typeof data.phone === 'string' && data.phone ? data.phone : undefined,
          text: String(data.text || ''),
          messageType,
          receivedAt: String(data.receivedAt || isoFromFirestoreValue(data.createdAt)),
          isRead: Boolean(data.isRead),
          linkedSubscriberId:
            typeof data.linkedSubscriberId === 'string' && data.linkedSubscriberId
              ? data.linkedSubscriberId
              : undefined,
          linkedCustomerId:
            typeof data.linkedCustomerId === 'string' && data.linkedCustomerId
              ? data.linkedCustomerId
              : undefined,
        };
      });
      list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}
