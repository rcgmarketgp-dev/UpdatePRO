import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Edit3,
  FolderKanban,
  History,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Send,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { BaleSendCategory, BaleSendHistoryEntry } from '../types';
import { formatDate, toPersianDigits } from '../utils/jalali';

type CategoryFilter = 'all' | BaleSendCategory;
type ViewMode = 'grouped' | 'ordered';
type GroupByMode = 'category' | 'campaign' | 'machine' | 'status';
type SortMode =
  | 'custom'
  | 'newest'
  | 'oldest'
  | 'recipients_desc'
  | 'photos_desc'
  | 'status';

const CATEGORY_META: Record<BaleSendCategory, { label: string; description: string }> = {
  single_contact: {
    label: 'ارسال تکی',
    description: 'ارسال مستقیم آلبوم و مشخصات به یک مخاطب یا شماره',
  },
  bulk_contacts: {
    label: 'ارسال یکجا (چند مخاطب)',
    description: 'ارسال گروهی همزمان به چند مخاطب یا مشتری انتخاب‌شده',
  },
  channel_group: {
    label: 'کانال و گروه بله',
    description: 'انتشار در کانال‌ها یا گروه‌های کاری بله',
  },
  direct_id: {
    label: 'شناسه / شماره مستقیم',
    description: 'ارسال با شناسه عددی، نام کاربری یا شماره موبایل',
  },
  share_wizard: {
    label: 'پنجره اشتراک‌گذاری',
    description: 'ارسال سریع از ویزارد اشتراک‌گذاری کارت دستگاه',
  },
};

const SOURCE_LABELS: Record<BaleSendHistoryEntry['source'], string> = {
  machines_list: 'لیست دستگاه‌ها',
  bale_settings: 'اتصالات بله',
  share_wizard: 'اشتراک‌گذاری دستگاه',
};

function getStatusInfo(status: BaleSendHistoryEntry['status']) {
  if (status === 'success') {
    return {
      label: 'موفق',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      Icon: CheckCircle2,
    };
  }
  if (status === 'partial') {
    return {
      label: 'ناقص',
      textClass: 'text-amber-700 dark:text-amber-400',
      Icon: AlertCircle,
    };
  }
  return {
    label: 'ناموفق',
    textClass: 'text-rose-700 dark:text-rose-400',
    Icon: AlertCircle,
  };
}

export const SendHistoryPage: React.FC = () => {
  const {
    baleSendHistory,
    machines,
    settings,
    setActivePage,
    openBaleQuickSend,
    updateBaleSendHistory,
    moveBaleSendHistoryOrder,
    deleteBaleSendHistory,
    openConfirm,
    addToast,
  } = useAppStore();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [groupBy, setGroupBy] = useState<GroupByMode>('category');
  const [sortMode, setSortMode] = useState<SortMode>('custom');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<BaleSendCategory>('single_contact');
  const [editCampaignLabel, setEditCampaignLabel] = useState('');

  const activeMachines = useMemo(
    () => machines.filter((m) => !m.isDeleted),
    [machines]
  );

  const summary = useMemo(() => {
    const totalDispatches = baleSendHistory.length;
    const totalDelivered = baleSendHistory.reduce((acc, item) => acc + item.totalSent, 0);
    const totalPhotosSent = baleSendHistory.reduce(
      (acc, item) => acc + item.totalPhotos * Math.max(1, item.totalSent),
      0
    );
    const channelDispatches = baleSendHistory.filter(
      (item) => item.category === 'channel_group'
    ).length;
    return { totalDispatches, totalDelivered, totalPhotosSent, channelDispatches };
  }, [baleSendHistory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: baleSendHistory.length,
      single_contact: 0,
      bulk_contacts: 0,
      channel_group: 0,
      direct_id: 0,
      share_wizard: 0,
    };
    baleSendHistory.forEach((item) => {
      counts[item.category] = (counts[item.category] || 0) + 1;
    });
    return counts;
  }, [baleSendHistory]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = baleSendHistory.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (!q) return true;
      const machineMatch = entry.machines.some(
        (m) =>
          m.model.toLowerCase().includes(q) ||
          m.brand.toLowerCase().includes(q) ||
          m.machineType.toLowerCase().includes(q)
      );
      const recipientMatch = entry.recipients.some(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.chatId.toLowerCase().includes(q) ||
          (r.phone || '').toLowerCase().includes(q)
      );
      const labelMatch = (entry.campaignLabel || '').toLowerCase().includes(q);
      const captionMatch = entry.captionPreview.toLowerCase().includes(q);
      return machineMatch || recipientMatch || labelMatch || captionMatch;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortMode === 'custom') {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
        return b.sentAt.localeCompare(a.sentAt);
      }
      if (sortMode === 'newest') {
        return b.sentAt.localeCompare(a.sentAt);
      }
      if (sortMode === 'oldest') {
        return a.sentAt.localeCompare(b.sentAt);
      }
      if (sortMode === 'recipients_desc') {
        if (b.recipients.length !== a.recipients.length) {
          return b.recipients.length - a.recipients.length;
        }
        return b.sentAt.localeCompare(a.sentAt);
      }
      if (sortMode === 'photos_desc') {
        if (b.totalPhotos !== a.totalPhotos) {
          return b.totalPhotos - a.totalPhotos;
        }
        return b.sentAt.localeCompare(a.sentAt);
      }
      const rank = { success: 0, partial: 1, failed: 2 };
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return b.sentAt.localeCompare(a.sentAt);
    });

    return sorted;
  }, [baleSendHistory, categoryFilter, searchQuery, sortMode]);

  const groupedSections = useMemo(() => {
    if (viewMode !== 'grouped') return [];

    const groups = new Map<
      string,
      { key: string; title: string; subtitle?: string; items: BaleSendHistoryEntry[] }
    >();

    const ensureGroup = (key: string, title: string, subtitle?: string) => {
      if (!groups.has(key)) {
        groups.set(key, { key, title, subtitle, items: [] });
      }
      return groups.get(key)!;
    };

    filteredAndSorted.forEach((entry) => {
      if (groupBy === 'category') {
        const meta = CATEGORY_META[entry.category];
        ensureGroup(entry.category, meta.label, meta.description).items.push(entry);
      } else if (groupBy === 'campaign') {
        const label = entry.campaignLabel?.trim();
        const key = label || '__uncategorized__';
        ensureGroup(
          key,
          label || 'بدون برچسب کمپین',
          label ? 'ارسال‌های ثبت‌شده با این برچسب' : 'ارسال‌هایی که برچسب اختصاصی ندارند'
        ).items.push(entry);
      } else if (groupBy === 'machine') {
        const primary = entry.machines[0];
        const key =
          entry.machines.length > 1
            ? `multi_${entry.machines.map((m) => m.model).join('_')}`
            : primary?.model || '__unknown__';
        const title =
          entry.machines.length > 1
            ? `${primary?.model || 'چند دستگاه'} + ${toPersianDigits(entry.machines.length - 1)} دستگاه دیگر`
            : primary
            ? `${primary.model}${primary.brand ? ` (${primary.brand})` : ''}`
            : 'دستگاه نامشخص';
        ensureGroup(key, title).items.push(entry);
      } else {
        const info = getStatusInfo(entry.status);
        ensureGroup(entry.status, `وضعیت تحویل: ${info.label}`).items.push(entry);
      }
    });

    return Array.from(groups.values());
  }, [filteredAndSorted, viewMode, groupBy]);

  // Global custom order indices so Up/Down buttons match the persistent store order
  const globalOrderedIds = useMemo(() => {
    return [...baleSendHistory]
      .sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
        return b.sentAt.localeCompare(a.sentAt);
      })
      .map((x) => x.id);
  }, [baleSendHistory]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const startEdit = (entry: BaleSendHistoryEntry) => {
    setEditingEntryId(entry.id);
    setEditCategory(entry.category);
    setEditCampaignLabel(entry.campaignLabel || '');
  };

  const saveEdit = (id: string) => {
    updateBaleSendHistory(id, {
      category: editCategory,
      campaignLabel: editCampaignLabel.trim() || undefined,
    });
    setEditingEntryId(null);
    addToast('دسته‌بندی و برچسب رکورد بروزرسانی شد.', 'success');
  };

  const handleResend = (entry: BaleSendHistoryEntry) => {
    const validIds = entry.machines
      .map((m) => m.machineId)
      .filter((id) => activeMachines.some((am) => am.id === id));

    const targetIds =
      validIds.length > 0
        ? validIds
        : activeMachines.slice(0, 1).map((m) => m.id);

    if (targetIds.length === 0) {
      addToast('هیچ دستگاه فعالی برای ارسال مجدد یافت نشد.', 'warning');
      return;
    }

    openBaleQuickSend(targetIds, {
      prefillRecipients: entry.recipients.map((r) => ({
        chatId: r.chatId,
        name: r.name,
        phone: r.phone,
        targetType: r.targetType,
      })),
      prefillCaption: entry.captionPreview || undefined,
      prefillCategory: entry.category,
      prefillCampaignLabel: entry.campaignLabel,
    });
  };

  const handleDelete = (entry: BaleSendHistoryEntry) => {
    const firstModel = entry.machines[0]?.model || 'ارسال بله';
    openConfirm({
      title: 'حذف رکورد از تاریخچه ارسال‌ها',
      message: `آیا مطمئن هستید که می‌خواهید رکورد ارسال «${firstModel}» را از تاریخچه حذف کنید؟`,
      confirmLabel: 'حذف رکورد',
      tone: 'danger',
      onConfirm: () => deleteBaleSendHistory(entry.id),
    });
  };

  const renderEntryCard = (entry: BaleSendHistoryEntry) => {
    const statusInfo = getStatusInfo(entry.status);
    const StatusIcon = statusInfo.Icon;
    const isExpanded = Boolean(expandedIds[entry.id]);
    const isEditing = editingEntryId === entry.id;
    const globalIdx = globalOrderedIds.indexOf(entry.id);
    const canMoveUp = sortMode === 'custom' && globalIdx > 0;
    const canMoveDown = sortMode === 'custom' && globalIdx >= 0 && globalIdx < globalOrderedIds.length - 1;

    return (
      <article
        key={entry.id}
        className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 transition-colors ${
          entry.pinned
            ? 'border-blue-300 dark:border-blue-800/80'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          {/* Primary Metadata */}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className={`inline-flex items-center gap-1 font-bold ${statusInfo.textClass}`}>
                <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{statusInfo.label}</span>
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {CATEGORY_META[entry.category].label}
              </span>
              {entry.campaignLabel && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="font-semibold text-[var(--rcg-accent)]">
                    {entry.campaignLabel}
                  </span>
                </>
              )}
              {entry.pinned && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold">
                    <Pin className="w-3 h-3" />
                    سنجاق‌شده
                  </span>
                </>
              )}
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                مبدأ: {SOURCE_LABELS[entry.source]}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <time className="font-mono-num text-slate-500 dark:text-slate-400" dir="ltr">
                {formatDate(entry.sentAt, settings.calendar, true)}
              </time>
            </div>

            {/* Machines List */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {entry.machines.map((m, idx) => (
                <button
                  key={`${entry.id}_${m.machineId}_${idx}`}
                  type="button"
                  onClick={() => {
                    if (activeMachines.some((am) => am.id === m.machineId)) {
                      setActivePage('profile', m.machineId);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-blue-400 transition-colors"
                >
                  <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{m.model}</span>
                  {m.brand && (
                    <span className="text-[11px] font-normal text-slate-500">({m.brand})</span>
                  )}
                  <span className="text-[11px] font-mono-num text-slate-500 flex items-center gap-0.5">
                    <ImageIcon className="w-3 h-3" />
                    {toPersianDigits(m.photoCount)}
                  </span>
                </button>
              ))}
            </div>

            {/* Recipient summary + delivery counts */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-mono-num">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {toPersianDigits(entry.recipients.length)} گیرنده (
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {toPersianDigits(entry.totalSent)} موفق
                  </strong>
                  {entry.totalFailed > 0 && (
                    <>
                      {' / '}
                      <strong className="text-rose-600 dark:text-rose-400">
                        {toPersianDigits(entry.totalFailed)} ناموفق
                      </strong>
                    </>
                  )}
                  )
                </span>
              </span>
              <span className="text-slate-400">|</span>
              <span className="truncate max-w-md text-slate-500 dark:text-slate-400">
                گیرندگان:{' '}
                {entry.recipients
                  .slice(0, 3)
                  .map((r) => r.name || r.chatId)
                  .join('، ')}
                {entry.recipients.length > 3 &&
                  ` و ${toPersianDigits(entry.recipients.length - 3)} مورد دیگر`}
              </span>
            </div>

            {/* Caption Preview */}
            {entry.captionPreview && (
              <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 line-clamp-2 whitespace-pre-line leading-relaxed">
                {entry.captionPreview}
              </p>
            )}
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap lg:flex-col items-center lg:items-end justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1">
              {sortMode === 'custom' && (
                <>
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    onClick={() => moveBaleSendHistoryOrder(entry.id, 'up')}
                    title="انتقال به بالا در ترتیب نمایش"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    onClick={() => moveBaleSendHistoryOrder(entry.id, 'down')}
                    title="انتقال به پایین در ترتیب نمایش"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => updateBaleSendHistory(entry.id, { pinned: !entry.pinned })}
                title={entry.pinned ? 'برداشتن سنجاق' : 'سنجاق به بالای لیست'}
                className={`p-1.5 rounded-lg border ${
                  entry.pinned
                    ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {entry.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => (isEditing ? setEditingEntryId(null) : startEdit(entry))}
                title="ویرایش دسته‌بندی و برچسب"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(entry)}
                title="حذف از تاریخچه"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => toggleExpanded(entry.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {isExpanded ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                <span>{isExpanded ? 'بستن جزئیات' : 'جزئیات گیرندگان'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleResend(entry)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rcg-primary)] hover:opacity-95 text-white font-semibold whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>ارسال مجدد</span>
              </button>
            </div>
          </div>
        </div>

        {/* Inline Category & Campaign Label Editor */}
        {isEditing && (
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-2.5">
            <div className="flex-1 w-full sm:w-auto min-w-0 sm:min-w-[180px]">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                دسته‌بندی ارسال
              </label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value as BaleSendCategory)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              >
                {(Object.keys(CATEGORY_META) as BaleSendCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 w-full sm:w-auto min-w-0 sm:min-w-[200px]">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                برچسب / نام کمپین (اختیاری)
              </label>
              <input
                type="text"
                value={editCampaignLabel}
                onChange={(e) => setEditCampaignLabel(e.target.value)}
                placeholder="مثلاً: مشتریان تهران، حراج تابستان..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => saveEdit(entry.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>ذخیره</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingEntryId(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>انصراف</span>
              </button>
            </div>
          </div>
        )}

        {/* Expandable Recipient Breakdown */}
        {isExpanded && (
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              وضعیت ارسال به تک‌تک گیرندگان ({toPersianDigits(entry.recipients.length)} مورد):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {entry.recipients.map((rec, idx) => (
                <div
                  key={`${entry.id}_rec_${rec.chatId}_${idx}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {rec.name || rec.chatId}
                    </div>
                    <div className="text-[11px] font-mono-num text-slate-500 truncate" dir="ltr">
                      {rec.chatId}
                      {rec.phone ? ` · ${toPersianDigits(rec.phone)}` : ''}
                    </div>
                    {rec.error && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                        {rec.error}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0">
                    {rec.ok ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{rec.albumSent ? 'آلبوم' : 'متن'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>خطا</span>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-5 h-5 text-[var(--rcg-accent)] shrink-0" />
            <span>تاریخچه ارسال‌های بله</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            مشاهده، دسته‌بندی و مدیریت ترتیب نمایش تمام آلبوم‌ها و پیام‌های ارسال‌شده به مخاطبین و کانال‌ها
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setActivePage('bale-settings')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>تنظیمات ربات بله</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeMachines.length > 0) {
                openBaleQuickSend([activeMachines[0].id]);
              } else {
                setActivePage('machines');
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white font-semibold"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>ارسال جدید در بله</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">کل ارسال‌های ثبت‌شده</div>
          <div className="text-2xl font-extrabold font-mono-num text-slate-900 dark:text-white mt-1">
            {toPersianDigits(summary.totalDispatches)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">تحویل موفق به گیرندگان</div>
          <div className="text-2xl font-extrabold font-mono-num text-emerald-600 dark:text-emerald-400 mt-1">
            {toPersianDigits(summary.totalDelivered)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">مجموع تصاویر ارسالی</div>
          <div className="text-2xl font-extrabold font-mono-num text-slate-900 dark:text-white mt-1">
            {toPersianDigits(summary.totalPhotosSent)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">انتشار در کانال / گروه</div>
          <div className="text-2xl font-extrabold font-mono-num text-slate-900 dark:text-white mt-1">
            {toPersianDigits(summary.channelDispatches)}
          </div>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            { id: 'all', label: 'همه ارسال‌ها' },
            { id: 'single_contact', label: CATEGORY_META.single_contact.label },
            { id: 'bulk_contacts', label: CATEGORY_META.bulk_contacts.label },
            { id: 'channel_group', label: CATEGORY_META.channel_group.label },
            { id: 'direct_id', label: CATEGORY_META.direct_id.label },
            { id: 'share_wizard', label: CATEGORY_META.share_wizard.label },
          ] as Array<{ id: CategoryFilter; label: string }>
        ).map((tab) => {
          const active = categoryFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[var(--rcg-primary)] text-white'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono-num opacity-80">
                ({toPersianDigits(categoryCounts[tab.id] || 0)})
              </span>
            </button>
          );
        })}
      </div>

      {/* View Mode, Grouping, Display Order & Search Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* View Mode Switch */}
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 gap-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                viewMode === 'grouped'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700'
                  : 'text-slate-500'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5 shrink-0" />
              <span>دسته‌بندی‌شده</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ordered')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                viewMode === 'ordered'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700'
                  : 'text-slate-500'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5 shrink-0" />
              <span>فهرست ترتیبی</span>
            </button>
          </div>

          {/* Group By Selector */}
          {viewMode === 'grouped' && (
            <div className="flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-slate-400" />
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                aria-label="گروه‌بندی بر اساس"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium"
              >
                <option value="category">گروه‌بندی: نوع ارسال</option>
                <option value="campaign">گروه‌بندی: برچسب / کمپین</option>
                <option value="machine">گروه‌بندی: مدل دستگاه</option>
                <option value="status">گروه‌بندی: وضعیت تحویل</option>
              </select>
            </div>
          )}

          {/* Display Order Selector */}
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="ترتیب نمایش"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="custom">ترتیب نمایش: چیدمان سفارشی و سنجاق‌شده</option>
            <option value="newest">ترتیب نمایش: جدیدترین زمان ارسال</option>
            <option value="oldest">ترتیب نمایش: قدیمی‌ترین زمان ارسال</option>
            <option value="recipients_desc">ترتیب نمایش: بیشترین گیرنده</option>
            <option value="photos_desc">ترتیب نمایش: بیشترین تعداد عکس</option>
            <option value="status">ترتیب نمایش: وضعیت تحویل (موفق ← خطا)</option>
          </select>
        </div>

        {/* Search Input */}
        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجوی مدل دستگاه، مخاطب، شماره، برچسب..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-xs"
          />
        </div>
      </div>

      {/* Empty States or Content */}
      {baleSendHistory.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <History className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
            هنوز ارسالی در تاریخچه ثبت نشده است
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            با انتخاب یک یا چند کارت دستگاه از صفحه لیست دستگاه‌ها و ارسال به مخاطب، شماره موبایل یا کانال بله، سوابق به صورت دسته‌بندی‌شده در اینجا ثبت می‌شوند.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => setActivePage('machines')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--rcg-primary)] text-white px-4 py-2.5 text-xs font-semibold hover:opacity-90"
            >
              <Cpu className="w-4 h-4 shrink-0" />
              <span>رفتن به لیست دستگاه‌ها</span>
            </button>
          </div>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            هیچ رکوردی با فیلترهای فعلی یافت نشد
          </p>
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setSearchQuery('');
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/40"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>پاک کردن فیلترها</span>
          </button>
        </div>
      ) : viewMode === 'ordered' ? (
        <div className="space-y-3">
          {sortMode === 'custom' && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              در حالت «چیدمان سفارشی»، می‌توانید با دکمه‌های بالا/پایین یا سنجاق ترتیب نمایش رکوردها را تغییر دهید.
            </p>
          )}
          {filteredAndSorted.map((entry) => renderEntryCard(entry))}
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((group) => (
            <section key={group.key} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>{group.title}</span>
                    <span className="text-xs font-mono-num font-normal text-slate-500">
                      ({toPersianDigits(group.items.length)} ارسال)
                    </span>
                  </h2>
                  {group.subtitle && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {group.subtitle}
                    </p>
                  )}
                </div>
              </div>
              <div className="space-y-3">{group.items.map((entry) => renderEntryCard(entry))}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
