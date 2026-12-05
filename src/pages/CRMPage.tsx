import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Check,
  CheckCheck,
  Copy,
  Inbox,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { BaleIncomingMessage, BaleSubscriber, CustomerLead } from '../types';
import { formatBotPresence, formatDate, formatPrice, toPersianDigits } from '../utils/jalali';
import { requestAiAssist } from '../services/specLookupService';
import { sendBaleMessage, subscribeBaleLiveStream } from '../services/baleService';

const LEAD_STATUS_LABELS: Record<CustomerLead['status'], { label: string; color: string }> = {
  new: { label: 'سرنخ جدید', color: '#1E6BFF' },
  negotiating: { label: 'در حال مذاکره', color: '#FF7A1A' },
  quoted: { label: 'ارسال پیش‌فاکتور', color: '#8B5CF6' },
  won: { label: 'تبدیل به خرید', color: '#10B981' },
  lost: { label: 'لغو شده', color: '#64748B' },
};

const MESSAGE_TYPE_LABELS: Record<BaleIncomingMessage['messageType'], string> = {
  text: 'پیام متنی',
  contact: 'اشتراک شماره تماس',
  photo: 'تصویر',
  document: 'فایل',
  other: 'پیام ربات',
};

const CITY_PRESETS = ['تهران', 'کرج', 'اصفهان', 'مشهد', 'شیراز', 'تبریز'];
const CRM_NOTE_PRESETS = [
  'ارسال کاتالوگ و پیش‌فاکتور',
  'هماهنگی بازدید حضوری کارگاه',
  'استعلام قیمت نهایی و شرایط پرداخت',
];

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function normalizePhoneTail(val?: string): string {
  const digits = (val || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '');
  return digits.slice(-10);
}

interface UnifiedContactRow {
  rowKey: string;
  customer?: CustomerLead;
  subscriber?: BaleSubscriber;
  displayName: string;
  phone?: string;
  chatId?: string;
  username?: string;
  companyCity?: string;
  botLastActivityAt?: string;
  lastActivityAt: string;
  sourceLabel: string;
}

export const CRMPage: React.FC = () => {
  const {
    customers,
    machines,
    baleSubscribers,
    baleMessages,
    settings,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    updateBaleSubscriber,
    deleteBaleSubscriber,
    mergeBaleSubscribers,
    mergeBaleIncomingMessages,
    syncBaleBotUpdates,
    markBaleMessageRead,
    markAllBaleMessagesRead,
    deleteBaleIncomingMessage,
    setActivePage,
    openConfirm,
    openBaleQuickSend,
    logActivity,
    addToast,
  } = useAppStore();

  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [city, setCity] = useState('');
  const [selectedMachines, setSelectedMachines] = useState<string[]>([]);
  const [nextFollowUp, setNextFollowUp] = useState('');
  const [notes, setNotes] = useState('');

  // Inline CRM edit state
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCompany, setEditCompany] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editMachines, setEditMachines] = useState<string[]>([]);
  const [editNextFollowUp, setEditNextFollowUp] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Inline subscriber-only edit state (phone & notes)
  const [editSubPhone, setEditSubPhone] = useState('');
  const [editSubNotes, setEditSubNotes] = useState('');

  // AI follow-up drafts keyed by customer id
  const [aiDrafts, setAiDrafts] = useState<Record<string, { subject?: string; text: string }>>({});
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);

  // Incoming Bale bot messages & live presence state
  const [syncingBot, setSyncingBot] = useState(false);
  const [replyTargetMsgId, setReplyTargetMsgId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [liveStreamState, setLiveStreamState] = useState<'connecting' | 'live' | 'unconfigured'>('connecting');

  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);
  const canEdit = settings.userRole !== 'viewer';

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeBaleLiveStream(
      (payload) => {
        if (typeof payload.configured === 'boolean') {
          setLiveStreamState(payload.configured ? 'live' : 'unconfigured');
        }
        if (Array.isArray(payload.subscribers) && payload.subscribers.length > 0) {
          mergeBaleSubscribers(payload.subscribers);
        }
        if (Array.isArray(payload.messages) && payload.messages.length > 0) {
          mergeBaleIncomingMessages(payload.messages);
        }
        setNowMs(Date.now());
      },
      () => {
        // Browser EventSource retries automatically
      }
    );
    return () => unsubscribe();
  }, [mergeBaleSubscribers, mergeBaleIncomingMessages]);

  useEffect(() => {
    if (!formOpen && !editingRowKey && !replyTargetMsgId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (replyTargetMsgId) {
          setReplyTargetMsgId(null);
          setReplyDraft('');
        } else if (editingRowKey) {
          setEditingRowKey(null);
        } else if (formOpen) {
          setFormOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formOpen, editingRowKey, replyTargetMsgId]);

  const unifiedRows = useMemo<UnifiedContactRow[]>(() => {
    const latestMsgAtByChatId = new Map<string, string>();
    for (const msg of baleMessages) {
      const prev = latestMsgAtByChatId.get(msg.chatId);
      if (!prev || msg.receivedAt > prev) {
        latestMsgAtByChatId.set(msg.chatId, msg.receivedAt);
      }
    }

    const matchedSubIds = new Set<string>();
    const rows: UnifiedContactRow[] = [];

    for (const c of customers) {
      const cPhoneTail = normalizePhoneTail(c.phone);
      const matchedSub = baleSubscribers.find(
        (sub) =>
          sub.linkedCustomerId === c.id ||
          (cPhoneTail.length >= 7 && normalizePhoneTail(sub.phone) === cPhoneTail)
      );
      if (matchedSub) {
        matchedSubIds.add(matchedSub.id);
      }

      const botTimestamps = [
        matchedSub?.lastMessageAt,
        matchedSub?.startedAt,
        matchedSub ? latestMsgAtByChatId.get(matchedSub.chatId) : undefined,
      ].filter(Boolean) as string[];
      const botLastActivityAt = botTimestamps.sort((a, b) => b.localeCompare(a))[0];

      const timestamps = [c.createdAt, botLastActivityAt].filter(Boolean) as string[];
      const lastActivityAt = timestamps.sort((a, b) => b.localeCompare(a))[0] || c.createdAt;
      const companyCity = [c.company, c.city].filter(Boolean).join(' · ') || undefined;

      rows.push({
        rowKey: `cust_${c.id}`,
        customer: c,
        subscriber: matchedSub,
        displayName: c.name,
        phone: c.phone && c.phone !== '-' ? c.phone : matchedSub?.phone,
        chatId: matchedSub?.chatId,
        username: matchedSub?.username,
        companyCity,
        botLastActivityAt,
        lastActivityAt,
        sourceLabel: matchedSub ? 'ذخیره CRM و ربات بله' : 'ذخیره در CRM',
      });
    }

    for (const sub of baleSubscribers) {
      if (matchedSubIds.has(sub.id)) continue;
      const botTimestamps = [
        sub.lastMessageAt,
        sub.startedAt,
        latestMsgAtByChatId.get(sub.chatId),
      ].filter(Boolean) as string[];
      const botLastActivityAt = botTimestamps.sort((a, b) => b.localeCompare(a))[0] || sub.startedAt;
      rows.push({
        rowKey: `sub_${sub.id}`,
        subscriber: sub,
        displayName: sub.fullName || sub.firstName || `کاربر ${sub.chatId}`,
        phone: sub.phone,
        chatId: sub.chatId,
        username: sub.username,
        botLastActivityAt,
        lastActivityAt: botLastActivityAt,
        sourceLabel: 'شروع ربات بله',
      });
    }

    rows.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
    return rows;
  }, [customers, baleSubscribers, baleMessages]);

  const displayedIncomingMessages = useMemo(() => {
    const list: Array<BaleIncomingMessage & { isFallback?: boolean }> = [...baleMessages];
    const coveredChatIds = new Set(baleMessages.map((m) => m.chatId));

    for (const sub of baleSubscribers) {
      if (!sub.lastText || coveredChatIds.has(sub.chatId)) continue;
      list.push({
        id: `sub_last_${sub.id}`,
        updateId: 0,
        chatId: sub.chatId,
        senderName: sub.fullName || sub.firstName || `کاربر ${sub.chatId}`,
        username: sub.username,
        phone: sub.phone,
        text: sub.lastText,
        messageType: 'text',
        receivedAt: sub.lastMessageAt || sub.startedAt,
        isRead: true,
        linkedSubscriberId: sub.id,
        linkedCustomerId: sub.linkedCustomerId,
        isFallback: true,
      });
    }

    list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    return list;
  }, [baleMessages, baleSubscribers]);

  const unreadMessagesCount = useMemo(
    () => baleMessages.filter((m) => !m.isRead).length,
    [baleMessages]
  );

  const botLinkedCount = useMemo(
    () => unifiedRows.filter((r) => Boolean(r.subscriber)).length,
    [unifiedRows]
  );

  const onlineBotCount = useMemo(
    () =>
      unifiedRows.filter(
        (r) => formatBotPresence(r.botLastActivityAt, nowMs, settings.calendar).isOnline
      ).length,
    [unifiedRows, nowMs, settings.calendar]
  );

  const findCustomerForChat = (
    chatId: string,
    phoneVal?: string,
    linkedCustomerId?: string
  ): CustomerLead | undefined => {
    if (linkedCustomerId) {
      const direct = customers.find((c) => c.id === linkedCustomerId);
      if (direct) return direct;
    }
    const sub = baleSubscribers.find((s) => s.chatId === chatId);
    if (sub?.linkedCustomerId) {
      const bySub = customers.find((c) => c.id === sub.linkedCustomerId);
      if (bySub) return bySub;
    }
    const tail = normalizePhoneTail(phoneVal || sub?.phone);
    if (tail.length >= 7) {
      return customers.find((c) => normalizePhoneTail(c.phone) === tail);
    }
    return undefined;
  };

  const promoteSubscriberToCRM = (sub: BaleSubscriber, extraNote?: string) => {
    const existing = findCustomerForChat(sub.chatId, sub.phone, sub.linkedCustomerId);
    if (existing) {
      if (!sub.linkedCustomerId) {
        updateBaleSubscriber(sub.id, { linkedCustomerId: existing.id });
      }
      addToast(`این مخاطب با نام «${existing.name}» در فهرست مشتریان ثبت شده است.`, 'info');
      return;
    }
    const created = addCustomer({
      name: sub.fullName || sub.firstName || `کاربر ${sub.chatId}`,
      phone: sub.phone || sub.chatId,
      interestedMachineIds: [],
      status: 'new',
      notes: [
        extraNote || sub.notes || sub.lastText || '',
        `مخاطب ربات بله (Chat ID: ${sub.chatId})`,
        sub.username ? `@${sub.username}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
    updateBaleSubscriber(sub.id, { linkedCustomerId: created.id });
  };

  const promoteMessageSenderToCRM = (msg: BaleIncomingMessage) => {
    const sub = baleSubscribers.find(
      (s) => s.chatId === msg.chatId || (msg.linkedSubscriberId && s.id === msg.linkedSubscriberId)
    );
    const existing = findCustomerForChat(msg.chatId, msg.phone, msg.linkedCustomerId);
    if (existing) {
      addToast(`این مخاطب قبلاً با نام «${existing.name}» در CRM ثبت شده است.`, 'info');
      return;
    }
    const created = addCustomer({
      name: msg.senderName || sub?.fullName || `کاربر ${msg.chatId}`,
      phone: msg.phone || sub?.phone || msg.chatId,
      interestedMachineIds: [],
      status: 'new',
      notes: [
        `پیام در ربات بله: ${msg.text.slice(0, 180)}`,
        msg.username ? `@${msg.username}` : '',
        `Chat ID: ${msg.chatId}`,
      ]
        .filter(Boolean)
        .join(' · '),
    });
    if (sub) {
      updateBaleSubscriber(sub.id, { linkedCustomerId: created.id });
    }
    if (!msg.isRead && !msg.id.startsWith('sub_last_')) {
      markBaleMessageRead(msg.id);
    }
  };

  const startEditRow = (row: UnifiedContactRow) => {
    setEditingRowKey(row.rowKey);
    if (row.customer) {
      setEditName(row.customer.name);
      setEditPhone(row.customer.phone);
      setEditCompany(row.customer.company || '');
      setEditCity(row.customer.city || '');
      setEditMachines(row.customer.interestedMachineIds || []);
      setEditNextFollowUp(row.customer.nextFollowUp || '');
      setEditNotes(row.customer.notes || '');
    } else if (row.subscriber) {
      setEditSubPhone(row.subscriber.phone || '');
      setEditSubNotes(row.subscriber.notes || '');
    }
  };

  const handleSaveCustomerEdit = (c: CustomerLead) => {
    const isClosed = c.status === 'won' || c.status === 'lost';
    if (isClosed) {
      updateCustomer(c.id, {
        nextFollowUp: editNextFollowUp || undefined,
        notes: editNotes.trim(),
      });
    } else {
      if (!editName.trim() || !editPhone.trim()) {
        addToast('نام مشتری و شماره تماس الزامی است.', 'warning');
        return;
      }
      updateCustomer(c.id, {
        name: editName.trim(),
        phone: editPhone.trim(),
        company: editCompany.trim() || undefined,
        city: editCity.trim() || undefined,
        interestedMachineIds: editMachines,
        nextFollowUp: editNextFollowUp || undefined,
        notes: editNotes.trim(),
      });
    }
    setEditingRowKey(null);
    addToast('اطلاعات مشتری بروزرسانی شد.', 'success');
  };

  const handleSaveSubscriberEdit = (sub: BaleSubscriber) => {
    updateBaleSubscriber(sub.id, {
      phone: editSubPhone.trim(),
      notes: editSubNotes.trim(),
    });
    setEditingRowKey(null);
    addToast(`اطلاعات مخاطب «${sub.fullName}» بروزرسانی شد.`, 'success');
  };

  const handleDeleteRow = (row: UnifiedContactRow) => {
    const hasBoth = Boolean(row.customer && row.subscriber);
    const title = row.customer ? 'حذف مخاطب از CRM' : 'حذف مخاطب ربات بله';
    const message = hasBoth
      ? `آیا «${row.displayName}» از فهرست مشتریان CRM و لیست مخاطبین ربات بله حذف شود؟`
      : `آیا «${row.displayName}» از فهرست مخاطبین حذف شود؟`;

    openConfirm({
      title,
      message,
      confirmLabel: 'حذف مخاطب',
      tone: 'danger',
      onConfirm: () => {
        if (row.customer) deleteCustomer(row.customer.id);
        if (row.subscriber) deleteBaleSubscriber(row.subscriber.id);
        if (editingRowKey === row.rowKey) setEditingRowKey(null);
      },
    });
  };

  const handleGenerateFollowUp = async (c: CustomerLead) => {
    setAiBusyId(c.id);
    try {
      const interested = c.interestedMachineIds
        .map((id) => machines.find((m) => m.id === id))
        .filter(Boolean)
        .map((m) => ({
          model: m!.model,
          brand: m!.brand,
          machineType: m!.machineType,
          salePrice: m!.specs.salePrice
            ? formatPrice(Number(m!.specs.salePrice), settings.currency)
            : undefined,
          workingDimensions: m!.specs.workingDimensions,
        }));

      const res = await requestAiAssist({
        task: 'crm-followup',
        payload: {
          customerName: c.name,
          company: c.company,
          city: c.city,
          leadStatus: LEAD_STATUS_LABELS[c.status].label,
          customerNotes: c.notes,
          interestedMachines: interested,
          companyName: settings.companyName,
          contactPhone: settings.contactPhone,
          contactAddress: settings.contactAddress,
        },
      });
      setAiDrafts((prev) => ({
        ...prev,
        [c.id]: { subject: res.subject, text: res.text },
      }));
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در تنظیم پیام پیگیری', 'error');
    } finally {
      setAiBusyId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    addCustomer({
      name: name.trim(),
      phone: phone.trim(),
      company: company.trim() || undefined,
      city: city.trim() || undefined,
      interestedMachineIds: selectedMachines,
      status: 'new',
      nextFollowUp: nextFollowUp || undefined,
      notes: notes.trim(),
    });
    setName('');
    setPhone('');
    setCompany('');
    setCity('');
    setSelectedMachines([]);
    setNextFollowUp('');
    setNotes('');
    setFormOpen(false);
  };

  const handleSyncFromBot = async () => {
    setSyncingBot(true);
    try {
      await syncBaleBotUpdates();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در دریافت پیام‌ها و مخاطبین ربات بله', 'error');
    } finally {
      setSyncingBot(false);
    }
  };

  const handleSendQuickReply = async (msg: BaleIncomingMessage & { isFallback?: boolean }) => {
    const cleanReply = replyDraft.trim();
    if (!cleanReply) {
      addToast('متن پاسخ نمی‌تواند خالی باشد.', 'warning');
      return;
    }
    setSendingReplyId(msg.id);
    try {
      await sendBaleMessage({
        chatId: msg.chatId,
        text: cleanReply,
      });
      if (!msg.isFallback && !msg.isRead) {
        markBaleMessageRead(msg.id);
      }
      logActivity(
        'پاسخ به پیام ربات بله',
        `پاسخ برای ${msg.senderName} (${msg.chatId}) ارسال شد.`
      );
      addToast(`پاسخ به «${msg.senderName}» در بله ارسال شد.`, 'success');
      setReplyDraft('');
      setReplyTargetMsgId(null);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در ارسال پاسخ به ربات بله', 'error');
    } finally {
      setSendingReplyId(null);
    }
  };

  const openBaleForContact = (
    chatId?: string,
    recipientName?: string,
    recipientPhone?: string,
    machineIds?: string[],
    caption?: string
  ) => {
    const targetMachineIds =
      machineIds && machineIds.length > 0
        ? machineIds
        : activeMachines[0]?.id
        ? [activeMachines[0].id]
        : [];
    if (targetMachineIds.length === 0 || !chatId) {
      setActivePage('bale-settings');
      return;
    }
    openBaleQuickSend(targetMachineIds, {
      prefillRecipients: [
        {
          chatId,
          name: recipientName || 'مخاطب بله',
          phone: recipientPhone,
          targetType: 'subscriber',
        },
      ],
      prefillCaption: caption,
      prefillCategory: 'single_contact',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            مدیریت مشتریان و پیگیری فروش (CRM)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            فهرست یکپارچه مخاطبین ذخیره‌شده و کاربران ربات بله به‌همراه پیام‌های دریافتی
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingBot}
            onClick={handleSyncFromBot}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${syncingBot ? 'animate-spin' : ''}`} />
            <span>{syncingBot ? 'در حال دریافت...' : 'همگام‌سازی ربات بله'}</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => setFormOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              {formOpen ? <X className="w-4 h-4 shrink-0" /> : <UserPlus className="w-4 h-4 shrink-0" />}
              <span>{formOpen ? 'بستن فرم' : 'ثبت مشتری جدید'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible New Customer Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">ثبت پرونده مشتری و استعلام جدید</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              مشخصات تماس خریدار را ثبت کرده و دستگاه‌های مدنظر را انتخاب کنید تا در جدول مشتریان و پیگیری‌ها نمایش داده شود.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                نام و نام خانوادگی *
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: مهندس محمدی"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                شماره تماس *
              </label>
              <input
                required
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09123456789"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                نام کارگاه یا شرکت
              </label>
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="مثال: صنایع چوب پارس"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                شهر
              </label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="انتخاب یا تایپ شهر..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CITY_PRESETS.map((cName) => (
                  <button
                    key={cName}
                    type="button"
                    onClick={() => setCity(cName)}
                    className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                      city === cName
                        ? 'border-[var(--rcg-accent)] bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)] font-semibold'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {cName}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                دستگاه‌های مورد علاقه مشتری
              </label>
              {activeMachines.length === 0 ? (
                <div className="text-xs text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-3">
                  هنوز دستگاه فعالی ثبت نشده است.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
                  {activeMachines.map((m) => {
                    const active = selectedMachines.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setSelectedMachines((prev) =>
                            active ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                          active
                            ? 'bg-[var(--rcg-primary)] text-white border-[var(--rcg-primary)] font-semibold'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {m.model}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    تاریخ پیگیری بعدی
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: 'فردا', days: 1 },
                      { label: '۳ روز بعد', days: 3 },
                      { label: 'هفته آینده', days: 7 },
                    ].map((d) => (
                      <button
                        key={d.days}
                        type="button"
                        onClick={() => setNextFollowUp(addDaysIso(d.days))}
                        className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]"
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="date"
                  value={nextFollowUp}
                  onChange={(e) => setNextFollowUp(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  خلاصه مذاکره یا درخواست مشتری
                </label>
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {CRM_NOTE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNotes((prev) => (prev.trim() ? `${prev.trim()} — ${preset}` : preset))}
                      className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="جزئیات استعلام، شرایط پرداخت یا زمان تحویل مورد انتظار..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>انصراف</span>
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>ثبت مشتری</span>
            </button>
          </div>
        </form>
      )}

      {/* Unified Contacts Table (Saved CRM Leads + Bale Bot Starters) */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              جدول مخاطبین و مشتریان
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5 flex flex-wrap items-center gap-x-1.5">
              <span>
                {toPersianDigits(unifiedRows.length)} مخاطب کل · {toPersianDigits(customers.length)} ذخیره در CRM · {toPersianDigits(botLinkedCount)} متصل به ربات بله
              </span>
              {onlineBotCount > 0 && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                  <span>·</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>{toPersianDigits(onlineBotCount)} آنلاین در ربات</span>
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
            {liveStreamState === 'live' ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <span>پایش لحظه‌ای ربات فعال</span>
              </span>
            ) : liveStreamState === 'unconfigured' ? (
              <span className="inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500">
                <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0" />
                <span>توکن ربات متصل نشده</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <span className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0" />
                <span>اتصال به جریان زنده ربات...</span>
              </span>
            )}
          </div>
        </div>

        {unifiedRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
              هنوز مخاطب یا مشتری ثبت نشده است
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              با «ثبت مشتری جدید» پرونده جدید بسازید یا با «همگام‌سازی ربات بله» کاربران استارت‌کننده ربات را دریافت کنید.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4 whitespace-nowrap">مخاطب / مجموعه</th>
                  <th className="py-3 px-3 whitespace-nowrap">شماره تماس و شناسه بله</th>
                  <th className="py-3 px-3 whitespace-nowrap">وضعیت ربات (لحظه‌ای)</th>
                  <th className="py-3 px-3 whitespace-nowrap">وضعیت و پیگیری</th>
                  <th className="py-3 px-3 whitespace-nowrap">دستگاه مدنظر / یادداشت</th>
                  <th className="py-3 px-3 whitespace-nowrap">آخرین فعالیت</th>
                  <th className="py-3 px-4 text-left whitespace-nowrap">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {unifiedRows.map((row) => {
                  const c = row.customer;
                  const sub = row.subscriber;
                  const isClosed = Boolean(c && (c.status === 'won' || c.status === 'lost'));
                  const isEditing = editingRowKey === row.rowKey;
                  const aiDraft = c ? aiDrafts[c.id] : undefined;
                  const rowNote = c?.notes || sub?.notes || sub?.lastText;
                  const presence = formatBotPresence(row.botLastActivityAt, nowMs, settings.calendar);

                  return (
                    <React.Fragment key={row.rowKey}>
                      <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors align-top">
                        {/* Name & Source */}
                        <td className="py-3 px-4 min-w-[185px]">
                          <div className="font-bold text-slate-900 dark:text-white leading-snug">
                            {row.displayName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{row.sourceLabel}</span>
                            {row.companyCity && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Building2 className="w-3 h-3 shrink-0" />
                                  {row.companyCity}
                                </span>
                              </>
                            )}
                          </div>
                        </td>

                        {/* Phone & Bale ID */}
                        <td className="py-3 px-3 min-w-[165px]">
                          <div
                            dir="ltr"
                            className="font-mono-num font-semibold text-slate-800 dark:text-slate-100 text-right"
                          >
                            {row.phone ? (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                {row.phone}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">شماره ثبت نشده</span>
                            )}
                          </div>
                          {(row.username || row.chatId) && (
                            <div
                              dir="ltr"
                              className="mt-0.5 font-mono-num text-[11px] text-slate-500 dark:text-slate-400 text-right"
                            >
                              {row.username ? `@${row.username}` : ''}
                              {row.username && row.chatId ? ' · ' : ''}
                              {row.chatId ? `ID: ${row.chatId}` : ''}
                            </div>
                          )}
                        </td>

                        {/* Live Bot Online / Last Activity Status */}
                        <td className="py-3 px-3 min-w-[170px] whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                presence.tone === 'online'
                                  ? 'bg-emerald-500 animate-pulse'
                                  : presence.tone === 'recent'
                                  ? 'bg-amber-500'
                                  : presence.tone === 'offline'
                                  ? 'bg-slate-400 dark:bg-slate-500'
                                  : 'bg-slate-300 dark:bg-slate-600'
                              }`}
                            />
                            <span
                              className={`font-mono-num text-[11px] ${
                                presence.tone === 'online'
                                  ? 'font-bold text-emerald-600 dark:text-emerald-400'
                                  : presence.tone === 'recent'
                                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                                  : presence.tone === 'offline'
                                  ? 'font-medium text-slate-700 dark:text-slate-300'
                                  : 'font-normal text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {presence.label}
                            </span>
                          </div>
                          {row.botLastActivityAt && (
                            <div className="mt-0.5 pr-4 font-mono-num text-[10px] text-slate-500 dark:text-slate-400">
                              {presence.exactTime}
                            </div>
                          )}
                        </td>

                        {/* Status & Follow-up */}
                        <td className="py-3 px-3 min-w-[165px]">
                          {c ? (
                            <div className="space-y-1">
                              <select
                                disabled={!canEdit || isClosed}
                                value={c.status}
                                onChange={(e) =>
                                  updateCustomer(c.id, {
                                    status: e.target.value as CustomerLead['status'],
                                  })
                                }
                                style={{ color: LEAD_STATUS_LABELS[c.status].color }}
                                title={isClosed ? 'وضعیت پرونده بسته‌شده قفل است' : 'تغییر وضعیت سرنخ'}
                                className="w-full max-w-[155px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs font-bold disabled:opacity-75"
                              >
                                {Object.entries(LEAD_STATUS_LABELS).map(([k, v]) => (
                                  <option key={k} value={k} className="text-slate-900">
                                    {v.label}
                                  </option>
                                ))}
                              </select>
                              {c.nextFollowUp && (
                                <div className="flex items-center gap-1 text-[11px] font-semibold text-[#FF7A1A] font-mono-num">
                                  <Calendar className="w-3 h-3 shrink-0" />
                                  <span>{formatDate(c.nextFollowUp, settings.calendar)}</span>
                                </div>
                              )}
                            </div>
                          ) : sub ? (
                            <div className="space-y-1">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                استارت ربات بله
                              </div>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => promoteSubscriberToCRM(sub)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--rcg-accent)] hover:underline whitespace-nowrap"
                                >
                                  <UserPlus className="w-3 h-3 shrink-0" />
                                  <span>افزودن به مشتریان CRM</span>
                                </button>
                              )}
                            </div>
                          ) : null}
                        </td>

                        {/* Machines & Notes */}
                        <td className="py-3 px-3 min-w-[190px] max-w-[270px]">
                          {c && c.interestedMachineIds.length > 0 && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mb-1">
                              {c.interestedMachineIds.map((mid) => {
                                const m = machines.find((x) => x.id === mid);
                                if (!m) return null;
                                return (
                                  <button
                                    key={mid}
                                    type="button"
                                    onClick={() => setActivePage('profile', mid)}
                                    className="text-[11px] font-semibold text-[var(--rcg-accent)] hover:underline text-right"
                                  >
                                    {m.model}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          {rowNote ? (
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                              {rowNote}
                            </p>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>

                        {/* Last Activity Date */}
                        <td className="py-3 px-3 whitespace-nowrap font-mono-num text-[11px] text-slate-600 dark:text-slate-300">
                          {formatDate(row.lastActivityAt, settings.calendar)}
                        </td>

                        {/* Row Actions */}
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1 justify-end">
                            {c && (
                              <button
                                type="button"
                                disabled={aiBusyId === c.id}
                                onClick={() => handleGenerateFollowUp(c)}
                                title="تنظیم پیام پیگیری با AI"
                                aria-label="تنظیم پیام پیگیری با AI"
                                className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[30px] inline-flex items-center justify-center rounded-lg border border-amber-300/70 dark:border-amber-800 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                              >
                                <Sparkles
                                  className={`w-3.5 h-3.5 ${aiBusyId === c.id ? 'animate-spin' : ''}`}
                                />
                              </button>
                            )}

                            {sub && (
                              <button
                                type="button"
                                onClick={() =>
                                  openBaleForContact(
                                    sub.chatId,
                                    row.displayName,
                                    row.phone,
                                    c?.interestedMachineIds,
                                    c ? aiDrafts[c.id]?.text : undefined
                                  )
                                }
                                title="ارسال پیام/کاتالوگ در بله"
                                aria-label="ارسال در بله"
                                className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[30px] inline-flex items-center justify-center rounded-lg bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => (isEditing ? setEditingRowKey(null) : startEditRow(row))}
                                  title={isEditing ? 'بستن ویرایش' : 'ویرایش اطلاعات'}
                                  aria-label={isEditing ? 'بستن ویرایش' : 'ویرایش اطلاعات'}
                                  className={`min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[30px] inline-flex items-center justify-center rounded-lg transition-colors ${
                                    isEditing
                                      ? 'bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)]'
                                      : 'text-slate-500 hover:text-[var(--rcg-accent)] hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRow(row)}
                                  title="حذف"
                                  aria-label="حذف مخاطب"
                                  className="min-w-[36px] min-h-[36px] sm:min-w-[30px] sm:min-h-[30px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expandable Edit Panel Row */}
                      {isEditing && (
                        <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                          <td colSpan={7} className="p-4">
                            {c ? (
                              <div className="space-y-3 text-xs">
                                {isClosed ? (
                                  <div className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                                    پرونده با وضعیت «{LEAD_STATUS_LABELS[c.status].label}» بسته شده است؛ فقط یادداشت و تاریخ پیگیری بعدی قابل بروزرسانی است.
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                    <input
                                      value={editName}
                                      onChange={(e) => setEditName(e.target.value)}
                                      placeholder="نام مشتری *"
                                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                                    />
                                    <input
                                      dir="ltr"
                                      value={editPhone}
                                      onChange={(e) => setEditPhone(e.target.value)}
                                      placeholder="شماره تماس *"
                                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono-num text-left"
                                    />
                                    <input
                                      value={editCompany}
                                      onChange={(e) => setEditCompany(e.target.value)}
                                      placeholder="کارگاه / شرکت"
                                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                                    />
                                    <input
                                      value={editCity}
                                      onChange={(e) => setEditCity(e.target.value)}
                                      placeholder="شهر"
                                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                                    />
                                  </div>
                                )}

                                {!isClosed && activeMachines.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                                    {activeMachines.map((m) => {
                                      const selected = editMachines.includes(m.id);
                                      return (
                                        <button
                                          key={m.id}
                                          type="button"
                                          onClick={() =>
                                            setEditMachines((prev) =>
                                              selected ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                                            )
                                          }
                                          className={`px-2 py-1 rounded-md border text-[11px] ${
                                            selected
                                              ? 'bg-[var(--rcg-primary)] text-white border-[var(--rcg-primary)]'
                                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                          }`}
                                        >
                                          {m.model}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <input
                                    type="date"
                                    value={editNextFollowUp}
                                    onChange={(e) => setEditNextFollowUp(e.target.value)}
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono-num"
                                  />
                                  <input
                                    value={editNotes}
                                    onChange={(e) => setEditNotes(e.target.value)}
                                    placeholder="یادداشت پیگیری..."
                                    className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                                  />
                                </div>

                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingRowKey(null)}
                                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    انصراف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveCustomerEdit(c)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)]"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>ذخیره تغییرات</span>
                                  </button>
                                </div>
                              </div>
                            ) : sub ? (
                              <div className="space-y-2.5 text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <input
                                    dir="ltr"
                                    value={editSubPhone}
                                    onChange={(e) => setEditSubPhone(e.target.value)}
                                    placeholder="شماره تماس (مثال: 09123456789)"
                                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono-num text-left"
                                  />
                                  <input
                                    value={editSubNotes}
                                    onChange={(e) => setEditSubNotes(e.target.value)}
                                    placeholder="یادداشت مخاطب بله..."
                                    className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                                  />
                                </div>
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingRowKey(null)}
                                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    انصراف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveSubscriberEdit(sub)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)]"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>ذخیره اطلاعات</span>
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      )}

                      {/* Expandable AI Follow-up Draft Row */}
                      {c && aiDraft && (
                        <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                          <td colSpan={7} className="p-4">
                            <div className="space-y-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-800 dark:text-slate-100">
                                  پیش‌نویس پیام پیگیری برای {c.name}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAiDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[c.id];
                                      return next;
                                    })
                                  }
                                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                  aria-label="بستن پیش‌نویس"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              <textarea
                                rows={3}
                                value={aiDraft.text}
                                onChange={(e) =>
                                  setAiDrafts((prev) => ({
                                    ...prev,
                                    [c.id]: { ...prev[c.id], text: e.target.value },
                                  }))
                                }
                                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs leading-relaxed"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await navigator.clipboard?.writeText(aiDraft.text);
                                    addToast('متن پیام پیگیری کپی شد.', 'success');
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Copy className="w-3.5 h-3.5 shrink-0" />
                                  <span>کپی متن</span>
                                </button>
                                {sub && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openBaleForContact(
                                        sub.chatId,
                                        row.displayName,
                                        row.phone,
                                        c.interestedMachineIds,
                                        aiDraft.text
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rcg-accent)] text-white font-semibold hover:bg-[var(--rcg-accent-hover)]"
                                  >
                                    <Send className="w-3.5 h-3.5 shrink-0" />
                                    <span>ارسال در بله</span>
                                  </button>
                                )}
                                <a
                                  href={`https://wa.me/?text=${encodeURIComponent(aiDraft.text)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                                >
                                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>ارسال در واتساپ</span>
                                </a>
                                <a
                                  href={`mailto:?subject=${encodeURIComponent(
                                    aiDraft.subject || `پیگیری خرید — ${settings.companyName}`
                                  )}&body=${encodeURIComponent(aiDraft.text)}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--rcg-primary)] text-white font-semibold hover:opacity-90"
                                >
                                  <Mail className="w-3.5 h-3.5 shrink-0" />
                                  <span>ارسال ایمیل</span>
                                </a>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Incoming Bale Bot Messages Section */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              پیام‌های دریافتی مخاطبین در ربات بله
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
              {displayedIncomingMessages.length === 0
                ? 'پیام دریافتی ثبت نشده است'
                : `${toPersianDigits(displayedIncomingMessages.length)} پیام دریافتی${
                    unreadMessagesCount > 0 ? ` · ${toPersianDigits(unreadMessagesCount)} خوانده‌نشده` : ''
                  }`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unreadMessagesCount > 0 && (
              <button
                type="button"
                onClick={() => markAllBaleMessagesRead()}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                <span>همه خوانده شد</span>
              </button>
            )}
            <button
              type="button"
              disabled={syncingBot}
              onClick={handleSyncFromBot}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncingBot ? 'animate-spin' : ''}`} />
              <span>{syncingBot ? 'در حال بررسی...' : 'دریافت پیام‌های جدید'}</span>
            </button>
          </div>
        </div>

        {displayedIncomingMessages.length === 0 ? (
          <div className="p-8 sm:p-10 text-center space-y-2.5">
            <Inbox className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
              هنوز پیامی از مخاطبین ربات بله دریافت نشده است
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              زمانی که خریداران در بله برای ربات شما پیام یا شماره تماس ارسال کنند، با زدن «دریافت پیام‌های جدید» یا همگام‌سازی در همین بخش نمایش داده می‌شوند.
            </p>
            <div>
              <button
                type="button"
                onClick={() => setActivePage('bale-settings')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--rcg-accent)] hover:underline"
              >
                <span>بررسی تنظیمات توکن ربات بله</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {displayedIncomingMessages.map((msg) => {
              const linkedCust = findCustomerForChat(msg.chatId, msg.phone, msg.linkedCustomerId);
              const isReplying = replyTargetMsgId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`p-4 space-y-2.5 transition-colors ${
                    !msg.isRead ? 'bg-blue-50/40 dark:bg-blue-950/15' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                          {msg.senderName}
                        </span>
                        {!msg.isRead && (
                          <span className="text-[11px] font-bold text-[var(--rcg-accent)]">
                            جدید
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                        <span>{MESSAGE_TYPE_LABELS[msg.messageType]}</span>
                        {msg.phone && (
                          <>
                            <span>·</span>
                            <span dir="ltr">{msg.phone}</span>
                          </>
                        )}
                        {msg.username && (
                          <>
                            <span>·</span>
                            <span dir="ltr">@{msg.username}</span>
                          </>
                        )}
                        <span>·</span>
                        <span dir="ltr">ID: {msg.chatId}</span>
                      </div>
                    </div>

                    <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDate(msg.receivedAt, settings.calendar, true)}
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                    {msg.text}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isReplying) {
                              setReplyTargetMsgId(null);
                              setReplyDraft('');
                            } else {
                              setReplyTargetMsgId(msg.id);
                              setReplyDraft('');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-semibold whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          <span>{isReplying ? 'بستن پاسخ' : 'پاسخ در بله'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          openBaleForContact(
                            msg.chatId,
                            msg.senderName,
                            msg.phone,
                            linkedCust?.interestedMachineIds
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <span>ارسال کاتالوگ دستگاه</span>
                      </button>

                      {canEdit && !linkedCust && (
                        <button
                          type="button"
                          onClick={() => promoteMessageSenderToCRM(msg)}
                          className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50/60 dark:hover:bg-blue-950/30 whitespace-nowrap"
                        >
                          <UserPlus className="w-3.5 h-3.5 shrink-0" />
                          <span>ذخیره در مشتریان</span>
                        </button>
                      )}

                      {!msg.isRead && !msg.isFallback && (
                        <button
                          type="button"
                          onClick={() => markBaleMessageRead(msg.id)}
                          className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>خوانده شد</span>
                        </button>
                      )}
                    </div>

                    {canEdit && !msg.isFallback && (
                      <button
                        type="button"
                        onClick={() =>
                          openConfirm({
                            title: 'حذف پیام دریافتی',
                            message: `آیا پیام از طرف «${msg.senderName}» حذف شود؟`,
                            confirmLabel: 'حذف پیام',
                            tone: 'danger',
                            onConfirm: () => deleteBaleIncomingMessage(msg.id),
                          })
                        }
                        title="حذف پیام"
                        aria-label="حذف پیام"
                        className="min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {isReplying && (
                    <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        autoFocus
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendQuickReply(msg);
                          }
                        }}
                        placeholder={`پاسخ مستقیم به ${msg.senderName} در بله...`}
                        className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                      />
                      <button
                        type="button"
                        disabled={sendingReplyId === msg.id || !replyDraft.trim()}
                        onClick={() => handleSendQuickReply(msg)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-bold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5 shrink-0" />
                        <span>{sendingReplyId === msg.id ? 'در حال ارسال...' : 'ارسال پاسخ'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
