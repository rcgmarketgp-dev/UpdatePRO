import { create } from 'zustand';
import { User } from 'firebase/auth';
import {
  ActivityLogEntry,
  AppSettings,
  AuthUser,
  BaleIncomingMessage,
  BaleSendCategory,
  BaleSendHistoryEntry,
  BaleSendHistoryRecipientItem,
  BaleSubscriber,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MachineDocument,
  MachinePhoto,
  MaintenanceReminder,
  NavPage,
  OverhaulLogEntry,
  StatusDefinition,
  StatusHistoryEntry,
  SyncConflict,
  SyncQueueItem,
  ToastItem,
} from '../types';
import { canAccessPage, firstAllowedPage } from '../utils/permissions';
import {
  fetchAuthSession,
  logoutSession,
  setInMemoryAuthToken,
  setUnauthorizedHandler,
} from '../services/authService';
import {
  createBaleSendHistoryApi,
  createCustomerApi,
  createMachineApi,
  createReminderApi,
  deleteBaleMessageApi,
  deleteBaleSendHistoryApi,
  deleteBaleSubscriberApi,
  deleteCustomerApi,
  deleteMachineApi,
  deleteReminderApi,
  fetchWorkspaceBootstrapApi,
  logActivityApi,
  subscribeWorkspaceLiveStream,
  syncFullSnapshotApi,
  updateBaleSendHistoryApi,
  updateCustomerApi,
  updateMachineApi,
  updateReminderApi,
  updateWorkspaceSchemaApi,
  updateWorkspaceSettingsApi,
  upsertBaleMessagesBatchApi,
  upsertBaleSubscribersBatchApi,
} from '../services/workspaceApiService';
import {
  DEFAULT_FIELDS,
  DEFAULT_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_STATUSES,
  DEMO_ACTIVITY,
  DEMO_CUSTOMERS,
  DEMO_MACHINES,
  DEMO_REMINDERS,
} from '../utils/defaults';
import {
  enqueueSyncItem,
  getSyncQueue,
  loadSnapshot,
  removeSyncItem,
  saveSnapshot,
} from '../services/offlineDb';
import {
  getAccessToken,
  googleLogout,
  googleSignIn,
  initAuth,
  invalidateAccessToken,
} from '../services/googleAuth';
import {
  ensureMachineFolders,
  ensureRootRCGFolder,
  listMachineDrivePhotos,
  trashDriveFile,
  uploadFileToDrive,
} from '../services/driveService';
import {
  deleteMachineRowFromSheet,
  fetchMachinesFromSheet,
  findOrCreateRCGSpreadsheet,
  pushAllMachinesToSheet,
  syncHeadersToSheet,
  upsertMachineToSheet,
} from '../services/sheetsService';
import { buildBackupPayload, saveBackupToDriveFolder } from '../services/backupService';
import { fetchBaleIncomingMessages } from '../services/baleService';
import { auth, formatFriendlyFirestoreError } from '../services/firebase';
import {
  batchUpsertBaleMessagesToFirestore,
  batchUpsertCustomersToFirestore,
  batchUpsertMachinesToFirestore,
  batchUpsertRemindersToFirestore,
  deleteBaleIncomingMessageFromFirestore,
  deleteBaleSendHistoryFromFirestore,
  deleteBaleSubscriberFromFirestore,
  deleteCustomerFromFirestore,
  deleteMachineFromFirestore,
  deleteMachinePhotoBlobFromFirestore,
  deleteReminderFromFirestore,
  fetchUserPrivateProfile,
  fetchUserWorkspaceFromFirestore,
  hydrateMachineInlinePhotos,
  mergeRemoteMachinesWithLocalPhotos,
  pushFullAccountSnapshotToFirestore,
  resetFirestoreSyncSessionCaches,
  saveActivityLogToFirestore,
  saveBaleSendHistoryToFirestore,
  saveBaleSubscriberToFirestore,
  saveCustomerToFirestore,
  saveMachineToFirestore,
  saveReminderToFirestore,
  saveUserWorkspaceToFirestore,
  seedMachinesAndCustomersIfEmpty,
  subscribeActivityLogsRealtime,
  subscribeBaleMessagesRealtime,
  subscribeBaleSendHistoryRealtime,
  subscribeBaleSubscribersRealtime,
  subscribeCustomersRealtime,
  subscribeMachinesRealtime,
  subscribeRemindersRealtime,
  syncUserProfileToFirestore,
  updateBaleIncomingMessageInFirestore,
  updateBaleSendHistoryInFirestore,
  updateBaleSubscriberInFirestore,
  updateCustomerInFirestore,
  updateMachineFieldsInFirestore,
  updateReminderInFirestore,
} from '../services/firestoreService';

export type SettingsTab = 'appearance' | 'catalog' | 'messaging' | 'integrations' | 'system';

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  onConfirm: () => Promise<void> | void;
}

interface AppState {
  hydrated: boolean;
  authChecked: boolean;
  bootstrapRequired: boolean;
  authUser: AuthUser | null;
  workspaceLoading: boolean;
  user: { name: string; email: string; photoURL?: string } | null;
  firebaseUid: string | null;
  firestoreReady: boolean;
  hasWorkspaceToken: boolean;
  isDemoMode: boolean;
  needsAuth: boolean;
  isSigningIn: boolean;
  isSyncing: boolean;
  lastSyncedAt?: string;
  syncError?: string;
  conflict: SyncConflict | null;
  syncQueue: SyncQueueItem[];

  machines: Machine[];
  fields: FieldDefinition[];
  presets: FieldPreset[];
  statuses: StatusDefinition[];
  customers: CustomerLead[];
  reminders: MaintenanceReminder[];
  baleSubscribers: BaleSubscriber[];
  baleMessages: BaleIncomingMessage[];
  baleSendHistory: BaleSendHistoryEntry[];
  activityLog: ActivityLogEntry[];
  settings: AppSettings;

  activePage: NavPage;
  settingsActiveTab: SettingsTab;
  selectedMachineId: string | null;
  globalSearch: string;
  toasts: ToastItem[];
  confirmDialog: ConfirmDialogState | null;

  // Modals
  machineFormModal: { open: boolean; editingId?: string };
  excelImportOpen: boolean;
  shareWizardMachineId: string | null;
  qrLabelMachineId: string | null;
  baleQuickSendModal: {
    open: boolean;
    machineIds: string[];
    prefillRecipients?: Array<{
      chatId: string;
      name: string;
      phone?: string;
      targetType: BaleSendHistoryRecipientItem['targetType'];
    }>;
    prefillCaption?: string;
    prefillCategory?: BaleSendCategory;
    prefillCampaignLabel?: string;
  };

  // Actions
  checkAuthSession: () => Promise<void>;
  completeAuthSession: (user: AuthUser, token?: string | null) => Promise<void>;
  updateCurrentAuthUser: (user: AuthUser) => void;
  logoutAuth: (opts?: { silent?: boolean; message?: string }) => Promise<void>;
  loadSharedWorkspaceFromServer: (opts?: { silent?: boolean }) => Promise<void>;
  hydrate: () => Promise<void>;
  persistLocal: () => Promise<void>;
  initGoogleAuthListener: () => () => void;
  signInWithGoogle: () => Promise<void>;
  signOutGoogle: () => Promise<void>;
  saveAllToAccount: () => Promise<void>;
  syncNow: (forceDirection?: 'pull' | 'push') => Promise<void>;
  resolveConflict: (choice: 'local' | 'remote') => Promise<void>;

  setActivePage: (page: NavPage, machineId?: string | null) => void;
  setSettingsActiveTab: (tab: SettingsTab) => void;
  openSettingsTab: (tab: SettingsTab) => void;
  setGlobalSearch: (q: string) => void;

  addToast: (message: string, type?: ToastItem['type'], undoAction?: () => void) => void;
  removeToast: (id: string) => void;
  openConfirm: (dialog: ConfirmDialogState) => void;
  closeConfirm: () => void;

  openMachineForm: (editingId?: string) => void;
  closeMachineForm: () => void;
  setExcelImportOpen: (open: boolean) => void;
  setShareWizardMachineId: (id: string | null) => void;
  setQrLabelMachineId: (id: string | null) => void;
  openBaleQuickSend: (
    machineIds: string[],
    opts?: {
      prefillRecipients?: Array<{
        chatId: string;
        name: string;
        phone?: string;
        targetType: BaleSendHistoryRecipientItem['targetType'];
      }>;
      prefillCaption?: string;
      prefillCategory?: BaleSendCategory;
      prefillCampaignLabel?: string;
    }
  ) => void;
  closeBaleQuickSend: () => void;

  // Machine CRUD
  addMachine: (machineInput: Omit<Machine, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Machine>;
  updateMachine: (id: string, patch: Partial<Machine>, logLabel?: string) => Promise<void>;
  changeMachineStatus: (
    id: string,
    toStatusId: string,
    soldDetails?: { price: number; buyer: string; date: string; note?: string }
  ) => Promise<void>;
  duplicateMachine: (id: string) => Promise<void>;
  softDeleteMachine: (id: string) => Promise<void>;
  restoreMachine: (id: string) => Promise<void>;
  permanentlyDeleteMachine: (id: string) => Promise<void>;

  // Photos & Overhaul Logs & Docs
  uploadMachinePhoto: (
    machineId: string,
    blob: Blob,
    dataUrl: string,
    fileName: string,
    category: 'before' | 'after' | 'other'
  ) => Promise<void>;
  deleteMachinePhoto: (machineId: string, photoId: string) => Promise<void>;
  reloadDrivePhotos: (machineId: string) => Promise<void>;
  addOverhaulLog: (machineId: string, entry: Omit<OverhaulLogEntry, 'id'>) => Promise<void>;
  deleteOverhaulLog: (machineId: string, logId: string) => Promise<void>;
  uploadMachineDocument: (machineId: string, file: File, dataUrl: string) => Promise<void>;
  deleteMachineDocument: (machineId: string, docId: string) => Promise<void>;

  // Dynamic Fields & Presets & Statuses
  setFields: (fields: FieldDefinition[]) => Promise<void>;
  addPreset: (preset: Omit<FieldPreset, 'id'>) => void;
  deletePreset: (id: string) => void;
  addCustomStatus: (status: Omit<StatusDefinition, 'id' | 'order'>) => void;
  deleteCustomStatus: (id: string) => void;

  // CRM & Reminders & Bale Subscribers
  addCustomer: (customer: Omit<CustomerLead, 'id' | 'createdAt'>) => CustomerLead;
  updateCustomer: (id: string, patch: Partial<CustomerLead>) => void;
  deleteCustomer: (id: string) => void;
  addReminder: (rem: Omit<MaintenanceReminder, 'id'>) => void;
  toggleReminder: (id: string) => void;
  deleteReminder: (id: string) => void;
  mergeBaleSubscribers: (incoming: BaleSubscriber[]) => { added: number; updated: number; total: number };
  upsertBaleSubscriber: (
    input: Omit<BaleSubscriber, 'id' | 'startedAt' | 'hasStartedBot'> & {
      id?: string;
      startedAt?: string;
      hasStartedBot?: boolean;
    }
  ) => BaleSubscriber;
  updateBaleSubscriber: (id: string, patch: Partial<BaleSubscriber>) => void;
  deleteBaleSubscriber: (id: string) => void;
  mergeBaleIncomingMessages: (incoming: BaleIncomingMessage[]) => { added: number; total: number };
  syncBaleBotUpdates: (opts?: { silent?: boolean }) => Promise<{
    subscribersAdded: number;
    messagesAdded: number;
  }>;
  markBaleMessageRead: (id: string) => void;
  markAllBaleMessagesRead: () => void;
  deleteBaleIncomingMessage: (id: string) => void;
  addBaleSendHistory: (
    input: Omit<BaleSendHistoryEntry, 'id' | 'displayOrder' | 'sentAt'> & {
      sentAt?: string;
      displayOrder?: number;
    }
  ) => BaleSendHistoryEntry;
  updateBaleSendHistory: (
    id: string,
    patch: Partial<Pick<BaleSendHistoryEntry, 'category' | 'campaignLabel' | 'displayOrder' | 'pinned'>>
  ) => void;
  moveBaleSendHistoryOrder: (id: string, direction: 'up' | 'down') => void;
  deleteBaleSendHistory: (id: string) => void;

  // Settings & Backup
  updateSettings: (patch: Partial<AppSettings>) => void;
  restoreFromBackup: (
    mode: 'merge' | 'replace',
    data: {
      machines: Machine[];
      fields?: FieldDefinition[];
      presets?: FieldPreset[];
      statuses?: StatusDefinition[];
      customers?: CustomerLead[];
      reminders?: MaintenanceReminder[];
      settings?: AppSettings;
    }
  ) => Promise<void>;
  triggerDriveBackup: () => Promise<void>;
  logActivity: (action: string, details: string, machineId?: string, machineModel?: string) => void;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

let activeFirestoreUid: string | null = null;
let unsubMachines: (() => void) | null = null;
let unsubCustomers: (() => void) | null = null;
let unsubReminders: (() => void) | null = null;
let unsubBaleSubscribers: (() => void) | null = null;
let unsubBaleMessages: (() => void) | null = null;
let unsubBaleSendHistory: (() => void) | null = null;
let unsubActivityLogs: (() => void) | null = null;
let lastFirestoreErrorToastAt = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistWaiters: Array<() => void> = [];
let settingsSyncTimer: ReturnType<typeof setTimeout> | null = null;
let workspaceSyncTimer: ReturnType<typeof setTimeout> | null = null;
let serverSnapshotPushTimer: ReturnType<typeof setTimeout> | null = null;
let unsubWorkspaceStream: (() => void) | null = null;
let workspaceRefreshTimer: ReturnType<typeof setTimeout> | null = null;

function stopWorkspaceStream(): void {
  unsubWorkspaceStream?.();
  unsubWorkspaceStream = null;
  if (workspaceRefreshTimer) {
    clearTimeout(workspaceRefreshTimer);
    workspaceRefreshTimer = null;
  }
}

function scheduleServerSnapshotSync(get: () => AppState): void {
  if (!get().authUser?.isAdmin) return;
  if (serverSnapshotPushTimer) clearTimeout(serverSnapshotPushTimer);
  serverSnapshotPushTimer = setTimeout(() => {
    serverSnapshotPushTimer = null;
    const s = get();
    if (!s.authUser?.isAdmin) return;
    void syncFullSnapshotApi({
      machines: s.machines,
      fields: s.fields,
      presets: s.presets,
      statuses: s.statuses,
      customers: s.customers,
      reminders: s.reminders,
      baleSubscribers: s.baleSubscribers,
      baleMessages: s.baleMessages,
      baleSendHistory: s.baleSendHistory,
      activityLog: s.activityLog,
      settings: s.settings,
    }).catch(() => undefined);
  }, 600);
}

function notifyApiMutationError(
  err: unknown,
  addToast: (message: string, type?: ToastItem['type']) => void
): void {
  const msg = err instanceof Error ? err.message : 'خطا در ذخیره‌سازی اطلاعات روی سرور';
  addToast(msg, 'error');
}

function stopFirestoreListeners(): void {
  unsubMachines?.();
  unsubCustomers?.();
  unsubReminders?.();
  unsubBaleSubscribers?.();
  unsubBaleMessages?.();
  unsubBaleSendHistory?.();
  unsubActivityLogs?.();
  unsubMachines = null;
  unsubCustomers = null;
  unsubReminders = null;
  unsubBaleSubscribers = null;
  unsubBaleMessages = null;
  unsubBaleSendHistory = null;
  unsubActivityLogs = null;
  activeFirestoreUid = null;
  resetFirestoreSyncSessionCaches();
}

function notifyFirestoreError(
  err: unknown,
  addToast: (message: string, type?: ToastItem['type']) => void
): void {
  console.error('Firestore operation error:', err);
  const now = Date.now();
  if (now - lastFirestoreErrorToastAt < 5000) return;
  lastFirestoreErrorToastAt = now;
  const friendly = formatFriendlyFirestoreError(err);
  addToast(friendly.message, 'error');
}

function getVerifiedFirebaseUid(): string | null {
  const current = auth.currentUser;
  if (!current || !current.emailVerified) return null;
  return current.uid;
}

function scheduleWorkspaceSync(get: () => AppState): void {
  const s = get();
  if (s.authUser?.isAdmin) {
    void updateWorkspaceSchemaApi({
      fields: s.fields,
      presets: s.presets,
      statuses: s.statuses,
    }).catch(() => undefined);
  }
  const current = auth.currentUser;
  if (!current?.emailVerified || !s.authUser?.isAdmin) return;
  if (workspaceSyncTimer) clearTimeout(workspaceSyncTimer);
  workspaceSyncTimer = setTimeout(() => {
    workspaceSyncTimer = null;
    const activeUser = auth.currentUser;
    if (!activeUser?.emailVerified) return;
    const cur = get();
    saveUserWorkspaceToFirestore(activeUser.uid, {
      fields: cur.fields,
      presets: cur.presets,
      statuses: cur.statuses,
      cardDisplayConfig: cur.settings.cardDisplayConfig,
      customLogoDataUrl: cur.settings.customLogoDataUrl,
    }).catch((err) => notifyFirestoreError(err, cur.addToast));
  }, 450);
}

async function startFirestoreListeners(
  fbUser: User,
  get: () => AppState,
  set: (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void
): Promise<void> {
  if (!fbUser.emailVerified) return;
  if (
    activeFirestoreUid === fbUser.uid &&
    unsubMachines &&
    unsubCustomers &&
    unsubBaleSubscribers &&
    unsubBaleMessages &&
    unsubBaleSendHistory &&
    unsubActivityLogs
  ) {
    return;
  }

  stopFirestoreListeners();
  activeFirestoreUid = fbUser.uid;

  try {
    const [remoteProfile, remoteWorkspace] = await Promise.all([
      fetchUserPrivateProfile(fbUser.uid).catch(() => null),
      fetchUserWorkspaceFromFirestore(fbUser.uid).catch(() => null),
    ]);
    if (activeFirestoreUid !== fbUser.uid) return;

    if (remoteProfile) {
      const currentSettings = get().settings;
      const mergedSettings: AppSettings = {
        ...currentSettings,
        companyName:
          currentSettings.companyName && currentSettings.companyName !== DEFAULT_SETTINGS.companyName
            ? currentSettings.companyName
            : remoteProfile.companyName || currentSettings.companyName,
        contactPhone:
          currentSettings.contactPhone && currentSettings.contactPhone !== DEFAULT_SETTINGS.contactPhone
            ? currentSettings.contactPhone
            : remoteProfile.contactPhone || currentSettings.contactPhone,
        contactAddress:
          currentSettings.contactAddress &&
          currentSettings.contactAddress !== DEFAULT_SETTINGS.contactAddress
            ? currentSettings.contactAddress
            : remoteProfile.contactAddress || currentSettings.contactAddress,
        companyTagline:
          currentSettings.companyTagline &&
          currentSettings.companyTagline !== DEFAULT_SETTINGS.companyTagline
            ? currentSettings.companyTagline
            : remoteProfile.companyTagline || currentSettings.companyTagline,
        shareCaptionTemplate:
          currentSettings.shareCaptionTemplate || remoteProfile.shareCaptionTemplate,
        emailSubjectTemplate:
          currentSettings.emailSubjectTemplate || remoteProfile.emailSubjectTemplate,
        spreadsheetId: currentSettings.spreadsheetId || remoteProfile.spreadsheetId,
        spreadsheetName: remoteProfile.spreadsheetName || currentSettings.spreadsheetName,
        sheetTabName: remoteProfile.sheetTabName || currentSettings.sheetTabName,
        driveRootFolderId: currentSettings.driveRootFolderId || remoteProfile.driveRootFolderId,
        driveRootFolderName: remoteProfile.driveRootFolderName || currentSettings.driveRootFolderName,
        autoBackupSchedule: remoteProfile.autoBackupSchedule || currentSettings.autoBackupSchedule,
        lastBackupAt: remoteProfile.lastBackupAt || currentSettings.lastBackupAt,
        notificationsEnabled:
          typeof remoteProfile.notificationsEnabled === 'boolean'
            ? remoteProfile.notificationsEnabled
            : currentSettings.notificationsEnabled,
        themeMode:
          currentSettings.themeMode !== DEFAULT_SETTINGS.themeMode
            ? currentSettings.themeMode
            : remoteProfile.themeMode || currentSettings.themeMode,
        colorTheme:
          currentSettings.colorTheme !== DEFAULT_SETTINGS.colorTheme
            ? currentSettings.colorTheme
            : remoteProfile.colorTheme || currentSettings.colorTheme,
        layoutStyle:
          currentSettings.layoutStyle !== DEFAULT_SETTINGS.layoutStyle
            ? currentSettings.layoutStyle
            : remoteProfile.layoutStyle || currentSettings.layoutStyle,
        fontSize:
          currentSettings.fontSize !== DEFAULT_SETTINGS.fontSize
            ? currentSettings.fontSize
            : remoteProfile.fontSize || currentSettings.fontSize,
        density:
          currentSettings.density !== DEFAULT_SETTINGS.density
            ? currentSettings.density
            : remoteProfile.density || currentSettings.density,
        calendar:
          currentSettings.calendar !== DEFAULT_SETTINGS.calendar
            ? currentSettings.calendar
            : remoteProfile.calendar || currentSettings.calendar,
        currency:
          currentSettings.currency !== DEFAULT_SETTINGS.currency
            ? currentSettings.currency
            : remoteProfile.currency || currentSettings.currency,
      };
      set({ settings: mergedSettings });
    }

    if (remoteWorkspace) {
      const s = get();
      const nextPatch: Partial<AppState> = {};
      if (remoteWorkspace.fields && remoteWorkspace.fields.length > 0) {
        const remoteKeys = new Set(remoteWorkspace.fields.map((f) => f.key));
        const extraLocalFields = s.fields.filter((f) => !remoteKeys.has(f.key));
        nextPatch.fields = [...remoteWorkspace.fields, ...extraLocalFields].map((f, idx) => ({
          ...f,
          order: idx,
        }));
      }
      if (remoteWorkspace.presets && remoteWorkspace.presets.length > 0) {
        const remoteIds = new Set(remoteWorkspace.presets.map((p) => p.id));
        const extraLocalPresets = s.presets.filter((p) => !remoteIds.has(p.id));
        nextPatch.presets = [...remoteWorkspace.presets, ...extraLocalPresets];
      }
      if (remoteWorkspace.statuses && remoteWorkspace.statuses.length > 0) {
        const remoteStatusIds = new Set(remoteWorkspace.statuses.map((st) => st.id));
        const extraLocalStatuses = s.statuses.filter((st) => !remoteStatusIds.has(st.id));
        nextPatch.statuses = [...remoteWorkspace.statuses, ...extraLocalStatuses];
      }
      if (remoteWorkspace.cardDisplayConfig || remoteWorkspace.customLogoDataUrl) {
        nextPatch.settings = {
          ...s.settings,
          cardDisplayConfig:
            remoteWorkspace.cardDisplayConfig || s.settings.cardDisplayConfig,
          customLogoDataUrl:
            s.settings.customLogoDataUrl || remoteWorkspace.customLogoDataUrl,
        };
      }
      if (Object.keys(nextPatch).length > 0) {
        set(nextPatch);
      }
    }

    await syncUserProfileToFirestore(fbUser, get().settings);
    if (activeFirestoreUid !== fbUser.uid) return;

    await saveUserWorkspaceToFirestore(fbUser.uid, {
      fields: get().fields,
      presets: get().presets,
      statuses: get().statuses,
      cardDisplayConfig: get().settings.cardDisplayConfig,
      customLogoDataUrl: get().settings.customLogoDataUrl,
    });
    if (activeFirestoreUid !== fbUser.uid) return;

    await seedMachinesAndCustomersIfEmpty({
      ownerId: fbUser.uid,
      localMachines: get().machines,
      localCustomers: get().customers,
      localReminders: get().reminders,
      localBaleSubscribers: get().baleSubscribers,
      localBaleMessages: get().baleMessages,
      localBaleSendHistory: get().baleSendHistory,
      localActivityLog: get().activityLog,
    });
    if (activeFirestoreUid !== fbUser.uid) return;

    unsubMachines = subscribeMachinesRealtime(
      fbUser.uid,
      (remoteMachines) => {
        const merged = mergeRemoteMachinesWithLocalPhotos(remoteMachines, get().machines);
        set({
          machines: merged,
          firestoreReady: true,
          syncError: undefined,
          lastSyncedAt: new Date().toISOString(),
        });
        void get().persistLocal();
        scheduleServerSnapshotSync(get);

        // Hydrate any inline photos saved in /machines/{id}/photos/{photoId}
        if (merged.some((m) => m.photos.some((p) => !p.url && !p.driveFileId))) {
          void hydrateMachineInlinePhotos(merged, fbUser.uid).then((hydrated) => {
            if (activeFirestoreUid !== fbUser.uid) return;
            set((state) => ({
              machines: mergeRemoteMachinesWithLocalPhotos(state.machines, hydrated),
            }));
            void get().persistLocal();
            scheduleServerSnapshotSync(get);
          });
        }
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );

    unsubCustomers = subscribeCustomersRealtime(
      fbUser.uid,
      (remoteCustomers) => {
        set({ customers: remoteCustomers });
        void get().persistLocal();
        scheduleServerSnapshotSync(get);
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );

    unsubReminders = subscribeRemindersRealtime(
      fbUser.uid,
      (remoteReminders) => {
        set({ reminders: remoteReminders });
        void get().persistLocal();
        scheduleServerSnapshotSync(get);
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );

    unsubBaleSubscribers = subscribeBaleSubscribersRealtime(
      fbUser.uid,
      (remoteSubscribers) => {
        set({ baleSubscribers: remoteSubscribers });
        void get().persistLocal();
        scheduleServerSnapshotSync(get);
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );

    unsubBaleMessages = subscribeBaleMessagesRealtime(
      fbUser.uid,
      (remoteMessages) => {
        set({ baleMessages: remoteMessages });
        void get().persistLocal();
        scheduleServerSnapshotSync(get);
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );

    unsubBaleSendHistory = subscribeBaleSendHistoryRealtime(
      fbUser.uid,
      (remoteHistory) => {
        set({ baleSendHistory: remoteHistory });
        void get().persistLocal();
        scheduleServerSnapshotSync(get);
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );

    unsubActivityLogs = subscribeActivityLogsRealtime(
      fbUser.uid,
      (remoteLogs) => {
        if (remoteLogs.length > 0) {
          set({ activityLog: remoteLogs });
          void get().persistLocal();
        }
      },
      (err) => notifyFirestoreError(err, get().addToast)
    );
  } catch (err) {
    const friendly = formatFriendlyFirestoreError(err);
    set({ syncError: friendly.message });
    notifyFirestoreError(err, get().addToast);
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  hydrated: false,
  authChecked: false,
  bootstrapRequired: false,
  authUser: null,
  workspaceLoading: false,
  user: null,
  firebaseUid: null,
  firestoreReady: false,
  hasWorkspaceToken: false,
  isDemoMode: true,
  needsAuth: false,
  isSigningIn: false,
  isSyncing: false,
  conflict: null,
  syncQueue: [],

  machines: [],
  fields: DEFAULT_FIELDS,
  presets: DEFAULT_PRESETS,
  statuses: DEFAULT_STATUSES,
  customers: [],
  reminders: [],
  baleSubscribers: [],
  baleMessages: [],
  baleSendHistory: [],
  activityLog: [],
  settings: DEFAULT_SETTINGS,

  activePage: 'dashboard',
  settingsActiveTab: 'appearance',
  selectedMachineId: null,
  globalSearch: '',
  toasts: [],
  confirmDialog: null,

  machineFormModal: { open: false },
  excelImportOpen: false,
  shareWizardMachineId: null,
  qrLabelMachineId: null,
  baleQuickSendModal: { open: false, machineIds: [] },

  checkAuthSession: async () => {
    setUnauthorizedHandler(() => {
      if (get().authUser) {
        void get().logoutAuth({
          silent: false,
          message: 'نشست شما منقضی یا توسط مدیر غیرفعال شد. لطفاً دوباره وارد شوید.',
        });
      }
    });

    try {
      const session = await fetchAuthSession();
      if (session.authenticated && session.user) {
        await get().completeAuthSession(session.user, null);
      } else {
        set({
          authUser: null,
          bootstrapRequired: Boolean(session.bootstrapRequired),
          authChecked: true,
          hydrated: true,
        });
      }
    } catch {
      set({
        authUser: null,
        authChecked: true,
        hydrated: true,
      });
    }
  },

  completeAuthSession: async (authUser, token) => {
    if (token) {
      setInMemoryAuthToken(token);
    }
    const curPage = get().activePage;
    const nextPage = canAccessPage(authUser, curPage) ? curPage : firstAllowedPage(authUser);

    set({
      authUser,
      bootstrapRequired: false,
      authChecked: true,
      activePage: nextPage,
    });

    await get().loadSharedWorkspaceFromServer({ silent: false });

    stopWorkspaceStream();
    unsubWorkspaceStream = subscribeWorkspaceLiveStream(
      (reason) => {
        if (reason === 'session_revoked') {
          void get().checkAuthSession();
          return;
        }
        if (workspaceRefreshTimer) clearTimeout(workspaceRefreshTimer);
        workspaceRefreshTimer = setTimeout(() => {
          workspaceRefreshTimer = null;
          if (get().authUser) {
            void get().loadSharedWorkspaceFromServer({ silent: true });
          }
        }, 350);
      },
      () => {
        void get().logoutAuth({
          silent: false,
          message: 'نشست کاربری شما باطل شد. لطفاً مجدداً وارد شوید.',
        });
      }
    );
  },

  updateCurrentAuthUser: (authUser) => {
    const curPage = get().activePage;
    const nextPage = canAccessPage(authUser, curPage) ? curPage : firstAllowedPage(authUser);
    set({ authUser, activePage: nextPage });
  },

  logoutAuth: async (opts) => {
    stopWorkspaceStream();
    stopFirestoreListeners();
    await logoutSession().catch(() => undefined);
    set({
      authUser: null,
      authChecked: true,
      machines: [],
      customers: [],
      reminders: [],
      baleSubscribers: [],
      baleMessages: [],
      baleSendHistory: [],
      activityLog: [],
      activePage: 'dashboard',
      selectedMachineId: null,
      machineFormModal: { open: false },
      excelImportOpen: false,
      shareWizardMachineId: null,
      qrLabelMachineId: null,
      baleQuickSendModal: { open: false, machineIds: [] },
      confirmDialog: null,
    });
    if (!opts?.silent) {
      get().addToast(opts?.message || 'خروج از حساب کاربری انجام شد.', 'info');
    }
  },

  loadSharedWorkspaceFromServer: async (opts) => {
    if (!get().authUser) return;
    if (!opts?.silent) set({ workspaceLoading: true });
    try {
      const data = await fetchWorkspaceBootstrapApi();
      const prevSettings = get().settings;
      const mergedSettings: AppSettings = {
        ...DEFAULT_SETTINGS,
        ...data.settings,
        themeMode: prevSettings.themeMode || data.settings.themeMode || DEFAULT_SETTINGS.themeMode,
      };
      set({
        machines: Array.isArray(data.machines) ? data.machines : [],
        fields: data.fields?.length ? data.fields : DEFAULT_FIELDS,
        presets: data.presets?.length ? data.presets : DEFAULT_PRESETS,
        statuses: data.statuses?.length ? data.statuses : DEFAULT_STATUSES,
        customers: Array.isArray(data.customers) ? data.customers : [],
        reminders: Array.isArray(data.reminders) ? data.reminders : [],
        baleSubscribers: Array.isArray(data.baleSubscribers) ? data.baleSubscribers : [],
        baleMessages: Array.isArray(data.baleMessages) ? data.baleMessages : [],
        baleSendHistory: Array.isArray(data.baleSendHistory) ? data.baleSendHistory : [],
        activityLog: Array.isArray(data.activityLog) ? data.activityLog : [],
        settings: mergedSettings,
        lastSyncedAt: data.syncedAt,
        hydrated: true,
        workspaceLoading: false,
      });
    } catch (err) {
      set({ hydrated: true, workspaceLoading: false });
      if (!opts?.silent) {
        notifyApiMutationError(err, get().addToast);
      }
    }
  },

  hydrate: async () => {
    const queue = await getSyncQueue();
    set({ syncQueue: queue });
    await get().checkAuthSession();
  },

  persistLocal: () => {
    return new Promise<void>((resolve) => {
      if (!get().authUser?.isAdmin) {
        resolve();
        return;
      }
      persistWaiters.push(resolve);
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = setTimeout(async () => {
        persistTimer = null;
        const waiters = persistWaiters.splice(0, persistWaiters.length);
        try {
          const s = get();
          if (s.authUser?.isAdmin) {
            await saveSnapshot({
              machines: s.machines,
              fields: s.fields,
              presets: s.presets,
              statuses: s.statuses,
              customers: s.customers,
              reminders: s.reminders,
              baleSubscribers: s.baleSubscribers,
              baleMessages: s.baleMessages.slice(0, 200),
              baleSendHistory: s.baleSendHistory.slice(0, 200),
              activityLog: s.activityLog.slice(0, 150),
              settings: s.settings,
              lastSyncedAt: s.lastSyncedAt,
            });
          }
        } catch (err) {
          console.warn('Local snapshot persistence warning:', err);
        } finally {
          waiters.forEach((fn) => fn());
        }
      }, 150);
    });
  },

  initGoogleAuthListener: () => {
    const unsubAuth = initAuth(
      (fbUser: User) => {
        if (!get().authUser?.isAdmin) return;
        set({
          user: {
            name: fbUser.displayName || 'کاربر گوگل',
            email: fbUser.email || '',
            photoURL: fbUser.photoURL || undefined,
          },
          firebaseUid: fbUser.uid,
          hasWorkspaceToken: true,
          isDemoMode: false,
          needsAuth: false,
        });
      },
      () => {
        set({ hasWorkspaceToken: false, needsAuth: true });
      },
      (fbUser: User, hasWorkspaceToken: boolean) => {
        if (!get().authUser?.isAdmin) return;
        set({
          user: {
            name: fbUser.displayName || 'کاربر گوگل',
            email: fbUser.email || '',
            photoURL: fbUser.photoURL || undefined,
          },
          firebaseUid: fbUser.uid,
          hasWorkspaceToken,
          isDemoMode: false,
          needsAuth: !hasWorkspaceToken,
        });
        void startFirestoreListeners(fbUser, get, set);
      },
      () => {
        stopFirestoreListeners();
        set({
          user: null,
          firebaseUid: null,
          firestoreReady: false,
          hasWorkspaceToken: false,
          isDemoMode: true,
          needsAuth: true,
        });
      }
    );

    return () => {
      unsubAuth();
      stopFirestoreListeners();
    };
  },

  signInWithGoogle: async () => {
    set({ isSigningIn: true, syncError: undefined });
    try {
      const { user, accessToken, workspaceTokenMissingReason } = await googleSignIn();
      set({
        user: {
          name: user.displayName || 'کاربر گوگل',
          email: user.email || '',
          photoURL: user.photoURL || undefined,
        },
        firebaseUid: user.uid,
        hasWorkspaceToken: Boolean(accessToken),
        isDemoMode: false,
        needsAuth: !accessToken,
        isSyncing: true,
      });

      // 1. Always initialize Firestore cloud account persistence & real-time listeners first
      await startFirestoreListeners(user, get, set);

      // 2. Optionally initialize Google Drive & Google Sheets Workspace sync without blocking account login
      if (accessToken) {
        try {
          const s = get();
          const rootFolder = await ensureRootRCGFolder(accessToken, s.settings.driveRootFolderId);
          const sheetInfo = await findOrCreateRCGSpreadsheet(accessToken, s.settings.spreadsheetId);

          const updatedSettings: AppSettings = {
            ...s.settings,
            driveRootFolderId: rootFolder.id,
            driveRootFolderName: rootFolder.name,
            spreadsheetId: sheetInfo.spreadsheetId,
            spreadsheetName: sheetInfo.spreadsheetName,
            sheetTabName: sheetInfo.tabName,
          };
          set({ settings: updatedSettings });
          if (user.emailVerified) {
            void syncUserProfileToFirestore(user, updatedSettings);
          }

          const { machines: remoteMachines } = await fetchMachinesFromSheet(
            accessToken,
            sheetInfo.spreadsheetId,
            sheetInfo.tabName,
            s.fields
          );

          if (remoteMachines.length > 0) {
            const mergedMachines = mergeRemoteMachinesWithLocalPhotos(remoteMachines, get().machines);
            set({
              machines: mergedMachines,
              lastSyncedAt: new Date().toISOString(),
            });
            if (user.emailVerified) {
              await batchUpsertMachinesToFirestore(mergedMachines.slice(0, 100), user.uid).catch(
                (err) => notifyFirestoreError(err, get().addToast)
              );
            }
            get().addToast(
              `حساب کاربری متصل شد و ${remoteMachines.length} دستگاه از گوگل شیت همگام‌سازی گردید.`,
              'success'
            );
          } else {
            await syncHeadersToSheet(accessToken, sheetInfo.spreadsheetId, sheetInfo.tabName, s.fields);
            set({ lastSyncedAt: new Date().toISOString() });
            get().addToast('حساب کاربری، پایگاه‌داده ابری و گوگل شیت/درایو با موفقیت متصل شدند.', 'success');
          }

          // Check auto-backup schedule
          const now = Date.now();
          const lastBk = updatedSettings.lastBackupAt
            ? new Date(updatedSettings.lastBackupAt).getTime()
            : 0;
          const intervalMs =
            updatedSettings.autoBackupSchedule === 'daily'
              ? 24 * 60 * 60 * 1000
              : updatedSettings.autoBackupSchedule === 'weekly'
              ? 7 * 24 * 60 * 60 * 1000
              : 0;
          if (intervalMs > 0 && now - lastBk > intervalMs) {
            await get().triggerDriveBackup();
          }
        } catch (workspaceErr) {
          const wsMsg =
            workspaceErr instanceof Error ? workspaceErr.message : 'خطا در اتصال گوگل درایو/شیت';
          console.warn('Google Workspace setup warning:', workspaceErr);
          set({ syncError: `ذخیره‌سازی حساب کاربری فعال است، اما اتصال گوگل درایو/شیت با خطا مواجه شد: ${wsMsg}` });
          get().addToast(
            'حساب کاربری و ذخیره ابری فعال شد، اما همگام‌سازی گوگل درایو/شیت نیاز به تایید دسترسی دارد.',
            'warning'
          );
        }
      } else {
        set({ lastSyncedAt: new Date().toISOString() });
        get().addToast(
          workspaceTokenMissingReason ||
            'حساب کاربری متصل شد و همه اطلاعات در حساب شما ذخیره می‌شوند.',
          'success'
        );
      }

      await get().persistLocal();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطا در اتصال به حساب کاربری';
      set({ syncError: message });
      get().addToast(message, 'error');
    } finally {
      set({ isSigningIn: false, isSyncing: false });
    }
  },

  signOutGoogle: async () => {
    stopFirestoreListeners();
    await googleLogout();
    set({
      user: null,
      firebaseUid: null,
      firestoreReady: false,
      hasWorkspaceToken: false,
      isDemoMode: true,
      needsAuth: true,
      syncError: undefined,
    });
    get().addToast('خروج از حساب کاربری انجام شد.', 'info');
  },

  saveAllToAccount: async () => {
    const current = auth.currentUser;
    if (!current || !current.emailVerified) {
      get().addToast('برای ذخیره در حساب کاربری ابتدا با حساب گوگل وارد شوید.', 'warning');
      return;
    }
    if (!navigator.onLine) {
      get().addToast('اتصال اینترنت برقرار نیست. اطلاعات به‌صورت محلی ذخیره شده است.', 'warning');
      return;
    }

    set({ isSyncing: true, syncError: undefined });
    try {
      const s = get();
      await pushFullAccountSnapshotToFirestore({
        fbUser: current,
        settings: s.settings,
        fields: s.fields,
        presets: s.presets,
        statuses: s.statuses,
        machines: s.machines,
        customers: s.customers,
        reminders: s.reminders,
        baleSubscribers: s.baleSubscribers,
        baleMessages: s.baleMessages,
        baleSendHistory: s.baleSendHistory,
        activityLog: s.activityLog,
      });
      set({
        firestoreReady: true,
        lastSyncedAt: new Date().toISOString(),
      });
      await get().persistLocal();
      scheduleServerSnapshotSync(get);
      get().addToast('تمام دستگاه‌ها، تصاویر، مشتریان، تنظیمات و تاریخچه در حساب کاربری شما ذخیره شد.', 'success');
    } catch (err) {
      const friendly = formatFriendlyFirestoreError(err);
      set({ syncError: friendly.message });
      notifyFirestoreError(err, get().addToast);
    } finally {
      set({ isSyncing: false });
    }
  },

  syncNow: async (forceDirection) => {
    const current = auth.currentUser;
    const token = getAccessToken();
    const s = get();

    if (!current && !token) {
      set({ needsAuth: true });
      get().addToast('برای همگام‌سازی ابتدا با حساب گوگل وارد شوید.', 'warning');
      return;
    }
    if (!navigator.onLine) {
      get().addToast('اتصال اینترنت برقرار نیست. تغییرات در صف آفلاین ذخیره شدند.', 'warning');
      return;
    }

    // Always push complete state to Firestore account first
    if (current?.emailVerified) {
      set({ isSyncing: true, syncError: undefined });
      try {
        await pushFullAccountSnapshotToFirestore({
          fbUser: current,
          settings: s.settings,
          fields: s.fields,
          presets: s.presets,
          statuses: s.statuses,
          machines: s.machines,
          customers: s.customers,
          reminders: s.reminders,
          baleSubscribers: s.baleSubscribers,
          baleMessages: s.baleMessages,
          baleSendHistory: s.baleSendHistory,
          activityLog: s.activityLog,
        });
        set({
          firestoreReady: true,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        const friendly = formatFriendlyFirestoreError(err);
        set({ syncError: friendly.message });
        notifyFirestoreError(err, get().addToast);
      }
    }

    if (!token) {
      set({ isSyncing: false, hasWorkspaceToken: false, needsAuth: true });
      get().addToast(
        'اطلاعات در حساب کاربری ذخیره شد. برای همگام‌سازی گوگل شیت/درایو مجدداً مجوز گوگل را تایید کنید.',
        'info'
      );
      return;
    }

    set({ isSyncing: true, syncError: undefined });
    try {
      const rootFolder = await ensureRootRCGFolder(token, s.settings.driveRootFolderId);
      const sheetInfo = await findOrCreateRCGSpreadsheet(token, s.settings.spreadsheetId);
      const spreadsheetId = sheetInfo.spreadsheetId;
      const tabName = sheetInfo.tabName;

      // Flush offline sync queue first
      const queue = await getSyncQueue();
      for (const item of queue) {
        if (item.type === 'sync_headers') {
          await syncHeadersToSheet(token, spreadsheetId, tabName, s.fields);
        } else if (item.type === 'upsert_machine' && item.machineId) {
          const m = get().machines.find((x) => x.id === item.machineId);
          if (m) {
            const res = await upsertMachineToSheet(token, spreadsheetId, tabName, m, s.fields);
            if (res.conflict) {
              set({ conflict: { machineId: m.id, localMachine: m, remoteMachine: res.conflict }, isSyncing: false });
              return;
            }
          }
        } else if (item.type === 'delete_machine' && item.machineId) {
          await deleteMachineRowFromSheet(token, spreadsheetId, tabName, item.machineId, s.fields);
        }
        await removeSyncItem(item.id);
      }

      if (forceDirection === 'push') {
        await pushAllMachinesToSheet(token, spreadsheetId, tabName, get().machines, get().fields);
      } else {
        const { machines: remote } = await fetchMachinesFromSheet(token, spreadsheetId, tabName, s.fields);
        if (remote.length > 0 || forceDirection === 'pull') {
          const merged = mergeRemoteMachinesWithLocalPhotos(remote, get().machines);
          set({ machines: merged });
        } else {
          await pushAllMachinesToSheet(token, spreadsheetId, tabName, get().machines, get().fields);
        }
      }

      const nextSettings: AppSettings = {
        ...get().settings,
        driveRootFolderId: rootFolder.id,
        driveRootFolderName: rootFolder.name,
        spreadsheetId,
        spreadsheetName: sheetInfo.spreadsheetName,
        sheetTabName: tabName,
      };
      set({
        syncQueue: await getSyncQueue(),
        lastSyncedAt: new Date().toISOString(),
        settings: nextSettings,
      });
      if (current?.emailVerified) {
        void syncUserProfileToFirestore(current, nextSettings);
      }
      await get().persistLocal();
      get().addToast('همگام‌سازی کامل با حساب کاربری و گوگل شیت انجام شد.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در همگام‌سازی';
      if (msg === 'AUTH_EXPIRED') {
        invalidateAccessToken();
        set({ hasWorkspaceToken: false, needsAuth: true });
        get().addToast('نشست گوگل درایو/شیت منقضی شد. اطلاعات در حساب ذخیره شده است؛ برای شیت/درایو دوباره وارد شوید.', 'warning');
      } else {
        set({ syncError: msg });
        get().addToast(msg, 'error');
      }
    } finally {
      set({ isSyncing: false });
    }
  },

  resolveConflict: async (choice) => {
    const c = get().conflict;
    if (!c) return;
    const token = getAccessToken();
    const s = get();
    if (choice === 'remote') {
      set({
        machines: s.machines.map((m) => (m.id === c.machineId ? c.remoteMachine : m)),
        conflict: null,
      });
      await get().persistLocal();
      get().addToast('نسخه گوگل شیت جایگزین شد.', 'info');
    } else {
      if (token && s.settings.spreadsheetId && s.settings.sheetTabName) {
        await upsertMachineToSheet(
          token,
          s.settings.spreadsheetId,
          s.settings.sheetTabName,
          c.localMachine,
          s.fields,
          true
        );
      }
      set({ conflict: null });
      get().addToast('نسخه فعلی در گوگل شیت ثبت شد.', 'success');
    }
  },

  setActivePage: (page, machineId = null) =>
    set((s) => ({
      activePage: page,
      selectedMachineId: machineId !== undefined ? machineId : s.selectedMachineId,
    })),

  setSettingsActiveTab: (settingsActiveTab) => set({ settingsActiveTab }),

  openSettingsTab: (tab) =>
    set({
      activePage: 'settings',
      settingsActiveTab: tab,
    }),

  setGlobalSearch: (globalSearch) => set({ globalSearch }),

  addToast: (message, type = 'info', undoAction) => {
    const id = uid('toast');
    set((s) => ({ toasts: [...s.toasts, { id, message, type, undoAction }] }));
    setTimeout(() => {
      get().removeToast(id);
    }, undoAction ? 6500 : 4000);
  },

  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  openConfirm: (confirmDialog) => set({ confirmDialog }),
  closeConfirm: () => set({ confirmDialog: null }),

  openMachineForm: (editingId) => set({ machineFormModal: { open: true, editingId } }),
  closeMachineForm: () => set({ machineFormModal: { open: false } }),
  setExcelImportOpen: (excelImportOpen) => set({ excelImportOpen }),
  setShareWizardMachineId: (shareWizardMachineId) => set({ shareWizardMachineId }),
  setQrLabelMachineId: (qrLabelMachineId) => set({ qrLabelMachineId }),
  openBaleQuickSend: (machineIds, opts) =>
    set({
      baleQuickSendModal: {
        open: true,
        machineIds: Array.from(new Set(machineIds)).filter(Boolean),
        prefillRecipients: opts?.prefillRecipients,
        prefillCaption: opts?.prefillCaption,
        prefillCategory: opts?.prefillCategory,
        prefillCampaignLabel: opts?.prefillCampaignLabel,
      },
    }),
  closeBaleQuickSend: () =>
    set({
      baleQuickSendModal: { open: false, machineIds: [] },
    }),

  addMachine: async (input) => {
    const now = new Date().toISOString();
    const id = uid('rcg');
    let newMachine: Machine = {
      ...input,
      id,
      createdAt: now,
      updatedAt: now,
    };

    const token = getAccessToken();
    const s = get();

    // Automatically create Drive folders & sync to Sheet if authenticated
    if (token && navigator.onLine && s.settings.driveRootFolderId) {
      try {
        const folders = await ensureMachineFolders(
          token,
          s.settings.driveRootFolderId,
          newMachine.model,
          newMachine.id
        );
        newMachine = { ...newMachine, ...folders };

        // Upload any local base64 photos created during form wizard
        const uploadedPhotos: MachinePhoto[] = [];
        for (const p of newMachine.photos) {
          if (p.url.startsWith('data:')) {
            const res = await fetch(p.url);
            const blob = await res.blob();
            const targetFolder =
              p.category === 'before'
                ? folders.beforeFolderId
                : p.category === 'after'
                ? folders.afterFolderId
                : folders.driveFolderId;
            const uploaded = await uploadFileToDrive(token, targetFolder, blob, p.name, 'image/jpeg');
            uploadedPhotos.push({
              ...p,
              id: `drv_${uploaded.id}`,
              driveFileId: uploaded.id,
              url: `https://drive.google.com/uc?export=view&id=${uploaded.id}`,
              thumbnailUrl: uploaded.thumbnailLink || `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w800`,
            });
          } else {
            uploadedPhotos.push(p);
          }
        }
        newMachine.photos = uploadedPhotos;
        if (!newMachine.coverPhotoId && uploadedPhotos[0]) {
          newMachine.coverPhotoId = uploadedPhotos[0].id;
        }
      } catch (err) {
        console.warn('Drive folder creation deferred:', err);
      }
    }

    set((state) => ({ machines: [newMachine, ...state.machines] }));
    createMachineApi(newMachine).catch((err) => notifyApiMutationError(err, get().addToast));
    get().logActivity('ثبت دستگاه جدید', `دستگاه ${newMachine.model} به موجودی اضافه شد.`, newMachine.id, newMachine.model);

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      saveMachineToFirestore(newMachine, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }

    if (token && navigator.onLine && s.settings.spreadsheetId && s.settings.sheetTabName && get().authUser?.isAdmin) {
      try {
        await upsertMachineToSheet(token, s.settings.spreadsheetId, s.settings.sheetTabName, newMachine, s.fields);
      } catch {
        const qItem: SyncQueueItem = { id: uid('sq'), type: 'upsert_machine', machineId: newMachine.id, createdAt: now, retries: 0 };
        await enqueueSyncItem(qItem);
        set({ syncQueue: await getSyncQueue() });
      }
    } else if (token && get().authUser?.isAdmin) {
      const qItem: SyncQueueItem = { id: uid('sq'), type: 'upsert_machine', machineId: newMachine.id, createdAt: now, retries: 0 };
      await enqueueSyncItem(qItem);
      set({ syncQueue: await getSyncQueue() });
    }

    await get().persistLocal();
    get().addToast(`دستگاه «${newMachine.model}» با موفقیت ثبت شد.`, 'success');
    return newMachine;
  },

  updateMachine: async (id, patch, logLabel) => {
    const now = new Date().toISOString();
    const s = get();
    const prev = s.machines.find((m) => m.id === id);
    if (!prev) return;

    const updated: Machine = {
      ...prev,
      ...patch,
      updatedAt: now,
    };

    set((state) => ({
      machines: state.machines.map((m) => (m.id === id ? updated : m)),
    }));

    updateMachineApi(updated).catch((err) => notifyApiMutationError(err, get().addToast));

    if (logLabel) {
      get().logActivity(logLabel, `بروزرسانی اطلاعات ${updated.model}`, id, updated.model);
    }

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      updateMachineFieldsInFirestore(id, patch, updated, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }

    const token = get().authUser?.isAdmin ? getAccessToken() : null;
    if (token && navigator.onLine && s.settings.spreadsheetId && s.settings.sheetTabName) {
      try {
        const res = await upsertMachineToSheet(token, s.settings.spreadsheetId, s.settings.sheetTabName, updated, s.fields);
        if (res.conflict) {
          set({ conflict: { machineId: id, localMachine: updated, remoteMachine: res.conflict } });
        }
      } catch {
        await enqueueSyncItem({ id: uid('sq'), type: 'upsert_machine', machineId: id, createdAt: now, retries: 0 });
        set({ syncQueue: await getSyncQueue() });
      }
    } else if (token) {
      await enqueueSyncItem({ id: uid('sq'), type: 'upsert_machine', machineId: id, createdAt: now, retries: 0 });
      set({ syncQueue: await getSyncQueue() });
    }

    await get().persistLocal();
  },

  changeMachineStatus: async (id, toStatusId, soldDetails) => {
    const m = get().machines.find((x) => x.id === id);
    if (!m) return;
    const statusLabel = get().statuses.find((st) => st.id === toStatusId)?.label || toStatusId;
    const entry: StatusHistoryEntry = {
      id: uid('sh'),
      fromStatusId: m.statusId,
      toStatusId,
      changedAt: new Date().toISOString(),
      note: soldDetails?.note,
      salePrice: soldDetails?.price,
      buyerName: soldDetails?.buyer,
      saleDate: soldDetails?.date,
    };

    const patch: Partial<Machine> = {
      statusId: toStatusId,
      statusHistory: [...m.statusHistory, entry],
    };

    if (toStatusId === 'sold' && soldDetails) {
      patch.soldInfo = {
        price: soldDetails.price,
        buyer: soldDetails.buyer,
        date: soldDetails.date,
      };
      patch.specs = {
        ...m.specs,
        salePrice: soldDetails.price,
      };
    }

    await get().updateMachine(id, patch, `تغییر وضعیت به «${statusLabel}»`);
    get().addToast(`وضعیت دستگاه به «${statusLabel}» تغییر یافت.`, 'success');
  },

  duplicateMachine: async (id) => {
    const orig = get().machines.find((m) => m.id === id);
    if (!orig) return;
    await get().addMachine({
      model: `${orig.model} (کپی)`,
      brand: orig.brand,
      machineType: orig.machineType,
      statusId: 'overhauling',
      specs: {
        ...orig.specs,
        model: `${orig.model} (کپی)`,
        serialNumber: orig.specs.serialNumber ? `${orig.specs.serialNumber}-COPY` : '',
      },
      photos: orig.photos.map((p) => ({ ...p, id: uid('ph'), driveFileId: undefined })),
      coverPhotoId: undefined,
      overhaulLogs: [],
      documents: [],
      statusHistory: [
        {
          id: uid('sh'),
          fromStatusId: null,
          toStatusId: 'overhauling',
          changedAt: new Date().toISOString(),
          note: `ایجاد شده با کپی از ${orig.model}`,
        },
      ],
      notes: orig.notes,
    });
  },

  softDeleteMachine: async (id) => {
    const m = get().machines.find((x) => x.id === id);
    if (!m) return;
    await get().updateMachine(id, { isDeleted: true, deletedAt: new Date().toISOString() }, 'انتقال به سطل بازیافت');
    if (get().selectedMachineId === id) {
      set({ activePage: 'machines', selectedMachineId: null });
    }
    get().addToast(`دستگاه «${m.model}» به سطل بازیافت منتقل شد.`, 'info', () => {
      get().restoreMachine(id);
    });
  },

  restoreMachine: async (id) => {
    await get().updateMachine(id, { isDeleted: false, deletedAt: undefined }, 'بازیابی از سطل بازیافت');
    get().addToast('دستگاه با موفقیت بازیابی شد.', 'success');
  },

  permanentlyDeleteMachine: async (id) => {
    const s = get();
    const m = s.machines.find((x) => x.id === id);
    if (!m) return;

    const token = getAccessToken();
    if (token && navigator.onLine) {
      try {
        if (m.driveFolderId) {
          await trashDriveFile(token, m.driveFolderId);
        }
        if (s.settings.spreadsheetId && s.settings.sheetTabName) {
          await deleteMachineRowFromSheet(token, s.settings.spreadsheetId, s.settings.sheetTabName, id, s.fields);
        }
      } catch (err) {
        console.warn('Permanent delete remote warning:', err);
      }
    }

    set((state) => ({ machines: state.machines.filter((x) => x.id !== id) }));
    deleteMachineApi(id).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      deleteMachineFromFirestore(id).catch((err) => notifyFirestoreError(err, get().addToast));
    }
    get().logActivity('حذف دائمی دستگاه', `دستگاه ${m.model} برای همیشه حذف شد.`, id, m.model);
    await get().persistLocal();
    get().addToast('دستگاه برای همیشه حذف شد.', 'info');
  },

  uploadMachinePhoto: async (machineId, blob, dataUrl, fileName, category) => {
    const s = get();
    const m = s.machines.find((x) => x.id === machineId);
    if (!m) return;

    let photo: MachinePhoto = {
      id: uid('ph'),
      url: dataUrl,
      thumbnailUrl: dataUrl,
      name: fileName,
      category,
      order: m.photos.length,
      createdAt: new Date().toISOString(),
    };

    const token = getAccessToken();
    let folderPatch: Partial<Machine> = {};

    if (token && navigator.onLine && s.settings.driveRootFolderId) {
      try {
        const folders = await ensureMachineFolders(token, s.settings.driveRootFolderId, m.model, m.id, {
          driveFolderId: m.driveFolderId,
          beforeFolderId: m.beforeFolderId,
          afterFolderId: m.afterFolderId,
          docsFolderId: m.docsFolderId,
        });
        folderPatch = folders;
        const targetFolder =
          category === 'before'
            ? folders.beforeFolderId
            : category === 'after'
            ? folders.afterFolderId
            : folders.driveFolderId;

        const uploaded = await uploadFileToDrive(token, targetFolder, blob, fileName, 'image/jpeg');
        photo = {
          ...photo,
          id: `drv_${uploaded.id}`,
          driveFileId: uploaded.id,
          url: `https://drive.google.com/uc?export=view&id=${uploaded.id}`,
          thumbnailUrl: uploaded.thumbnailLink || dataUrl,
        };
      } catch (err) {
        get().addToast('آپلود به درایو با خطا مواجه شد؛ تصویر به صورت محلی ذخیره شد.', 'warning');
        console.warn(err);
      }
    }

    const updatedPhotos = [...m.photos, photo];
    await get().updateMachine(
      machineId,
      {
        ...folderPatch,
        photos: updatedPhotos,
        coverPhotoId: m.coverPhotoId || photo.id,
      },
      'افزودن تصویر جدید'
    );
    get().addToast('تصویر با موفقیت اضافه شد.', 'success');
  },

  deleteMachinePhoto: async (machineId, photoId) => {
    const m = get().machines.find((x) => x.id === machineId);
    if (!m) return;
    const target = m.photos.find((p) => p.id === photoId);
    if (!target) return;

    const token = getAccessToken();
    if (token && target.driveFileId && navigator.onLine) {
      await trashDriveFile(token, target.driveFileId);
    }

    const remaining = m.photos.filter((p) => p.id !== photoId);
    const nextCover = m.coverPhotoId === photoId ? remaining[0]?.id : m.coverPhotoId;
    const nextPreviews = m.previewPhotoIds?.filter((id) => id !== photoId);
    await get().updateMachine(
      machineId,
      { photos: remaining, coverPhotoId: nextCover, previewPhotoIds: nextPreviews },
      'حذف تصویر'
    );
    const fbUid = getVerifiedFirebaseUid();
    if (fbUid) {
      void deleteMachinePhotoBlobFromFirestore(machineId, photoId);
    }
    get().addToast('تصویر حذف شد.', 'info');
  },

  reloadDrivePhotos: async (machineId) => {
    const m = get().machines.find((x) => x.id === machineId);
    const token = getAccessToken();
    if (!m || !token) {
      get().addToast('برای بارگذاری زنده از گوگل درایو ابتدا به حساب گوگل متصل شوید.', 'warning');
      return;
    }
    const drivePhotos = await listMachineDrivePhotos(token, m.beforeFolderId, m.afterFolderId);
    if (drivePhotos.length > 0) {
      const otherPhotos = m.photos.filter((p) => p.category === 'other' || !p.driveFileId);
      await get().updateMachine(machineId, { photos: [...drivePhotos, ...otherPhotos] });
      get().addToast(`${drivePhotos.length} تصویر از پوشه گوگل درایو همگام‌سازی شد.`, 'success');
    } else {
      get().addToast('تصویری در پوشه‌های قبل/بعد از اورهال درایو یافت نشد.', 'info');
    }
  },

  addOverhaulLog: async (machineId, entry) => {
    const m = get().machines.find((x) => x.id === machineId);
    if (!m) return;
    const newEntry: OverhaulLogEntry = { ...entry, id: uid('ov') };
    await get().updateMachine(
      machineId,
      { overhaulLogs: [newEntry, ...m.overhaulLogs] },
      'ثبت گزارش اورهال'
    );
    get().addToast('گزارش اورهال ثبت شد.', 'success');
  },

  deleteOverhaulLog: async (machineId, logId) => {
    const m = get().machines.find((x) => x.id === machineId);
    if (!m) return;
    await get().updateMachine(
      machineId,
      { overhaulLogs: m.overhaulLogs.filter((l) => l.id !== logId) },
      'حذف گزارش اورهال'
    );
  },

  uploadMachineDocument: async (machineId, file, dataUrl) => {
    const s = get();
    const m = s.machines.find((x) => x.id === machineId);
    if (!m) return;

    let doc: MachineDocument = {
      id: uid('doc'),
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      url: dataUrl,
      uploadedAt: new Date().toISOString(),
    };

    const token = getAccessToken();
    let folderPatch: Partial<Machine> = {};
    if (token && navigator.onLine && s.settings.driveRootFolderId) {
      try {
        const folders = await ensureMachineFolders(token, s.settings.driveRootFolderId, m.model, m.id, {
          driveFolderId: m.driveFolderId,
          beforeFolderId: m.beforeFolderId,
          afterFolderId: m.afterFolderId,
          docsFolderId: m.docsFolderId,
        });
        folderPatch = folders;
        const uploaded = await uploadFileToDrive(
          token,
          folders.docsFolderId,
          file,
          file.name,
          file.type || 'application/octet-stream'
        );
        doc = {
          ...doc,
          driveFileId: uploaded.id,
          url: uploaded.webViewLink || dataUrl,
        };
      } catch (err) {
        console.warn('Doc upload fallback:', err);
      }
    }

    await get().updateMachine(
      machineId,
      { ...folderPatch, documents: [doc, ...m.documents] },
      'افزودن سند فنی'
    );
    get().addToast(`فایل «${file.name}» پیوست شد.`, 'success');
  },

  deleteMachineDocument: async (machineId, docId) => {
    const m = get().machines.find((x) => x.id === machineId);
    if (!m) return;
    const doc = m.documents.find((d) => d.id === docId);
    const token = getAccessToken();
    if (token && doc?.driveFileId && navigator.onLine) {
      await trashDriveFile(token, doc.driveFileId);
    }
    await get().updateMachine(
      machineId,
      { documents: m.documents.filter((d) => d.id !== docId) },
      'حذف سند فنی'
    );
  },

  setFields: async (fields) => {
    const normalized = fields.map((f, idx) => ({ ...f, order: idx }));
    set({ fields: normalized });
    get().logActivity('تغییر ساختار ستون‌ها', `تعداد ${normalized.length} فیلد مشخصات ذخیره شد.`);
    scheduleWorkspaceSync(get);

    const token = getAccessToken();
    const s = get();
    if (token && navigator.onLine && s.settings.spreadsheetId && s.settings.sheetTabName) {
      try {
        await pushAllMachinesToSheet(token, s.settings.spreadsheetId, s.settings.sheetTabName, s.machines, normalized);
        get().addToast('ساختار ستون‌های گوگل شیت بروزرسانی شد.', 'success');
      } catch {
        await enqueueSyncItem({ id: uid('sq'), type: 'sync_headers', createdAt: new Date().toISOString(), retries: 0 });
        set({ syncQueue: await getSyncQueue() });
      }
    }
    await get().persistLocal();
  },

  addPreset: (preset) => {
    set((s) => ({ presets: [...s.presets, { ...preset, id: uid('preset') }] }));
    scheduleWorkspaceSync(get);
    get().persistLocal();
    get().addToast('پکیج فیلد جدید ذخیره شد.', 'success');
  },

  deletePreset: (id) => {
    set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }));
    scheduleWorkspaceSync(get);
    get().persistLocal();
  },

  addCustomStatus: (status) => {
    set((s) => ({
      statuses: [...s.statuses, { ...status, id: uid('st'), order: s.statuses.length }],
    }));
    scheduleWorkspaceSync(get);
    get().persistLocal();
    get().addToast('وضعیت جدید اضافه شد.', 'success');
  },

  deleteCustomStatus: (id) => {
    set((s) => ({ statuses: s.statuses.filter((st) => st.id !== id || st.isDefault) }));
    scheduleWorkspaceSync(get);
    get().persistLocal();
  },

  addCustomer: (customer) => {
    const item: CustomerLead = { ...customer, id: uid('cust'), createdAt: new Date().toISOString() };
    set((s) => ({ customers: [item, ...s.customers] }));
    createCustomerApi(item).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      saveCustomerToFirestore(item, fbUid).catch((err) => notifyFirestoreError(err, get().addToast));
    }
    get().logActivity('ثبت سرنخ مشتری', `مشتری ${item.name} ثبت شد.`);
    get().persistLocal();
    get().addToast('اطلاعات مشتری ثبت شد.', 'success');
    return item;
  },

  updateCustomer: (id, patch) => {
    const prev = get().customers.find((c) => c.id === id);
    const isClosedLead = prev?.status === 'won' || prev?.status === 'lost';
    const effectivePatch: Partial<CustomerLead> = isClosedLead
      ? {
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.nextFollowUp !== undefined ? { nextFollowUp: patch.nextFollowUp } : {}),
        }
      : patch;

    if (Object.keys(effectivePatch).length === 0) return;

    set((s) => ({
      customers: s.customers.map((c) => (c.id === id ? { ...c, ...effectivePatch } : c)),
    }));
    const updatedCust = get().customers.find((c) => c.id === id);
    if (updatedCust) {
      updateCustomerApi(updatedCust).catch((err) => notifyApiMutationError(err, get().addToast));
    }
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      updateCustomerInFirestore(id, effectivePatch, updatedCust, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
  },

  deleteCustomer: (id) => {
    set((s) => ({ customers: s.customers.filter((c) => c.id !== id) }));
    deleteCustomerApi(id).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      deleteCustomerFromFirestore(id).catch((err) => notifyFirestoreError(err, get().addToast));
    }
    get().persistLocal();
    get().addToast('مشتری حذف شد.', 'info');
  },

  addReminder: (rem) => {
    const item: MaintenanceReminder = { ...rem, id: uid('rem') };
    set((s) => ({ reminders: [item, ...s.reminders] }));
    createReminderApi(item).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      saveReminderToFirestore(item, fbUid).catch((err) => notifyFirestoreError(err, get().addToast));
    }
    get().persistLocal();
    get().addToast('یادآور سرویس ثبت شد.', 'success');
  },

  toggleReminder: (id) => {
    set((s) => ({
      reminders: s.reminders.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r)),
    }));
    const updatedRem = get().reminders.find((r) => r.id === id);
    if (updatedRem) {
      updateReminderApi(updatedRem).catch((err) => notifyApiMutationError(err, get().addToast));
    }
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid && updatedRem) {
      updateReminderInFirestore(id, { completed: updatedRem.completed }, updatedRem, fbUid).catch(
        (err) => notifyFirestoreError(err, get().addToast)
      );
    }
    get().persistLocal();
  },

  deleteReminder: (id) => {
    set((s) => ({ reminders: s.reminders.filter((r) => r.id !== id) }));
    deleteReminderApi(id).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      deleteReminderFromFirestore(id).catch((err) => notifyFirestoreError(err, get().addToast));
    }
    get().persistLocal();
  },

  mergeBaleSubscribers: (incoming) => {
    const current = get().baleSubscribers;
    const byChat = new Map<string, BaleSubscriber>();
    current.forEach((item) => {
      byChat.set(item.chatId, item);
    });

    let added = 0;
    let updated = 0;
    const changedItems: BaleSubscriber[] = [];

    for (const item of incoming) {
      const chatId = item.chatId.trim();
      if (!chatId) continue;
      const existing = byChat.get(chatId);
      if (!existing) {
        const cleanId =
          item.id ||
          `bale_${chatId.replace(/[^a-zA-Z0-9_\-]/g, '_')}`;
        const created: BaleSubscriber = {
          ...item,
          id: cleanId,
          chatId,
          firstName: item.firstName || item.fullName || 'کاربر بله',
          fullName: item.fullName || item.firstName || 'کاربر بله',
          startedAt: item.startedAt || new Date().toISOString(),
          hasStartedBot: Boolean(item.hasStartedBot),
        };
        byChat.set(chatId, created);
        changedItems.push(created);
        added++;
      } else {
        const earliestStart =
          existing.startedAt && item.startedAt
            ? existing.startedAt < item.startedAt
              ? existing.startedAt
              : item.startedAt
            : existing.startedAt || item.startedAt;
        const merged: BaleSubscriber = {
          ...existing,
          firstName: item.firstName || existing.firstName,
          lastName: item.lastName ?? existing.lastName,
          fullName: item.fullName || existing.fullName,
          username: item.username || existing.username,
          phone: item.phone || existing.phone,
          startedAt: earliestStart,
          lastMessageAt:
            item.lastMessageAt && (!existing.lastMessageAt || item.lastMessageAt > existing.lastMessageAt)
              ? item.lastMessageAt
              : existing.lastMessageAt,
          lastText: item.lastText || existing.lastText,
          hasStartedBot: existing.hasStartedBot || item.hasStartedBot,
          notes: existing.notes,
          linkedCustomerId: existing.linkedCustomerId,
        };
        const hasDiff =
          merged.fullName !== existing.fullName ||
          merged.username !== existing.username ||
          merged.phone !== existing.phone ||
          merged.lastMessageAt !== existing.lastMessageAt ||
          merged.lastText !== existing.lastText ||
          merged.hasStartedBot !== existing.hasStartedBot;
        byChat.set(chatId, merged);
        if (hasDiff) {
          changedItems.push(merged);
          updated++;
        }
      }
    }

    if (added === 0 && updated === 0) {
      return { added: 0, updated: 0, total: current.length };
    }

    const nextList = Array.from(byChat.values()).sort((a, b) =>
      (b.lastMessageAt || b.startedAt).localeCompare(a.lastMessageAt || a.startedAt)
    );
    set({ baleSubscribers: nextList });

    if (changedItems.length > 0) {
      const au = get().authUser;
      if (au && (au.isAdmin || au.permissions.baleBot === 'edit' || au.permissions.crm === 'edit')) {
        upsertBaleSubscribersBatchApi(changedItems).catch(() => undefined);
      }
    }

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid && changedItems.length > 0) {
      Promise.all(
        changedItems.slice(0, 50).map((sub) =>
          saveBaleSubscriberToFirestore(sub, fbUid).catch((err) =>
            notifyFirestoreError(err, get().addToast)
          )
        )
      ).catch(() => undefined);
    }

    if (added > 0) {
      get().logActivity('همگام‌سازی مخاطبین بله', `${added} مخاطب جدید از ربات بله ثبت شد.`);
    }
    void get().persistLocal();
    return { added, updated, total: nextList.length };
  },

  upsertBaleSubscriber: (input) => {
    const chatId = input.chatId.trim();
    const existing = get().baleSubscribers.find(
      (s) => s.chatId === chatId || (input.id && s.id === input.id)
    );
    const now = new Date().toISOString();
    const firstName = (input.firstName || input.fullName || 'کاربر بله').trim();
    const fullName = (
      input.fullName ||
      `${firstName}${input.lastName ? ` ${input.lastName}` : ''}`
    ).trim();

    const record: BaleSubscriber = existing
      ? {
          ...existing,
          ...input,
          chatId,
          firstName,
          fullName,
          startedAt: input.startedAt || existing.startedAt,
          hasStartedBot: input.hasStartedBot ?? existing.hasStartedBot,
        }
      : {
          id:
            input.id ||
            `bale_${chatId.replace(/[^a-zA-Z0-9_\-]/g, '_') || Date.now().toString(36)}`,
          chatId,
          firstName,
          lastName: input.lastName?.trim() || undefined,
          fullName,
          username: input.username?.trim() || undefined,
          phone: input.phone?.trim() || undefined,
          startedAt: input.startedAt || now,
          lastMessageAt: input.lastMessageAt,
          lastText: input.lastText,
          hasStartedBot: input.hasStartedBot ?? true,
          notes: input.notes?.trim() || undefined,
          linkedCustomerId: input.linkedCustomerId,
        };

    set((s) => {
      const next = existing
        ? s.baleSubscribers.map((x) => (x.id === existing.id ? record : x))
        : [record, ...s.baleSubscribers];
      next.sort((a, b) =>
        (b.lastMessageAt || b.startedAt).localeCompare(a.lastMessageAt || a.startedAt)
      );
      return { baleSubscribers: next };
    });

    upsertBaleSubscribersBatchApi([record]).catch((err) => notifyApiMutationError(err, get().addToast));

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      saveBaleSubscriberToFirestore(record, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }

    if (!existing) {
      get().logActivity('ثبت مخاطب ربات بله', `مخاطب ${record.fullName} (${record.chatId}) ثبت شد.`);
    }
    void get().persistLocal();
    return record;
  },

  updateBaleSubscriber: (id, patch) => {
    set((s) => ({
      baleSubscribers: s.baleSubscribers.map((sub) =>
        sub.id === id ? { ...sub, ...patch } : sub
      ),
    }));
    const updatedSub = get().baleSubscribers.find((sub) => sub.id === id);
    if (updatedSub) {
      upsertBaleSubscribersBatchApi([updatedSub]).catch((err) => notifyApiMutationError(err, get().addToast));
    }
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      updateBaleSubscriberInFirestore(id, patch, updatedSub, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
  },

  deleteBaleSubscriber: (id) => {
    set((s) => ({
      baleSubscribers: s.baleSubscribers.filter((sub) => sub.id !== id),
    }));
    deleteBaleSubscriberApi(id).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      deleteBaleSubscriberFromFirestore(id).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
    get().addToast('مخاطب از لیست ربات بله حذف شد.', 'info');
  },

  mergeBaleIncomingMessages: (incoming) => {
    const current = get().baleMessages;
    const byId = new Map<string, BaleIncomingMessage>();
    current.forEach((m) => {
      byId.set(m.id, m);
    });

    let added = 0;
    let updated = 0;
    const newItems: BaleIncomingMessage[] = [];

    for (const msg of incoming) {
      const id = (msg.id || '').trim();
      if (!id) continue;
      const existing = byId.get(id);
      if (!existing) {
        const clean: BaleIncomingMessage = {
          ...msg,
          id,
          senderName: (msg.senderName || 'کاربر بله').trim(),
          text: (msg.text || 'پیام دریافتی').trim(),
          receivedAt: msg.receivedAt || new Date().toISOString(),
          isRead: Boolean(msg.isRead),
        };
        byId.set(id, clean);
        newItems.push(clean);
        added++;
      } else {
        const nextPhone = existing.phone || msg.phone;
        const nextUsername = existing.username || msg.username;
        const nextSubId = existing.linkedSubscriberId || msg.linkedSubscriberId;
        const nextCustId = existing.linkedCustomerId || msg.linkedCustomerId;
        if (
          nextPhone !== existing.phone ||
          nextUsername !== existing.username ||
          nextSubId !== existing.linkedSubscriberId ||
          nextCustId !== existing.linkedCustomerId
        ) {
          byId.set(id, {
            ...existing,
            phone: nextPhone,
            username: nextUsername,
            linkedSubscriberId: nextSubId,
            linkedCustomerId: nextCustId,
          });
          updated++;
        }
      }
    }

    if (added === 0 && updated === 0) {
      return { added: 0, total: current.length };
    }

    const nextList = Array.from(byId.values())
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, 200);
    set({ baleMessages: nextList });

    if (newItems.length > 0) {
      const au = get().authUser;
      if (au && (au.isAdmin || au.permissions.crm === 'edit' || au.permissions.baleBot === 'edit')) {
        upsertBaleMessagesBatchApi(newItems).catch(() => undefined);
      }
    }

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid && newItems.length > 0) {
      batchUpsertBaleMessagesToFirestore(newItems, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }

    void get().persistLocal();
    return { added, total: nextList.length };
  },

  syncBaleBotUpdates: async (opts) => {
    const res = await fetchBaleIncomingMessages();
    const subRes = res.subscribers.length > 0 ? get().mergeBaleSubscribers(res.subscribers) : { added: 0 };
    const msgRes = res.messages.length > 0 ? get().mergeBaleIncomingMessages(res.messages) : { added: 0 };

    if (!opts?.silent) {
      if (subRes.added === 0 && msgRes.added === 0) {
        get().addToast('پیام یا مخاطب جدیدی در ربات بله یافت نشد.', 'info');
      } else {
        get().addToast(
          `دریافت از بله انجام شد: ${subRes.added} مخاطب جدید و ${msgRes.added} پیام جدید.`,
          'success'
        );
      }
    }

    return { subscribersAdded: subRes.added, messagesAdded: msgRes.added };
  },

  markBaleMessageRead: (id) => {
    const target = get().baleMessages.find((m) => m.id === id);
    if (!target || target.isRead) return;
    const updatedMsg = { ...target, isRead: true };
    set((s) => ({
      baleMessages: s.baleMessages.map((m) => (m.id === id ? updatedMsg : m)),
    }));
    upsertBaleMessagesBatchApi([updatedMsg]).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      updateBaleIncomingMessageInFirestore(
        id,
        { isRead: true },
        updatedMsg,
        fbUid
      ).catch((err) => notifyFirestoreError(err, get().addToast));
    }
    void get().persistLocal();
  },

  markAllBaleMessagesRead: () => {
    const unread = get().baleMessages.filter((m) => !m.isRead);
    if (unread.length === 0) return;
    const updatedUnread = unread.map((m) => ({ ...m, isRead: true }));
    set((s) => ({
      baleMessages: s.baleMessages.map((m) => (m.isRead ? m : { ...m, isRead: true })),
    }));
    upsertBaleMessagesBatchApi(updatedUnread).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      Promise.all(
        unread.slice(0, 50).map((m) =>
          updateBaleIncomingMessageInFirestore(
            m.id,
            { isRead: true },
            { ...m, isRead: true },
            fbUid
          ).catch((err) => notifyFirestoreError(err, get().addToast))
        )
      ).catch(() => undefined);
    }
    void get().persistLocal();
    get().addToast('همه پیام‌های دریافتی به‌عنوان خوانده‌شده علامت‌گذاری شدند.', 'success');
  },

  deleteBaleIncomingMessage: (id) => {
    set((s) => ({
      baleMessages: s.baleMessages.filter((m) => m.id !== id),
    }));
    deleteBaleMessageApi(id).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      deleteBaleIncomingMessageFromFirestore(id).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
    get().addToast('پیام دریافتی حذف شد.', 'info');
  },

  addBaleSendHistory: (input) => {
    const existing = get().baleSendHistory;
    const minOrder = existing.reduce(
      (min, item) => (item.displayOrder < min ? item.displayOrder : min),
      0
    );
    const entry: BaleSendHistoryEntry = {
      ...input,
      id: uid('bhist'),
      displayOrder:
        typeof input.displayOrder === 'number'
          ? input.displayOrder
          : existing.length > 0
          ? minOrder - 1
          : 0,
      sentAt: input.sentAt || new Date().toISOString(),
    };

    set((s) => {
      const next = [entry, ...s.baleSendHistory];
      next.sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
        return b.sentAt.localeCompare(a.sentAt);
      });
      return { baleSendHistory: next };
    });

    createBaleSendHistoryApi(entry).catch(() => undefined);

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      saveBaleSendHistoryToFirestore(entry, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
    return entry;
  },

  updateBaleSendHistory: (id, patch) => {
    set((s) => {
      const next = s.baleSendHistory.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      );
      next.sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
        return b.sentAt.localeCompare(a.sentAt);
      });
      return { baleSendHistory: next };
    });

    const target = get().baleSendHistory.find((item) => item.id === id);
    if (target) {
      updateBaleSendHistoryApi(target).catch((err) => notifyApiMutationError(err, get().addToast));
    }

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      updateBaleSendHistoryInFirestore(id, patch, target, fbUid).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
  },

  moveBaleSendHistoryOrder: (id, direction) => {
    const ordered = [...get().baleSendHistory].sort((a, b) => {
      if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
      if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
      return b.sentAt.localeCompare(a.sentAt);
    });
    const idx = ordered.findIndex((item) => item.id === id);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ordered.length) return;

    const current = ordered[idx];
    const neighbor = ordered[swapIdx];
    const nextOrdered = [...ordered];
    nextOrdered[idx] = neighbor;
    nextOrdered[swapIdx] = current;

    // Normalize displayOrder integers cleanly around swapped pair
    const normalized = nextOrdered.map((item, i) => ({
      ...item,
      displayOrder: i,
    }));
    set({ baleSendHistory: normalized });

    const updatedCurrent = normalized.find((item) => item.id === current.id);
    const updatedNeighbor = normalized.find((item) => item.id === neighbor.id);
    if (updatedCurrent) {
      updateBaleSendHistoryApi(updatedCurrent).catch(() => undefined);
    }
    if (updatedNeighbor) {
      updateBaleSendHistoryApi(updatedNeighbor).catch(() => undefined);
    }

    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      if (updatedCurrent) {
        updateBaleSendHistoryInFirestore(
          updatedCurrent.id,
          { displayOrder: updatedCurrent.displayOrder },
          updatedCurrent,
          fbUid
        ).catch((err) => notifyFirestoreError(err, get().addToast));
      }
      if (updatedNeighbor) {
        updateBaleSendHistoryInFirestore(
          updatedNeighbor.id,
          { displayOrder: updatedNeighbor.displayOrder },
          updatedNeighbor,
          fbUid
        ).catch((err) => notifyFirestoreError(err, get().addToast));
      }
    }
    void get().persistLocal();
  },

  deleteBaleSendHistory: (id) => {
    set((s) => ({
      baleSendHistory: s.baleSendHistory.filter((item) => item.id !== id),
    }));
    deleteBaleSendHistoryApi(id).catch((err) => notifyApiMutationError(err, get().addToast));
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      deleteBaleSendHistoryFromFirestore(id).catch((err) =>
        notifyFirestoreError(err, get().addToast)
      );
    }
    void get().persistLocal();
    get().addToast('رکورد ارسال از تاریخچه حذف شد.', 'info');
  },

  updateSettings: (patch) => {
    set((s) => ({ settings: { ...s.settings, ...patch } }));
    if (get().authUser?.isAdmin) {
      const nextSettings = get().settings;
      if (settingsSyncTimer) clearTimeout(settingsSyncTimer);
      settingsSyncTimer = setTimeout(() => {
        settingsSyncTimer = null;
        if (get().authUser?.isAdmin) {
          void updateWorkspaceSettingsApi(get().settings).catch((err) =>
            notifyApiMutationError(err, get().addToast)
          );
        }
        const activeUser = auth.currentUser;
        if (activeUser?.emailVerified && get().authUser?.isAdmin) {
          syncUserProfileToFirestore(activeUser, nextSettings).catch((err) =>
            notifyFirestoreError(err, get().addToast)
          );
        }
      }, 450);
      if ('cardDisplayConfig' in patch || 'customLogoDataUrl' in patch) {
        scheduleWorkspaceSync(get);
      }
    }
    void get().persistLocal();
  },

  restoreFromBackup: async (mode, data) => {
    const s = get();
    let nextMachines = data.machines;
    if (mode === 'merge') {
      const map = new Map(s.machines.map((m) => [m.id, m]));
      data.machines.forEach((m) => map.set(m.id, m));
      nextMachines = Array.from(map.values());
    }

    const nextFields = data.fields || s.fields;
    const nextPresets = data.presets || s.presets;
    const nextStatuses = data.statuses || s.statuses;
    const nextSettings = data.settings ? { ...s.settings, ...data.settings } : s.settings;

    set({
      machines: nextMachines,
      fields: nextFields,
      presets: nextPresets,
      statuses: nextStatuses,
      customers: data.customers || s.customers,
      reminders: data.reminders || s.reminders,
      settings: nextSettings,
    });

    if (get().authUser?.isAdmin) {
      await syncFullSnapshotApi({
        machines: nextMachines,
        fields: nextFields,
        presets: nextPresets,
        statuses: nextStatuses,
        customers: data.customers || s.customers,
        reminders: data.reminders || s.reminders,
        baleSubscribers: s.baleSubscribers,
        baleMessages: s.baleMessages,
        baleSendHistory: s.baleSendHistory,
        activityLog: s.activityLog,
        settings: nextSettings,
      }).catch((err) => notifyApiMutationError(err, get().addToast));
    }

    const current = get().authUser?.isAdmin ? auth.currentUser : null;
    if (current?.emailVerified) {
      try {
        await pushFullAccountSnapshotToFirestore({
          fbUser: current,
          settings: nextSettings,
          fields: nextFields,
          presets: nextPresets,
          statuses: nextStatuses,
          machines: nextMachines.slice(0, 100),
          customers: (data.customers || s.customers).slice(0, 100),
          reminders: (data.reminders || s.reminders).slice(0, 100),
          baleSubscribers: s.baleSubscribers,
          baleMessages: s.baleMessages,
          baleSendHistory: s.baleSendHistory,
          activityLog: s.activityLog,
        });
      } catch (err) {
        notifyFirestoreError(err, get().addToast);
      }
    }

    get().logActivity('بازیابی نسخه پشتیبان', `بازیابی به روش ${mode === 'merge' ? 'ادغام' : 'جایگزینی'} انجام شد.`);
    await get().persistLocal();

    const token = getAccessToken();
    if (token && navigator.onLine && get().settings.spreadsheetId && get().settings.sheetTabName) {
      await get().syncNow('push');
    } else {
      get().addToast('نسخه پشتیبان با موفقیت بازیابی و در حساب ذخیره شد.', 'success');
    }
  },

  triggerDriveBackup: async () => {
    const token = getAccessToken();
    const s = get();
    if (!token) {
      get().addToast('برای ذخیره بکاپ در گوگل درایو ابتدا مجوز درایو را متصل کنید.', 'warning');
      return;
    }
    const payload = buildBackupPayload({
      machines: s.machines,
      fields: s.fields,
      presets: s.presets,
      statuses: s.statuses,
      customers: s.customers,
      reminders: s.reminders,
      activityLog: s.activityLog,
      settings: s.settings,
    });
    const res = await saveBackupToDriveFolder(token, s.settings.driveRootFolderId, payload);
    get().updateSettings({ lastBackupAt: new Date().toISOString() });
    get().addToast(`پشتیبان «${res.fileName}» در پوشه RCGapp/Backups ذخیره شد.`, 'success');
  },

  logActivity: (action, details, machineId, machineModel) => {
    const userLabel = get().authUser?.displayName || get().user?.name || 'کاربر سیستم RCG';
    const entry: ActivityLogEntry = {
      id: uid('act'),
      action,
      details,
      machineId,
      machineModel,
      timestamp: new Date().toISOString(),
      user: userLabel,
    };
    set((s) => ({ activityLog: [entry, ...s.activityLog].slice(0, 200) }));
    if (get().authUser) {
      logActivityApi(entry).catch(() => undefined);
    }
    const fbUid = get().authUser?.isAdmin ? getVerifiedFirebaseUid() : null;
    if (fbUid) {
      saveActivityLogToFirestore(entry, fbUid).catch((err) =>
        console.warn('Activity log Firestore write warning:', err)
      );
    }
    void get().persistLocal();
  },
}));
