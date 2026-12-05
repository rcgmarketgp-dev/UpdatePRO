import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  Cloud,
  CloudUpload,
  Cpu,
  Database,
  Download,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LogOut,
  MessageSquareText,
  Monitor,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  User,
  X,
  Eye,
  Maximize2,
  Zap,
  Globe,
} from 'lucide-react';
import { SettingsTab, useAppStore } from '../store/useAppStore';
import {
  BackupPayload,
  CardDisplayConfig,
  ColorTheme,
  LayoutStyle,
  UserRole,
} from '../types';
import {
  DEFAULT_CARD_DISPLAY_CONFIG,
  DEFAULT_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_SHARE_CAPTION_TEMPLATE,
} from '../utils/defaults';
import { getAccessToken } from '../services/googleAuth';
import { getSpreadsheetMetadata, listUserSpreadsheets } from '../services/sheetsService';
import { listDriveFolders } from '../services/driveService';
import {
  analyzeBackupDiff,
  BackupDiffSummary,
  buildBackupPayload,
  downloadBackupFile,
} from '../services/backupService';
import { BaleStatusResponse, getBaleStatus } from '../services/baleService';
import {
  buildUnifiedMachineCaption,
  resolveEffectiveCaptionTemplate,
} from '../services/shareService';
import { compressImageFile, fileToDataUrl } from '../utils/imageCompression';
import { formatDate, formatPrice, toPersianDigits } from '../utils/jalali';
import { GoogleSignInButton } from '../components/common/GoogleSignInButton';
import { DriveImage } from '../components/common/DriveImage';

interface AdminTabMeta {
  id: SettingsTab;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}

const ADMIN_TABS: AdminTabMeta[] = [
  {
    id: 'appearance',
    label: 'برندینگ و ظاهر سامانه',
    subtitle: 'لوگو، تم رنگی، چیدمان و تقویم',
    icon: Palette,
  },
  {
    id: 'catalog',
    label: 'کاتالوگ، کارت‌ها و وضعیت‌ها',
    subtitle: 'فیلدهای کارت، اسلایدشو و وضعیت دستگاه',
    icon: LayoutGrid,
  },
  {
    id: 'messaging',
    label: 'قالب پیام و اشتراک‌گذاری',
    subtitle: 'کپشن خودکار، متغیرها و موضوع ایمیل',
    icon: MessageSquareText,
  },
  {
    id: 'integrations',
    label: 'اتصالات ابری و ربات بله',
    subtitle: 'گوگل شیت، درایو و وضعیت سرویس بله',
    icon: Cloud,
  },
  {
    id: 'system',
    label: 'دسترسی و پشتیبان‌گیری',
    subtitle: 'نقش کاربری، بکاپ، بازیابی و بازیافت',
    icon: Shield,
  },
];

const COLOR_THEMES: { id: ColorTheme; label: string; color: string; accent: string }[] = [
  { id: 'rcg-navy', label: 'سرمه‌ای و آبی RCG', color: '#0B1F4B', accent: '#1E6BFF' },
  { id: 'industrial-orange', label: 'نارنجی صنعتی', color: '#1F2937', accent: '#EA580C' },
  { id: 'forest', label: 'سبز صنعتی', color: '#064E3B', accent: '#059669' },
  { id: 'graphite', label: 'گرافیتی مدرن', color: '#18181B', accent: '#3F3F46' },
  { id: 'purple', label: 'بنفش سازمانی', color: '#2E1065', accent: '#6D28D9' },
];

const LAYOUT_STYLES: { id: LayoutStyle; label: string; desc: string }[] = [
  {
    id: 'sidebar',
    label: 'منوی کناری (Sidebar)',
    desc: 'ناوبری دسته‌بندی‌شده در ستون راست با فضای کار کامل',
  },
  {
    id: 'topbar-grid',
    label: 'نوار بالا + شبکه کارتی',
    desc: 'منوی افقی خلوت در بالا مناسب مرور سریع کارت‌ها',
  },
  {
    id: 'compact-table',
    label: 'حالت حرفه‌ای فشرده',
    desc: 'حداکثر عرض صفحه برای ثبت سریع و مرور جدولی',
  },
  {
    id: 'mobile-tabs',
    label: 'نوار پایین موبایلی',
    desc: 'دسترسی انگشتی سریع در تبلت و موبایل',
  },
];

const ROLE_OPTIONS: Array<{
  id: UserRole;
  title: string;
  desc: string;
}> = [
  {
    id: 'owner',
    title: 'مالک (دسترسی کامل)',
    desc: 'دسترسی کامل به ثبت، ویرایش، حذف، اتصالات و مدیریت کل سامانه',
  },
  {
    id: 'editor',
    title: 'ویرایشگر (عملیاتی)',
    desc: 'امکان ثبت و ویرایش دستگاه‌ها، مشتریان، ارسال بله و مدیریت اسناد',
  },
  {
    id: 'viewer',
    title: 'مشاهده‌گر (فقط خواندنی)',
    desc: 'نمای امن فقط خواندنی برای بررسی کاتالوگ و آمار بدون امکان تغییر',
  },
];

const CAPTION_TOKENS = [
  { token: '{{model}}', label: 'مدل' },
  { token: '{{brand}}', label: 'برند' },
  { token: '{{machineType}}', label: 'نوع' },
  { token: '{{yearLine}}', label: 'سطر سال ساخت' },
  { token: '{{statusLine}}', label: 'سطر وضعیت' },
  { token: '{{specsSection}}', label: 'فهرست مشخصات' },
  { token: '{{priceLine}}', label: 'قیمت فروش' },
  { token: '{{linkLine}}', label: 'لینک صفحه دستگاه' },
  { token: '{{contactSection}}', label: 'بلوک کامل تماس' },
  { token: '{{date}}', label: 'تاریخ' },
];

const LayoutSchematic: React.FC<{ styleId: LayoutStyle; active: boolean }> = ({
  styleId,
  active,
}) => {
  const accent = active ? 'bg-[var(--rcg-accent)]' : 'bg-slate-400 dark:bg-slate-600';
  const muted = 'bg-slate-200 dark:bg-slate-700';

  if (styleId === 'sidebar') {
    return (
      <div className="h-12 w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 flex gap-1 shrink-0">
        <div className={`w-4 rounded-sm ${accent}`} />
        <div className="flex-1 flex flex-col gap-1">
          <div className={`h-2 rounded-sm ${muted}`} />
          <div className={`flex-1 rounded-sm ${muted} opacity-60`} />
        </div>
      </div>
    );
  }
  if (styleId === 'topbar-grid') {
    return (
      <div className="h-12 w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 flex flex-col gap-1 shrink-0">
        <div className={`h-2.5 rounded-sm ${accent}`} />
        <div className="flex-1 grid grid-cols-3 gap-1">
          <div className={`rounded-sm ${muted}`} />
          <div className={`rounded-sm ${muted}`} />
          <div className={`rounded-sm ${muted}`} />
        </div>
      </div>
    );
  }
  if (styleId === 'compact-table') {
    return (
      <div className="h-12 w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 flex flex-col gap-1 shrink-0">
        <div className={`h-2 rounded-sm ${accent}`} />
        <div className="flex-1 flex flex-col gap-0.5">
          <div className={`h-2 rounded-xs ${muted}`} />
          <div className={`h-2 rounded-xs ${muted} opacity-70`} />
          <div className={`h-2 rounded-xs ${muted} opacity-50`} />
        </div>
      </div>
    );
  }
  return (
    <div className="h-12 w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 flex flex-col gap-1 shrink-0">
      <div className={`flex-1 rounded-sm ${muted} opacity-70`} />
      <div className={`h-2.5 rounded-sm ${accent}`} />
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const {
    user,
    firestoreReady,
    hasWorkspaceToken,
    lastSyncedAt,
    syncError,
    isSigningIn,
    isSyncing,
    machines,
    fields,
    presets,
    statuses,
    customers,
    reminders,
    baleSubscribers,
    baleSendHistory,
    activityLog,
    settings,
    settingsActiveTab,
    setSettingsActiveTab,
    setActivePage,
    updateSettings,
    signInWithGoogle,
    signOutGoogle,
    saveAllToAccount,
    syncNow,
    addCustomStatus,
    deleteCustomStatus,
    restoreFromBackup,
    triggerDriveBackup,
    openConfirm,
    addToast,
  } = useAppStore();

  const [spreadsheets, setSpreadsheets] = useState<{ id: string; name: string }[]>([]);
  const [driveFolders, setDriveFolders] = useState<{ id: string; name: string }[]>([]);
  const [loadingCloudLists, setLoadingCloudLists] = useState(false);

  const [newStatusLabel, setNewStatusLabel] = useState('');
  const [newStatusColor, setNewStatusColor] = useState('#8B5CF6');

  const [pendingBackup, setPendingBackup] = useState<BackupPayload | null>(null);
  const [backupDiff, setBackupDiff] = useState<BackupDiffSummary | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');

  const [baleStatus, setBaleStatus] = useState<BaleStatusResponse | null>(null);
  const [loadingBaleStatus, setLoadingBaleStatus] = useState(false);

  const captionTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);
  const trashCount = useMemo(() => machines.filter((m) => m.isDeleted).length, [machines]);
  const sampleMachine = activeMachines[0];

  useEffect(() => {
    if (settingsActiveTab !== 'integrations') return;
    let cancelled = false;
    setLoadingBaleStatus(true);
    getBaleStatus()
      .then((res) => {
        if (!cancelled) setBaleStatus(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingBaleStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, [settingsActiveTab]);

  const handleLoadCloudLists = async () => {
    const token = getAccessToken();
    if (!token) {
      addToast('ابتدا با حساب گوگل وارد شوید.', 'warning');
      return;
    }
    setLoadingCloudLists(true);
    try {
      const [sheets, folders] = await Promise.all([
        listUserSpreadsheets(token),
        listDriveFolders(token, 'root'),
      ]);
      setSpreadsheets(sheets);
      setDriveFolders(folders);
    } finally {
      setLoadingCloudLists(false);
    }
  };

  const handleSelectSpreadsheet = async (spreadsheetId: string) => {
    const token = getAccessToken();
    if (!token || !spreadsheetId) return;
    const meta = await getSpreadsheetMetadata(token, spreadsheetId);
    const tab = meta.sheetTabs[0]?.title || 'Machines';
    updateSettings({ spreadsheetId, spreadsheetName: meta.title, sheetTabName: tab });
    addToast(`اسپردشیت «${meta.title}» انتخاب شد.`, 'success');
    await syncNow('pull');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 480, 0.85);
      updateSettings({ customLogoDataUrl: compressed.dataUrl });
    } catch {
      const dataUrl = await fileToDataUrl(file);
      updateSettings({ customLogoDataUrl: dataUrl });
    }
    addToast('لوگوی اختصاصی ذخیره شد و در حساب کاربری و خروجی‌ها اعمال می‌شود.', 'success');
    e.target.value = '';
  };

  const handleExportJsonBackup = () => {
    const payload = buildBackupPayload({
      machines,
      fields,
      presets,
      statuses,
      customers,
      reminders,
      activityLog,
      settings,
    });
    downloadBackupFile(payload);
    updateSettings({ lastBackupAt: new Date().toISOString() });
    addToast('فایل پشتیبان JSON دانلود شد.', 'success');
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as BackupPayload;
      if (!parsed.machines || !Array.isArray(parsed.machines)) {
        throw new Error('فرمت فایل پشتیبان معتبر نیست.');
      }
      setPendingBackup(parsed);
      setBackupDiff(analyzeBackupDiff(parsed, machines.map((m) => m.id)));
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در خواندن فایل پشتیبان', 'error');
    }
    e.target.value = '';
  };

  const handleConfirmRestore = () => {
    if (!pendingBackup) return;
    openConfirm({
      title: 'تایید بازیابی نسخه پشتیبان',
      message: `اطلاعات به روش ${
        restoreMode === 'merge' ? 'ادغام با داده‌های فعلی' : 'جایگزینی کامل'
      } بازیابی و با گوگل شیت همگام می‌شوند.`,
      confirmLabel: 'اجرای بازیابی',
      tone: 'warning',
      onConfirm: async () => {
        await restoreFromBackup(restoreMode, pendingBackup);
        setPendingBackup(null);
        setBackupDiff(null);
      },
    });
  };

  const cardDisplayConfig: CardDisplayConfig = {
    ...DEFAULT_CARD_DISPLAY_CONFIG,
    ...(settings.cardDisplayConfig || {}),
  };

  const updateCardDisplay = (patch: Partial<CardDisplayConfig>) => {
    updateSettings({
      cardDisplayConfig: {
        ...cardDisplayConfig,
        ...patch,
      },
    });
  };

  const toggleExtraCardField = (key: string) => {
    const current = cardDisplayConfig.extraFieldKeys || [];
    const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    updateCardDisplay({ extraFieldKeys: next });
  };

  const effectiveCaptionTemplate = resolveEffectiveCaptionTemplate(
    settings.shareCaptionTemplate
  );

  const insertTokenIntoTemplate = (token: string) => {
    const current = effectiveCaptionTemplate;
    const el = captionTextareaRef.current;
    if (!el) {
      updateSettings({ shareCaptionTemplate: `${current}\n${token}` });
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const nextValue = `${current.slice(0, start)}${token}${current.slice(end)}`;
    updateSettings({ shareCaptionTemplate: nextValue });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  // Sample Preview Data for Catalog Card & Caption Preview
  const samplePreview = useMemo(() => {
    const m = sampleMachine;
    const customerName = m
      ? m.soldInfo?.buyer ||
        customers.find((c) => c.interestedMachineIds.includes(m.id))?.name ||
        (typeof m.specs.customerName === 'string' && m.specs.customerName) ||
        'صنایع چوب پارس'
      : 'صنایع چوب پارس';
    const statusObj = statuses.find((s) => s.id === (m?.statusId || 'ready')) || statuses[0];
    const coverPhoto = m ? m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0] : undefined;

    const priceText = formatPrice(
      Number(m?.specs.salePrice || 1450000000),
      settings.currency
    );

    const previewMachine = m || {
      id: 'preview_sample',
      model: 'Biesse Rover A 1532',
      brand: 'Biesse',
      machineType: 'CNC روتر',
      statusId: statusObj?.id || 'ready',
      specs: {
        year: '2021',
        originCountry: 'ایتالیا',
        workingDimensions: '3200×1550 mm',
        motorPower: '9 kW',
        salePrice: 1450000000,
      },
      photos: [],
      overhaulLogs: [],
      documents: [],
      statusHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const renderedCaption = buildUnifiedMachineCaption({
      machine: previewMachine,
      fields,
      statuses,
      settings: {
        ...settings,
        shareCaptionTemplate: effectiveCaptionTemplate,
      },
      publicLink: `${window.location.origin}/?share=pub_${previewMachine.id}`,
    });

    return {
      model: previewMachine.model,
      brand: previewMachine.brand,
      machineType: previewMachine.machineType,
      customerName,
      statusObj,
      coverPhoto,
      year: String(previewMachine.specs.year || '2021'),
      originCountry: String(previewMachine.specs.originCountry || 'ایتالیا'),
      motorPower: String(previewMachine.specs.motorPower || '9 kW'),
      workingDimensions: String(previewMachine.specs.workingDimensions || '3200×1550 mm'),
      priceText,
      slideCount: m ? Math.max((m.previewPhotoIds || []).length, m.photos.length) : 4,
      renderedCaption,
    };
  }, [sampleMachine, customers, statuses, settings, fields, effectiveCaptionTemplate]);

  const activeTabMeta =
    ADMIN_TABS.find((t) => t.id === settingsActiveTab) || ADMIN_TABS[0];

  return (
    <div className="space-y-4 max-w-[1360px] mx-auto">
      {/* Unified Admin Header & Live Quick-Jump Summary */}
      <header className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              پنل مدیریت یکپارچه سامانه
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              مدیریت متمرکز ظاهر و برند، نمایش کارت‌های کاتالوگ، قالب پیام‌ها، اتصالات ابری و تنظیمات دسترسی
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('fields')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
              <span>ستون‌ها و فیلدها</span>
              <span className="font-mono-num text-[11px] text-slate-500">
                ({toPersianDigits(fields.length)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('drive-gallery')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
              <span>گالری درایو</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('bale-settings')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white px-3.5 py-2 text-xs font-semibold hover:opacity-95 whitespace-nowrap"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>مرکز ربات بله</span>
            </button>
          </div>
        </div>

        {/* Clean Unboxed Status Strip (Tabular Numerals, No Pill Enclosures) */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <button
            type="button"
            onClick={() => setActivePage('machines')}
            className="text-right group"
          >
            <div className="text-slate-500 dark:text-slate-400">دستگاه‌های فعال کاتالوگ</div>
            <div className="mt-1 text-base font-extrabold font-mono-num text-slate-900 dark:text-white group-hover:text-[var(--rcg-accent)] transition-colors">
              {toPersianDigits(activeMachines.length)} دستگاه
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSettingsActiveTab('catalog')}
            className="text-right group"
          >
            <div className="text-slate-500 dark:text-slate-400">وضعیت‌ها و ستون‌های فنی</div>
            <div className="mt-1 text-base font-extrabold font-mono-num text-slate-900 dark:text-white group-hover:text-[var(--rcg-accent)] transition-colors">
              {toPersianDigits(statuses.length)} وضعیت · {toPersianDigits(fields.filter((f) => f.visible).length)} ستون فعال
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('history')}
            className="text-right group"
          >
            <div className="text-slate-500 dark:text-slate-400">ارسال‌ها و مخاطبین بله</div>
            <div className="mt-1 text-base font-extrabold font-mono-num text-slate-900 dark:text-white group-hover:text-[var(--rcg-accent)] transition-colors">
              {toPersianDigits(baleSendHistory.length)} ارسال · {toPersianDigits(baleSubscribers.length)} مخاطب
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSettingsActiveTab('integrations')}
            className="text-right group"
          >
            <div className="text-slate-500 dark:text-slate-400">حساب کاربری و فضای ابری</div>
            <div className="mt-1 text-sm font-bold flex items-center gap-1.5 text-slate-900 dark:text-white group-hover:text-[var(--rcg-accent)] transition-colors">
              {user ? (
                syncError ? (
                  <>
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span className="truncate text-rose-600 dark:text-rose-400">خطا در همگام‌سازی</span>
                  </>
                ) : firestoreReady ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">ذخیره ابری فعال · {user.email}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4 text-amber-500 animate-spin shrink-0" />
                    <span className="truncate">در حال اتصال · {user.email}</span>
                  </>
                )
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>حالت دمو (بدون ورود به حساب)</span>
                </>
              )}
            </div>
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Dedicated Sub-Nav + Focused Single-Domain Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Admin Section Navigation */}
        <aside className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 lg:sticky lg:top-20 min-w-0">
          <nav className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-col gap-1.5" aria-label="بخش‌های پنل مدیریت">
            {ADMIN_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = settingsActiveTab === tab.id;
              const tileTone =
                tab.id === 'appearance'
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400'
                  : tab.id === 'catalog'
                  ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400'
                  : tab.id === 'messaging'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                  : tab.id === 'integrations'
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400'
                  : 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400';

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSettingsActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-right transition-all min-w-0 w-full ${
                    active
                      ? 'bg-[#1E6BFF] text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      active ? 'bg-white/20 text-white' : tileTone
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{tab.label}</div>
                    <div
                      className={`text-[11px] mt-0.5 truncate ${
                        active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tab.subtitle}
                    </div>
                  </div>
                  <ChevronLeft
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-white/90' : 'text-slate-300 dark:text-slate-600'
                    }`}
                  />
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Tab Workspace */}
        <div className="lg:col-span-9 space-y-4 min-w-0">
          {/* Active Workspace Heading */}
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {activeTabMeta.label}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {activeTabMeta.subtitle}
              </p>
            </div>
          </div>

          {/* ============================================================== */}
          {/* TAB 1: APPEARANCE, LAYOUT & COMPANY BRANDING                    */}
          {/* ============================================================== */}
          {settingsActiveTab === 'appearance' && (
            <div className="space-y-4">
              {/* Theme Mode, Typography Scale, Color Swatches */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
                  {/* Light / Dark / Auto */}
                  <div>
                    <label className="block font-bold text-slate-800 dark:text-slate-100 mb-2">
                      حالت روشنایی
                    </label>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      {(
                        [
                          { id: 'light', label: 'روشن', icon: Sun },
                          { id: 'dark', label: 'تیره', icon: Moon },
                          { id: 'auto', label: 'خودکار', icon: Monitor },
                        ] as const
                      ).map((m) => {
                        const MIcon = m.icon;
                        const active = settings.themeMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => updateSettings({ themeMode: m.id })}
                            className={`flex items-center justify-center gap-1 py-2 rounded-lg font-semibold transition-colors ${
                              active
                                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <MIcon className="w-3.5 h-3.5" />
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Font Size */}
                  <div>
                    <label className="block font-bold text-slate-800 dark:text-slate-100 mb-2">
                      اندازه متن رابط کاربری
                    </label>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      {(
                        [
                          { id: 'sm', label: 'فشرده' },
                          { id: 'md', label: 'استاندارد' },
                          { id: 'lg', label: 'خوانا' },
                        ] as const
                      ).map((fs) => (
                        <button
                          key={fs.id}
                          type="button"
                          onClick={() => updateSettings({ fontSize: fs.id })}
                          className={`py-2 rounded-lg font-semibold transition-colors ${
                            settings.fontSize === fs.id
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          {fs.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Density */}
                  <div>
                    <label className="block font-bold text-slate-800 dark:text-slate-100 mb-2">
                      تراکم فضای کاری
                    </label>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      {(
                        [
                          { id: 'comfortable', label: 'استاندارد و باز' },
                          { id: 'compact', label: 'فشرده (جدولی)' },
                        ] as const
                      ).map((den) => (
                        <button
                          key={den.id}
                          type="button"
                          onClick={() => updateSettings({ density: den.id })}
                          className={`py-2 rounded-lg font-semibold transition-colors ${
                            settings.density === den.id
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          {den.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Color Palette */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">
                    پالت رنگی سازمانی
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 text-xs">
                    {COLOR_THEMES.map((t) => {
                      const active = settings.colorTheme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => updateSettings({ colorTheme: t.id })}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-right transition-colors ${
                            active
                              ? 'border-[var(--rcg-accent)] bg-blue-50/50 dark:bg-blue-950/30 font-bold text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-4 h-4 rounded-md shrink-0 flex items-center justify-center"
                              style={{ backgroundColor: t.accent }}
                            >
                              {active && <Check className="w-3 h-3 text-white" />}
                            </span>
                            <span className="truncate">{t.label}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Visual Layout Picker */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mb-3">
                    ساختار ناوبری و چیدمان محیط کار
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {LAYOUT_STYLES.map((l) => {
                      const active = settings.layoutStyle === l.id;
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => updateSettings({ layoutStyle: l.id })}
                          className={`p-3.5 rounded-xl border text-right flex items-center gap-3.5 transition-colors ${
                            active
                              ? 'border-[var(--rcg-accent)] bg-blue-50/40 dark:bg-blue-950/25'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <LayoutSchematic styleId={l.id} active={active} />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                              <span>{l.label}</span>
                              {active && <CheckCircle2 className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                              {l.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Brand Identity + Regional Formats */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      هویت برند، لوگو و تنظیمات منطقه‌ای
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      اطلاعات نمایش‌داده‌شده در هدر سامانه، پوستر QR، کاتالوگ PDF و پیام‌های ارسالی
                    </p>
                  </div>

                  {/* Mini Brand Lockup Preview */}
                  <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 shrink-0">
                    {settings.customLogoDataUrl?.trim() ? (
                      <img
                        src={settings.customLogoDataUrl.trim()}
                        alt={settings.companyName}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-lg object-contain bg-white border border-slate-200 p-0.5"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-[var(--rcg-primary)] text-white flex items-center justify-center font-extrabold text-xs">
                        RCG
                      </div>
                    )}
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {settings.companyName || 'RCG'}
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-500">
                        {settings.contactPhone || '—'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1.5">نام مجموعه / برند</label>
                    <input
                      value={settings.companyName}
                      onChange={(e) => updateSettings({ companyName: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1.5">شماره تماس رسمی</label>
                    <input
                      value={settings.contactPhone}
                      onChange={(e) => updateSettings({ contactPhone: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono-num"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1.5">شعار برند در فوتر کاتالوگ و پوستر</label>
                    <input
                      value={settings.companyTagline}
                      onChange={(e) => updateSettings({ companyTagline: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1.5">نوع تقویم نمایشی</label>
                    <select
                      value={settings.calendar}
                      onChange={(e) =>
                        updateSettings({ calendar: e.target.value as 'jalali' | 'gregorian' })
                      }
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    >
                      <option value="jalali">شمسی (جلالی)</option>
                      <option value="gregorian">میلادی</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1.5">واحد پولی سامانه</label>
                    <select
                      value={settings.currency}
                      onChange={(e) =>
                        updateSettings({ currency: e.target.value as 'toman' | 'rial' })
                      }
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    >
                      <option value="toman">تومان</option>
                      <option value="rial">ریال</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-3 pt-1">
                    <label
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <Upload className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
                      <span>آپلود لوگوی اختصاصی</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    {settings.customLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ customLogoDataUrl: undefined })}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>حذف لوگو</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: CATALOG CARDS, LIVE PREVIEW & MACHINE STATUSES          */}
          {/* ============================================================== */}
          {settingsActiveTab === 'catalog' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Card Field & Slideshow Controls */}
                <section className="xl:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        اطلاعات قابل نمایش روی کارت کاتالوگ
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        تغییرات بلافاصله در پیش‌نمایش کنار صفحه و لیست دستگاه‌ها اعمال می‌شوند
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        updateSettings({ cardDisplayConfig: DEFAULT_CARD_DISPLAY_CONFIG });
                        addToast('تنظیمات کارت به حالت پیش‌فرض بازگشت.', 'info');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>بازنشانی پیش‌فرض</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 text-xs">
                    {(
                      [
                        { key: 'showNameAndModel', label: 'نام و مدل دستگاه' },
                        { key: 'showCustomerName', label: 'نام مشتری / خریدار' },
                        { key: 'showBrand', label: 'برند سازنده' },
                        { key: 'showOriginCountry', label: 'کشور سازنده' },
                        { key: 'showMotorPower', label: 'قدرت موتور' },
                        { key: 'showWorkingDimensions', label: 'ابعاد کاری' },
                        { key: 'showSalePrice', label: 'قیمت فروش' },
                        { key: 'showYear', label: 'سال ساخت' },
                        { key: 'showStatus', label: 'وضعیت دستگاه' },
                      ] as const
                    ).map((opt) => {
                      const checked = Boolean(cardDisplayConfig[opt.key]);
                      return (
                        <label
                          key={opt.key}
                          className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                            checked
                              ? 'border-[var(--rcg-accent)] bg-blue-50/50 dark:bg-blue-950/30 font-semibold text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => updateCardDisplay({ [opt.key]: e.target.checked })}
                            className="accent-[var(--rcg-accent)] w-4 h-4 rounded"
                          />
                          <span className="truncate">{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>

                  {/* Slideshow Animation Settings */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs items-center">
                    <label className="flex items-center gap-2.5 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cardDisplayConfig.autoPlaySlideshow}
                        onChange={(e) => updateCardDisplay({ autoPlaySlideshow: e.target.checked })}
                        className="accent-[var(--rcg-accent)] w-4 h-4 rounded"
                      />
                      <span>اسلایدشو متحرک عکس‌های منتخب روی کارت</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <label className="font-semibold shrink-0">سرعت اسلاید:</label>
                      <select
                        disabled={!cardDisplayConfig.autoPlaySlideshow}
                        value={cardDisplayConfig.slideshowIntervalSec}
                        onChange={(e) =>
                          updateCardDisplay({ slideshowIntervalSec: Number(e.target.value) })
                        }
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono-num disabled:opacity-50"
                      >
                        <option value={2}>هر ۲ ثانیه</option>
                        <option value={3}>هر ۳ ثانیه</option>
                        <option value={5}>هر ۵ ثانیه</option>
                        <option value={7}>هر ۷ ثانیه</option>
                      </select>
                    </div>
                  </div>

                  {/* Extra Dynamic Fields */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        فیلدهای سفارشی تکمیلی روی کارت:
                      </span>
                      <button
                        type="button"
                        onClick={() => setActivePage('fields')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                        <span>مدیریت ستون‌ها</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {fields
                        .filter(
                          (f) =>
                            ![
                              'model',
                              'brand',
                              'machineType',
                              'year',
                              'originCountry',
                              'motorPower',
                              'workingDimensions',
                              'salePrice',
                            ].includes(f.key)
                        )
                        .map((f) => {
                          const active = (cardDisplayConfig.extraFieldKeys || []).includes(f.key);
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => toggleExtraCardField(f.key)}
                              className={`px-3 py-1.5 rounded-xl border font-semibold transition-colors ${
                                active
                                  ? 'border-[var(--rcg-accent)] bg-[var(--rcg-primary)] text-white'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              {f.label}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </section>

                {/* Live Interactive Catalog Card Preview */}
                <aside className="xl:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      پیش‌نمایش زنده کارت کاتالوگ
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePage('drive-gallery')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/40"
                    >
                      <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>اتصال پوشه درایو</span>
                    </button>
                  </div>

                  <div className="rounded-[24px] border border-slate-200/90 dark:border-slate-800 p-3 bg-white dark:bg-slate-950/70">
                    <div className="relative aspect-[16/10] rounded-2xl bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <DriveImage
                        src={samplePreview.coverPhoto?.url}
                        thumbnailUrl={samplePreview.coverPhoto?.thumbnailUrl}
                        driveFileId={samplePreview.coverPhoto?.driveFileId}
                        alt={samplePreview.model}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/25 to-transparent pointer-events-none" />
                      {cardDisplayConfig.showStatus && samplePreview.statusObj && (
                        <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-xl bg-white/95 dark:bg-slate-900/90 backdrop-blur-sm px-2.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100 shadow-sm">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: samplePreview.statusObj.color }}
                          />
                          <span>{samplePreview.statusObj.label}</span>
                        </span>
                      )}
                      <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-xl bg-black/55 backdrop-blur-sm text-white text-[10px] font-bold px-2 py-1 font-mono-num">
                        {cardDisplayConfig.autoPlaySlideshow && <Play className="w-2.5 h-2.5" />}
                        <span>۱ / {toPersianDigits(samplePreview.slideCount)}</span>
                      </div>
                      <div className="absolute bottom-2.5 inset-x-0 flex items-center justify-center gap-1.5">
                        <span className="h-1.5 w-4 rounded-full bg-white" />
                        <span className="h-1.5 w-1.5 rounded-full bg-white/45" />
                        <span className="h-1.5 w-1.5 rounded-full bg-white/45" />
                      </div>
                    </div>

                    <div className="px-1.5 pt-3.5 pb-1 space-y-2.5 text-xs">
                      {(cardDisplayConfig.showNameAndModel || cardDisplayConfig.showSalePrice) && (
                        <div className="flex items-baseline justify-between gap-2">
                          {cardDisplayConfig.showNameAndModel ? (
                            <span className="text-[15px] font-extrabold text-slate-900 dark:text-white truncate">
                              {samplePreview.model}
                            </span>
                          ) : (
                            <span />
                          )}
                          {cardDisplayConfig.showSalePrice && (
                            <span className="font-extrabold font-mono-num text-[var(--rcg-accent)] shrink-0">
                              {samplePreview.priceText}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        {cardDisplayConfig.showBrand && <span>{samplePreview.brand}</span>}
                        {cardDisplayConfig.showNameAndModel && (
                          <>
                            {cardDisplayConfig.showBrand && <span>·</span>}
                            <span>{samplePreview.machineType}</span>
                          </>
                        )}
                        {cardDisplayConfig.showYear && (
                          <>
                            <span>·</span>
                            <span className="font-mono-num">سال {toPersianDigits(samplePreview.year)}</span>
                          </>
                        )}
                      </div>

                      {cardDisplayConfig.showCustomerName && (
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="text-slate-400">مشتری:</span>
                          <span className="font-semibold">{samplePreview.customerName}</span>
                        </div>
                      )}

                      {(cardDisplayConfig.showWorkingDimensions ||
                        cardDisplayConfig.showMotorPower ||
                        cardDisplayConfig.showOriginCountry) && (
                        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                          {cardDisplayConfig.showWorkingDimensions && (
                            <span className="inline-flex items-center gap-1 font-mono-num font-semibold">
                              <Maximize2 className="w-3.5 h-3.5 text-slate-400" />
                              <span>{samplePreview.workingDimensions}</span>
                            </span>
                          )}
                          {cardDisplayConfig.showMotorPower && (
                            <span className="inline-flex items-center gap-1 font-mono-num font-semibold">
                              <Zap className="w-3.5 h-3.5 text-slate-400" />
                              <span>{samplePreview.motorPower}</span>
                            </span>
                          )}
                          {cardDisplayConfig.showOriginCountry && (
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Globe className="w-3.5 h-3.5 text-slate-400" />
                              <span>{samplePreview.originCountry}</span>
                            </span>
                          )}
                        </div>
                      )}

                      <div className="pt-2">
                        <div className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl bg-slate-900 dark:bg-[var(--rcg-accent)] text-white py-2.5 text-xs font-bold">
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>مشاهده پروفایل و مشخصات</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </aside>
              </div>

              {/* Machine Status Management */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    مدیریت وضعیت‌های دستگاه
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    وضعیت‌های پیش‌فرض سامانه به همراه امکان تعریف وضعیت‌های اختصاصی (مانند رزرو یا در گمرک)
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {statuses.map((st) => (
                    <div
                      key={st.id}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs font-bold"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: st.color }}
                      />
                      <span style={{ color: st.color }}>{st.label}</span>
                      {!st.isDefault && (
                        <button
                          type="button"
                          onClick={() => deleteCustomStatus(st.id)}
                          className="text-slate-400 hover:text-rose-500"
                          title="حذف وضعیت سفارشی"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <input
                    value={newStatusLabel}
                    onChange={(e) => setNewStatusLabel(e.target.value)}
                    placeholder="نام وضعیت سفارشی (مثال: رزرو مشتری)"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs w-64"
                  />
                  <input
                    type="color"
                    value={newStatusColor}
                    onChange={(e) => setNewStatusColor(e.target.value)}
                    aria-label="رنگ وضعیت"
                    className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newStatusLabel.trim()) return;
                      addCustomStatus({
                        label: newStatusLabel.trim(),
                        color: newStatusColor,
                        tone: 'violet',
                      });
                      setNewStatusLabel('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>افزودن وضعیت</span>
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: MESSAGING TEMPLATES & LIVE PREVIEW                      */}
          {/* ============================================================== */}
          {settingsActiveTab === 'messaging' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <section className="xl:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      ویرایشگر قالب کپشن و ایمیل خروجی
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      برای درج خودکار اطلاعات هر دستگاه، روی متغیرهای آماده کلیک کنید
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      updateSettings({
                        shareCaptionTemplate: DEFAULT_SHARE_CAPTION_TEMPLATE,
                        emailSubjectTemplate: DEFAULT_EMAIL_SUBJECT_TEMPLATE,
                      });
                      addToast('قالب پیش‌فرض کپشن و ایمیل بازنشانی شد.', 'info');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>بازنشانی قالب</span>
                  </button>
                </div>

                <div className="space-y-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1.5">موضوع پیش‌فرض ایمیل (Subject):</label>
                    <input
                      value={settings.emailSubjectTemplate ?? DEFAULT_EMAIL_SUBJECT_TEMPLATE}
                      onChange={(e) => updateSettings({ emailSubjectTemplate: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold mb-1.5">متغیرهای قابل درج در متن:</label>
                    <div className="flex flex-wrap gap-1.5 mb-2.5">
                      {CAPTION_TOKENS.map((item) => (
                        <button
                          key={item.token}
                          type="button"
                          onClick={() => insertTokenIntoTemplate(item.token)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-[var(--rcg-accent)] text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                        >
                          + {item.label}
                        </button>
                      ))}
                    </div>

                    <textarea
                      ref={captionTextareaRef}
                      rows={9}
                      value={effectiveCaptionTemplate}
                      onChange={(e) => updateSettings({ shareCaptionTemplate: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 leading-relaxed font-mono text-xs"
                    />
                  </div>
                </div>
              </section>

              <aside className="xl:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    پیش‌نمایش خروجی پیام
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    نمونه: {samplePreview.model}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed max-h-80 overflow-y-auto">
                  {samplePreview.renderedCaption}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setActivePage('bale-settings')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-primary)] text-white font-semibold hover:opacity-95"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>ارسال در ربات بله</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePage('history')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span>تاریخچه ارسال‌ها</span>
                  </button>
                </div>
              </aside>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4: CLOUD INTEGRATIONS & BALE BOT HUB                       */}
          {/* ============================================================== */}
          {settingsActiveTab === 'integrations' && (
            <div className="space-y-6">
              {/* Account Cloud Persistence & Google Sheets / Drive */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Cloud className="w-5 h-5 text-[var(--rcg-accent)] shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        ذخیره‌سازی ابری حساب کاربری، گوگل شیت و درایو
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {user
                          ? `متصل به ${user.email} · شیت: ${
                              settings.spreadsheetName || 'RCG Machines'
                            } · پوشه: ${settings.driveRootFolderName || 'RCGapp'}`
                          : 'در حالت دمو هستید. برای ذخیره دائمی دستگاه‌ها، عکس‌ها، تنظیمات و تاریخچه در حساب کاربری وارد شوید.'}
                      </p>
                    </div>
                  </div>

                  {user ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => saveAllToAccount()}
                        disabled={isSyncing}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                      >
                        <CloudUpload className="w-3.5 h-3.5 shrink-0" />
                        <span>ذخیره کامل در حساب کاربری</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => syncNow()}
                        disabled={isSyncing}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--rcg-primary)] text-white font-semibold disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>همگام‌سازی فوری</span>
                      </button>
                      {!hasWorkspaceToken && (
                        <button
                          type="button"
                          onClick={signInWithGoogle}
                          disabled={isSigningIn}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSigningIn ? 'animate-spin' : ''}`} />
                          <span>تایید مجدد گوگل شیت/درایو</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleLoadCloudLists}
                        disabled={loadingCloudLists || !hasWorkspaceToken}
                        title={
                          !hasWorkspaceToken
                            ? 'برای دریافت لیست شیت و درایو ابتدا دکمه تایید مجدد گوگل شیت/درایو را بزنید'
                            : undefined
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span>تغییر شیت و پوشه</span>
                      </button>
                      <button
                        type="button"
                        onClick={signOutGoogle}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                        <span>خروج از حساب</span>
                      </button>
                    </div>
                  ) : (
                    <GoogleSignInButton onClick={signInWithGoogle} disabled={isSigningIn} />
                  )}
                </div>

                {user && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div>
                      <div className="text-slate-500">ذخیره ابری حساب (Firestore)</div>
                      <div className="mt-1 font-bold flex items-center gap-1.5">
                        {syncError ? (
                          <>
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span className="text-rose-600 dark:text-rose-400 truncate">{syncError}</span>
                          </>
                        ) : firestoreReady ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="text-emerald-700 dark:text-emerald-400">
                              متصل و ذخیره خودکار فعال
                            </span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-4 h-4 text-amber-500 animate-spin shrink-0" />
                            <span className="text-amber-700 dark:text-amber-400">در حال بارگذاری حساب...</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-slate-500">دسترسی گوگل شیت و درایو</div>
                      <div className="mt-1 font-bold flex items-center gap-1.5">
                        {hasWorkspaceToken ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="text-emerald-700 dark:text-emerald-400">توکن درایو و شیت فعال</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                            <span className="text-amber-700 dark:text-amber-400">
                              نیازمند تایید مجدد برای درایو/شیت
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-slate-500">آخرین همگام‌سازی ثبت‌شده</div>
                      <div className="mt-1 font-bold font-mono-num text-slate-900 dark:text-white">
                        {lastSyncedAt ? formatDate(lastSyncedAt, settings.calendar, true) : '—'}
                      </div>
                    </div>
                  </div>
                )}

                {syncError && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{syncError}</span>
                  </div>
                )}

                {(spreadsheets.length > 0 || driveFolders.length > 0) && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block font-semibold mb-1.5">فایل گوگل شیت:</label>
                      <select
                        value={settings.spreadsheetId || ''}
                        onChange={(e) => handleSelectSpreadsheet(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      >
                        <option value="">انتخاب کنید...</option>
                        {spreadsheets.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1.5">پوشه ریشه درایو:</label>
                      <select
                        value={settings.driveRootFolderId || ''}
                        onChange={(e) => {
                          const f = driveFolders.find((x) => x.id === e.target.value);
                          if (f) {
                            updateSettings({
                              driveRootFolderId: f.id,
                              driveRootFolderName: f.name,
                            });
                            addToast(`پوشه ریشه به «${f.name}» تغییر یافت.`, 'success');
                          }
                        }}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                      >
                        <option value="">انتخاب کنید...</option>
                        {driveFolders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    اتصال پروفایل دستگاه‌ها به پوشه‌های عکس و انتخاب اسلاید کارت کاتالوگ:
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePage('drive-gallery')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[var(--rcg-accent)] font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/40"
                  >
                    <FolderOpen className="w-4 h-4 shrink-0" />
                    <span>گالری پوشه‌های درایو</span>
                  </button>
                </div>
              </section>

              {/* Bale Bot Connection Summary Card */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Bot className="w-5 h-5 text-[var(--rcg-accent)] shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        وضعیت اتصال ربات بله و ارسال پیام
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        تنظیم امن توکن ربات روی سرور، تست اتصال و مدیریت مخاطبین استارت‌کننده ربات
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setActivePage('bale-settings')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white font-semibold"
                    >
                      <Send className="w-3.5 h-3.5 shrink-0" />
                      <span>مدیریت ربات بله</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePage('history')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <History className="w-3.5 h-3.5 shrink-0" />
                      <span>تاریخچه ارسال‌ها</span>
                      <span className="font-mono-num text-[11px] text-slate-500">
                        ({toPersianDigits(baleSendHistory.length)})
                      </span>
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">وضعیت توکن سرور</div>
                    <div className="mt-1 font-bold flex items-center gap-1.5">
                      {loadingBaleStatus ? (
                        <span className="text-slate-400">در حال بررسی...</span>
                      ) : baleStatus?.configured ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span className="text-emerald-700 dark:text-emerald-400">
                            متصل ({baleStatus.tokenMasked || 'فعال'})
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span className="text-amber-700 dark:text-amber-400">توکن ثبت نشده</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-slate-500">مخاطبین ثبت‌شده ربات</div>
                    <div className="mt-1 font-extrabold font-mono-num text-slate-900 dark:text-white">
                      {toPersianDigits(baleSubscribers.length)} مخاطب
                    </div>
                  </div>

                  <div>
                    <div className="text-slate-500">سوابق ارسال ثبت‌شده</div>
                    <div className="mt-1 font-extrabold font-mono-num text-slate-900 dark:text-white">
                      {toPersianDigits(baleSendHistory.length)} گزارش ارسال
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 5: ROLES, BACKUP & DATA MAINTENANCE                        */}
          {/* ============================================================== */}
          {settingsActiveTab === 'system' && (
            <div className="space-y-6">
              {/* Role Selector */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    سطح دسترسی و نقش کاربری فعال
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    سطح کنترل دکمه‌های ثبت، ویرایش و حذف را در کل پنل مشخص می‌کند
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  {ROLE_OPTIONS.map((role) => {
                    const active = settings.userRole === role.id;
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => updateSettings({ userRole: role.id })}
                        className={`p-4 rounded-xl border text-right transition-colors ${
                          active
                            ? 'border-[var(--rcg-accent)] bg-blue-50/40 dark:bg-blue-950/25'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                          <span>{role.title}</span>
                          {active && <CheckCircle2 className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                          {role.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Backup & Restore */}
              <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <Database className="w-5 h-5 text-[var(--rcg-accent)] shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        پشتیبان‌گیری و بازیابی کامل اطلاعات
                      </h3>
                      <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                        {settings.lastBackupAt
                          ? `آخرین بکاپ: ${formatDate(settings.lastBackupAt, settings.calendar, true)}`
                          : 'هنوز بکاپ دستی ثبت نشده است'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">بکاپ خودکار درایو:</span>
                    <select
                      value={settings.autoBackupSchedule}
                      onChange={(e) =>
                        updateSettings({
                          autoBackupSchedule: e.target.value as 'off' | 'daily' | 'weekly',
                        })
                      }
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                    >
                      <option value="off">خاموش</option>
                      <option value="daily">روزانه</option>
                      <option value="weekly">هفتگی</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={handleExportJsonBackup}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--rcg-primary)] text-white font-semibold hover:opacity-90"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>دانلود بکاپ JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={triggerDriveBackup}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <CloudUpload className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
                    <span>ذخیره در گوگل درایو</span>
                  </button>

                  <label
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>بازیابی از فایل JSON</span>
                    <input type="file" accept=".json" onChange={handleUploadBackupFile} className="hidden" />
                  </label>
                </div>

                {pendingBackup && backupDiff && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
                    <div className="font-bold text-slate-900 dark:text-white">
                      پیش‌نمایش تغییرات بازیابی:
                    </div>
                    <div className="flex flex-wrap gap-4 text-slate-600 dark:text-slate-300 font-mono-num">
                      <span>دستگاه‌های جدید: {toPersianDigits(backupDiff.newMachinesCount)}</span>
                      <span>
                        دستگاه‌های قابل بروزرسانی: {toPersianDigits(backupDiff.updatedMachinesCount)}
                      </span>
                      <span>تعداد فیلدها: {toPersianDigits(backupDiff.fieldsCount)}</span>
                      <span>مشتریان: {toPersianDigits(backupDiff.customersCount)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                        <input
                          type="radio"
                          checked={restoreMode === 'merge'}
                          onChange={() => setRestoreMode('merge')}
                        />
                        ادغام با اطلاعات فعلی
                      </label>
                      <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                        <input
                          type="radio"
                          checked={restoreMode === 'replace'}
                          onChange={() => setRestoreMode('replace')}
                        />
                        جایگزینی کامل
                      </label>
                      <button
                        type="button"
                        onClick={handleConfirmRestore}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rcg-accent)] text-white font-semibold hover:bg-[var(--rcg-accent-hover)]"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>اجرای بازیابی</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingBackup(null);
                          setBackupDiff(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>انصراف</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                    <Cpu className="w-4 h-4 text-slate-400" />
                    <span>
                      دستگاه‌های حذف‌شده در سطل بازیافت:{' '}
                      <strong className="font-mono-num">{toPersianDigits(trashCount)}</strong> مورد
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivePage('trash')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>مدیریت سطل بازیافت</span>
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
