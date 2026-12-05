import type { AuthUser, NavPage } from '../types';

export type AccessLevel = 'none' | 'view' | 'edit';

export type PermissionResourceKey =
  | 'dashboard'
  | 'machines'
  | 'crm'
  | 'calendar'
  | 'driveGallery'
  | 'baleBot'
  | 'sendHistory'
  | 'fields'
  | 'trash';

export type PermissionMatrix = Record<PermissionResourceKey, AccessLevel>;

export type RolePresetKey = 'viewer' | 'sales' | 'technician' | 'operator' | 'custom';

export interface PermissionResourceMeta {
  key: PermissionResourceKey;
  label: string;
  description: string;
  allowEdit: boolean;
}

export const PERMISSION_RESOURCES: PermissionResourceMeta[] = [
  {
    key: 'dashboard',
    label: 'داشبورد و گزارش‌ها',
    description: 'نمای کلی آمار، ارزش موجودی و گزارش‌های مدیریتی',
    allowEdit: false,
  },
  {
    key: 'machines',
    label: 'دستگاه‌ها و پروفایل فنی',
    description: 'کاتالوگ دستگاه‌ها، گزارش اورهال، تصاویر و QR/اشتراک‌گذاری',
    allowEdit: true,
  },
  {
    key: 'crm',
    label: 'مشتریان و پیگیری فروش (CRM)',
    description: 'فهرست مشتریان، سرنخ‌ها و پیام‌های دریافتی ربات بله',
    allowEdit: true,
  },
  {
    key: 'calendar',
    label: 'تقویم سرویس و یادآورها',
    description: 'زمان‌بندی اورهال، سرویس‌های دوره‌ای و پیگیری‌ها',
    allowEdit: true,
  },
  {
    key: 'driveGallery',
    label: 'گالری پوشه درایو',
    description: 'مشاهده و مدیریت پوشه‌های تصاویر دستگاه‌ها',
    allowEdit: true,
  },
  {
    key: 'baleBot',
    label: 'ربات و ارسال در بله',
    description: 'مدیریت مخاطبین استارت‌کننده و ارسال پیام/کاتالوگ در بله',
    allowEdit: true,
  },
  {
    key: 'sendHistory',
    label: 'تاریخچه ارسال‌های بله',
    description: 'گزارش ارسال‌های انجام‌شده، دسته‌بندی و ارسال مجدد',
    allowEdit: true,
  },
  {
    key: 'fields',
    label: 'ستون‌ها و فیلدهای فنی',
    description: 'ساختار مشخصات فنی و پکیج‌های قالب دستگاه‌ها',
    allowEdit: true,
  },
  {
    key: 'trash',
    label: 'سطل بازیافت',
    description: 'مشاهده، بازیابی یا حذف دائمی دستگاه‌های حذف‌شده',
    allowEdit: true,
  },
];

export const EMPTY_PERMISSIONS: PermissionMatrix = {
  dashboard: 'none',
  machines: 'none',
  crm: 'none',
  calendar: 'none',
  driveGallery: 'none',
  baleBot: 'none',
  sendHistory: 'none',
  fields: 'none',
  trash: 'none',
};

export const FULL_ADMIN_PERMISSIONS: PermissionMatrix = {
  dashboard: 'edit',
  machines: 'edit',
  crm: 'edit',
  calendar: 'edit',
  driveGallery: 'edit',
  baleBot: 'edit',
  sendHistory: 'edit',
  fields: 'edit',
  trash: 'edit',
};

export const ROLE_PRESETS: Record<
  Exclude<RolePresetKey, 'custom'>,
  { label: string; description: string; permissions: PermissionMatrix }
> = {
  viewer: {
    label: 'مشاهده‌گر محدود',
    description: 'فقط مشاهده داشبورد، فهرست دستگاه‌ها و تقویم بدون دسترسی تغییر یا بخش‌های حساس',
    permissions: {
      dashboard: 'view',
      machines: 'view',
      crm: 'none',
      calendar: 'view',
      driveGallery: 'view',
      baleBot: 'none',
      sendHistory: 'none',
      fields: 'none',
      trash: 'none',
    },
  },
  sales: {
    label: 'کارشناس فروش و CRM',
    description: 'مشاهده دستگاه‌ها به همراه مدیریت مشتریان، پیگیری فروش و ارسال بله',
    permissions: {
      dashboard: 'view',
      machines: 'view',
      crm: 'edit',
      calendar: 'view',
      driveGallery: 'view',
      baleBot: 'edit',
      sendHistory: 'view',
      fields: 'none',
      trash: 'none',
    },
  },
  technician: {
    label: 'کارشناس فنی و کارگاه',
    description: 'ویرایش دستگاه‌ها، ثبت گزارش اورهال، گالری و تقویم سرویس',
    permissions: {
      dashboard: 'view',
      machines: 'edit',
      crm: 'none',
      calendar: 'edit',
      driveGallery: 'edit',
      baleBot: 'none',
      sendHistory: 'none',
      fields: 'view',
      trash: 'none',
    },
  },
  operator: {
    label: 'اپراتور کامل عملیات',
    description: 'دسترسی کامل عملیاتی به همه ماژول‌ها به‌جز تنظیمات سیستم و مدیریت کاربران',
    permissions: {
      dashboard: 'view',
      machines: 'edit',
      crm: 'edit',
      calendar: 'edit',
      driveGallery: 'edit',
      baleBot: 'edit',
      sendHistory: 'edit',
      fields: 'edit',
      trash: 'edit',
    },
  },
};

export const ROLE_PRESET_LABELS: Record<RolePresetKey | 'admin', string> = {
  admin: 'مدیر سیستم (دسترسی کامل)',
  viewer: ROLE_PRESETS.viewer.label,
  sales: ROLE_PRESETS.sales.label,
  technician: ROLE_PRESETS.technician.label,
  operator: ROLE_PRESETS.operator.label,
  custom: 'دسترسی سفارشی',
};

export const PAGE_TO_RESOURCE: Record<NavPage, PermissionResourceKey | 'admin_only'> = {
  dashboard: 'dashboard',
  machines: 'machines',
  profile: 'machines',
  crm: 'crm',
  calendar: 'calendar',
  'drive-gallery': 'driveGallery',
  'bale-settings': 'baleBot',
  history: 'sendHistory',
  fields: 'fields',
  trash: 'trash',
  settings: 'admin_only',
  users: 'admin_only',
};

export function sanitizePermissions(
  raw: Partial<Record<string, unknown>> | null | undefined
): PermissionMatrix {
  const result: PermissionMatrix = { ...EMPTY_PERMISSIONS };
  if (!raw || typeof raw !== 'object') return result;

  for (const meta of PERMISSION_RESOURCES) {
    const val = raw[meta.key];
    if (val === 'edit') {
      result[meta.key] = meta.allowEdit ? 'edit' : 'view';
    } else if (val === 'view') {
      result[meta.key] = 'view';
    } else {
      result[meta.key] = 'none';
    }
  }
  return result;
}

export function detectRolePreset(permissions: PermissionMatrix): RolePresetKey {
  for (const [presetKey, cfg] of Object.entries(ROLE_PRESETS) as Array<
    [Exclude<RolePresetKey, 'custom'>, (typeof ROLE_PRESETS)['viewer']]
  >) {
    const allMatch = PERMISSION_RESOURCES.every(
      (meta) => permissions[meta.key] === cfg.permissions[meta.key]
    );
    if (allMatch) return presetKey;
  }
  return 'custom';
}

export function hasResourceAccess(
  authUser: AuthUser | null | undefined,
  resource: PermissionResourceKey,
  requiredLevel: 'view' | 'edit' = 'view'
): boolean {
  if (!authUser || !authUser.isActive) return false;
  if (authUser.isAdmin) return true;
  const level = authUser.permissions?.[resource] ?? 'none';
  if (requiredLevel === 'view') {
    return level === 'view' || level === 'edit';
  }
  return level === 'edit';
}

export function canAccessPage(
  authUser: AuthUser | null | undefined,
  page: NavPage
): boolean {
  if (!authUser || !authUser.isActive) return false;
  if (authUser.isAdmin) return true;
  const res = PAGE_TO_RESOURCE[page];
  if (res === 'admin_only') return false;
  return hasResourceAccess(authUser, res, 'view');
}

export function firstAllowedPage(authUser: AuthUser | null | undefined): NavPage {
  if (!authUser || !authUser.isActive) return 'dashboard';
  if (authUser.isAdmin) return 'dashboard';
  const orderedPages: NavPage[] = [
    'dashboard',
    'machines',
    'crm',
    'calendar',
    'drive-gallery',
    'bale-settings',
    'history',
    'fields',
    'trash',
  ];
  for (const page of orderedPages) {
    if (canAccessPage(authUser, page)) return page;
  }
  return 'dashboard';
}

export function summarizePermissions(authUser: {
  isAdmin: boolean;
  permissions: PermissionMatrix;
}): string {
  if (authUser.isAdmin) return 'دسترسی کامل مدیریت سامانه';
  const viewCount = PERMISSION_RESOURCES.filter(
    (r) => authUser.permissions[r.key] === 'view'
  ).length;
  const editCount = PERMISSION_RESOURCES.filter(
    (r) => authUser.permissions[r.key] === 'edit'
  ).length;
  if (viewCount === 0 && editCount === 0) return 'بدون دسترسی بخش';
  const parts: string[] = [];
  if (editCount > 0) parts.push(`${editCount} بخش ویرایش`);
  if (viewCount > 0) parts.push(`${viewCount} بخش مشاهده`);
  return parts.join(' · ');
}
