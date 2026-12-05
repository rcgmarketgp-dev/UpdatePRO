export type FieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'dropdown'
  | 'multi-select'
  | 'yes-no'
  | 'price'
  | 'url';

export interface FieldDefinition {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  visible: boolean;
  order: number;
  options?: string[];
  unit?: string;
  category?: 'basic' | 'technical' | 'financial' | 'custom';
  isSystem?: boolean;
}

export interface FieldPreset {
  id: string;
  name: string;
  machineType: string;
  fieldKeys: string[];
}

export interface StatusDefinition {
  id: string;
  label: string;
  color: string; // hex
  tone: 'amber' | 'emerald' | 'blue' | 'slate' | 'rose' | 'violet';
  order: number;
  isDefault?: boolean;
}

export interface StatusHistoryEntry {
  id: string;
  fromStatusId: string | null;
  toStatusId: string;
  changedAt: string;
  note?: string;
  salePrice?: number;
  buyerName?: string;
  saleDate?: string;
}

export interface MachinePhoto {
  id: string;
  driveFileId?: string;
  url: string;
  thumbnailUrl?: string;
  name: string;
  category: 'before' | 'after' | 'other';
  folderPath?: string;
  order: number;
  createdAt: string;
}

export interface OverhaulLogEntry {
  id: string;
  date: string;
  title: string;
  description: string;
  partsReplaced: string;
  cost: number;
  technician?: string;
}

export interface MachineDocument {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  driveFileId?: string;
  url: string;
  uploadedAt: string;
}

export interface PublicShareConfig {
  enabled: boolean;
  token: string;
  expiresAt?: string;
  selectedFields: string[];
  includePrice: boolean;
  includeStatus: boolean;
  includeContact: boolean;
  selectedPhotoIds: string[];
}

export interface Machine {
  id: string;
  sheetRowIndex?: number;
  model: string;
  brand: string;
  machineType: string;
  statusId: string;
  specs: Record<string, string | number | boolean | string[]>;
  photos: MachinePhoto[];
  coverPhotoId?: string;
  previewPhotoIds?: string[];
  photoDirectoryPath?: string;
  photoDirectoryDriveId?: string;
  driveFolderId?: string;
  beforeFolderId?: string;
  afterFolderId?: string;
  docsFolderId?: string;
  overhaulLogs: OverhaulLogEntry[];
  documents: MachineDocument[];
  statusHistory: StatusHistoryEntry[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  soldInfo?: {
    price: number;
    buyer: string;
    date: string;
  };
  publicShare?: PublicShareConfig;
  isDeleted?: boolean;
  deletedAt?: string;
}

export interface CustomerLead {
  id: string;
  name: string;
  phone: string;
  company?: string;
  city?: string;
  interestedMachineIds: string[];
  status: 'new' | 'negotiating' | 'quoted' | 'won' | 'lost';
  nextFollowUp?: string;
  notes: string;
  createdAt: string;
}

export interface BaleSubscriber {
  id: string;
  chatId: string;
  firstName: string;
  lastName?: string;
  fullName: string;
  username?: string;
  phone?: string;
  startedAt: string;
  lastMessageAt?: string;
  lastText?: string;
  hasStartedBot: boolean;
  notes?: string;
  linkedCustomerId?: string;
}

export interface BaleIncomingMessage {
  id: string;
  updateId: number;
  messageId?: number;
  chatId: string;
  senderName: string;
  username?: string;
  phone?: string;
  text: string;
  messageType: 'text' | 'contact' | 'photo' | 'document' | 'other';
  receivedAt: string;
  isRead: boolean;
  linkedSubscriberId?: string;
  linkedCustomerId?: string;
}

export type BaleSendCategory =
  | 'single_contact'
  | 'bulk_contacts'
  | 'channel_group'
  | 'direct_id'
  | 'share_wizard';

export type BaleSendTargetType =
  | 'subscriber'
  | 'channel'
  | 'crm'
  | 'direct_id'
  | 'phone_resolved';

export interface BaleSendHistoryMachineItem {
  machineId: string;
  model: string;
  brand: string;
  machineType: string;
  photoCount: number;
}

export interface BaleSendHistoryRecipientItem {
  chatId: string;
  name: string;
  phone?: string;
  targetType: BaleSendTargetType;
  ok: boolean;
  messageId?: number;
  albumSent?: boolean;
  error?: string;
}

export interface BaleSendHistoryEntry {
  id: string;
  category: BaleSendCategory;
  campaignLabel?: string;
  machines: BaleSendHistoryMachineItem[];
  recipients: BaleSendHistoryRecipientItem[];
  captionPreview: string;
  totalSent: number;
  totalFailed: number;
  totalPhotos: number;
  status: 'success' | 'partial' | 'failed';
  source: 'machines_list' | 'bale_settings' | 'share_wizard';
  displayOrder: number;
  pinned?: boolean;
  sentAt: string;
}

export interface MaintenanceReminder {
  id: string;
  machineId: string;
  title: string;
  dueDate: string;
  completed: boolean;
  priority: 'low' | 'medium' | 'high';
  notes?: string;
}

export interface ActivityLogEntry {
  id: string;
  machineId?: string;
  machineModel?: string;
  action: string;
  details: string;
  timestamp: string;
  user: string;
}

export interface SyncQueueItem {
  id: string;
  type: 'upsert_machine' | 'delete_machine' | 'sync_headers';
  machineId?: string;
  createdAt: string;
  retries: number;
}

export interface SyncConflict {
  machineId: string;
  localMachine: Machine;
  remoteMachine: Machine;
}

export type UserRole = 'owner' | 'editor' | 'viewer';
export type LayoutStyle = 'sidebar' | 'topbar-grid' | 'compact-table' | 'mobile-tabs';
export type ColorTheme = 'rcg-navy' | 'industrial-orange' | 'forest' | 'graphite' | 'purple';

export interface CardDisplayConfig {
  showNameAndModel: boolean;
  showCustomerName: boolean;
  showBrand: boolean;
  showOriginCountry: boolean;
  showMotorPower: boolean;
  showWorkingDimensions: boolean;
  showSalePrice: boolean;
  showYear: boolean;
  showStatus: boolean;
  autoPlaySlideshow: boolean;
  slideshowIntervalSec: number;
  extraFieldKeys: string[];
}

export interface AppSettings {
  themeMode: 'light' | 'dark' | 'auto';
  colorTheme: ColorTheme;
  layoutStyle: LayoutStyle;
  fontSize: 'sm' | 'md' | 'lg';
  density: 'compact' | 'comfortable';
  calendar: 'jalali' | 'gregorian';
  currency: 'toman' | 'rial';
  userRole: UserRole;
  companyName: string;
  companyTagline: string;
  contactPhone: string;
  contactAddress: string;
  customLogoDataUrl?: string;
  spreadsheetId?: string;
  spreadsheetName?: string;
  sheetTabName?: string;
  driveRootFolderId?: string;
  driveRootFolderName?: string;
  autoBackupSchedule: 'off' | 'daily' | 'weekly';
  lastBackupAt?: string;
  notificationsEnabled: boolean;
  shareCaptionTemplate?: string;
  emailSubjectTemplate?: string;
  cardDisplayConfig?: CardDisplayConfig;
}

export type NavPage =
  | 'dashboard'
  | 'machines'
  | 'profile'
  | 'drive-gallery'
  | 'fields'
  | 'crm'
  | 'calendar'
  | 'bale-settings'
  | 'history'
  | 'trash'
  | 'settings'
  | 'users';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
  isActive: boolean;
  rolePreset: 'admin' | 'viewer' | 'sales' | 'technician' | 'operator' | 'custom';
  mustChangePassword: boolean;
  permissions: import('../utils/permissions').PermissionMatrix;
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface AdminUserRecord extends AuthUser {
  updatedAt: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  app: 'RCG Machine Manager';
  machines: Machine[];
  fields: FieldDefinition[];
  presets: FieldPreset[];
  statuses: StatusDefinition[];
  customers: CustomerLead[];
  reminders: MaintenanceReminder[];
  activityLog: ActivityLogEntry[];
  settings: AppSettings;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
  undoAction?: () => void;
}
