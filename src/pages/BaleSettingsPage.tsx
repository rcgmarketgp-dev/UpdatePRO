import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Layers,
  MessageSquare,
  Phone,
  PhoneCall,
  RefreshCw,
  Save,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { BaleSubscriber, Machine } from '../types';
import {
  BaleBulkSendResponse,
  BaleDiscoveredChat,
  BaleSendResponse,
  BaleStatusResponse,
  BaleTestResponse,
  fetchBaleRecentChats,
  getBaleStatus,
  prepareMachineAlbumPhotosBase64,
  requestBaleSubscriberContact,
  saveBaleConfig,
  sendBaleBulkMessages,
  sendBaleMessage,
  syncBaleSubscribersFromBot,
  testBaleConnection,
} from '../services/baleService';
import { buildUnifiedMachineCaption } from '../services/shareService';
import { generateMachineAlbumCaption } from '../services/specLookupService';
import { formatDate, toPersianDigits } from '../utils/jalali';

type SendTargetMode = 'single' | 'selective' | 'direct';
type SubscriberFilter = 'all' | 'with-phone' | 'without-phone';

const CHAT_ID_PATTERN = /^(@[A-Za-z0-9_]{3,80}|-?[0-9]{3,30})$/;

function normalizePhoneInput(raw: string): string {
  const map: Record<string, string> = {
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  };
  return raw
    .replace(/[۰-۹٠-٩]/g, (ch) => map[ch] ?? ch)
    .replace(/[\s\-()]/g, '')
    .trim();
}

function personalizeTemplate(template: string, name?: string, phone?: string): string {
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, name || 'مشتری گرامی')
    .replace(/\{\{\s*phone\s*\}\}/gi, phone || '—');
}

export const BaleSettingsPage: React.FC = () => {
  const {
    machines,
    fields,
    statuses,
    customers,
    baleSubscribers,
    settings,
    addToast,
    openConfirm,
    addCustomer,
    mergeBaleSubscribers,
    mergeBaleIncomingMessages,
    upsertBaleSubscriber,
    updateBaleSubscriber,
    deleteBaleSubscriber,
    addBaleSendHistory,
    setActivePage,
    openSettingsTab,
  } = useAppStore();

  const [activeSection, setActiveSection] = useState<'all' | 'connection' | 'subscribers' | 'composer'>('all');

  const [status, setStatus] = useState<BaleStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [defaultChatIdInput, setDefaultChatIdInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<BaleTestResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [loadingChats, setLoadingChats] = useState(false);
  const [recentChats, setRecentChats] = useState<BaleDiscoveredChat[]>([]);

  // Subscriber sync & registry states
  const [syncingSubscribers, setSyncingSubscribers] = useState(false);
  const [subscriberSearch, setSubscriberSearch] = useState('');
  const [subscriberFilter, setSubscriberFilter] = useState<SubscriberFilter>('all');
  const [selectedSubscriberIds, setSelectedSubscriberIds] = useState<string[]>([]);
  const [requestingContactId, setRequestingContactId] = useState<string | null>(null);

  // Manual register form state
  const [showAddSubscriber, setShowAddSubscriber] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualChatId, setManualChatId] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  // Inline phone edit state
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingPhoneValue, setEditingPhoneValue] = useState('');
  const [editingNotesValue, setEditingNotesValue] = useState('');

  // Composer states (Single / Selective / Direct)
  const composerRef = useRef<HTMLElement | null>(null);
  const connectionRef = useRef<HTMLDivElement | null>(null);
  const messageTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [sendMode, setSendMode] = useState<SendTargetMode>('single');
  const [singleTargetId, setSingleTargetId] = useState('');
  const [sendChatId, setSendChatId] = useState('');
  const [selectedMachineId, setSelectedMachineId] = useState('');
  const [messageText, setMessageText] = useState(
    `سلام {{name}}،\nپیام از طرف ${settings.companyName} برای معرفی و هماهنگی دستگاه‌های صنعتی RCG.\n━━━━━━━━━━━━━━━━━━\n🏢 ${settings.companyName}\n📞 تماس: ${settings.contactPhone}`
  );
  const [sendingMessage, setSendingMessage] = useState(false);
  const [lastSent, setLastSent] = useState<BaleSendResponse | null>(null);
  const [lastBulkResult, setLastBulkResult] = useState<BaleBulkSendResponse | null>(null);

  // Album & AI caption states
  const [albumPhotosBase64, setAlbumPhotosBase64] = useState<string[]>([]);
  const [preparingAlbum, setPreparingAlbum] = useState(false);
  const [generatingAiCaption, setGeneratingAiCaption] = useState(false);
  const latestMachineReqRef = useRef<string>('');

  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);
  const selectedMachine = useMemo(
    () => activeMachines.find((m) => m.id === selectedMachineId),
    [activeMachines, selectedMachineId]
  );

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await getBaleStatus();
      setStatus(res);
      setDefaultChatIdInput((prev) => prev || res.defaultChatId || '');
      setSendChatId((prev) => prev || res.defaultChatId || '');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در دریافت وضعیت ربات بله', 'error');
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  // Keep valid selection & default single target synced
  useEffect(() => {
    const validIds = new Set(baleSubscribers.map((s) => s.id));
    setSelectedSubscriberIds((prev) => prev.filter((id) => validIds.has(id)));
    if (singleTargetId && !validIds.has(singleTargetId)) {
      setSingleTargetId(baleSubscribers[0]?.id || '');
    } else if (!singleTargetId && baleSubscribers.length > 0) {
      setSingleTargetId(baleSubscribers[0].id);
    }
  }, [baleSubscribers, singleTargetId]);

  const subscribersStats = useMemo(() => {
    const withPhone = baleSubscribers.filter((s) => Boolean(s.phone && s.phone.trim())).length;
    return {
      total: baleSubscribers.length,
      withPhone,
      withoutPhone: baleSubscribers.length - withPhone,
    };
  }, [baleSubscribers]);

  const filteredSubscribers = useMemo(() => {
    const q = subscriberSearch.trim().toLowerCase();
    return baleSubscribers.filter((sub) => {
      const hasPhone = Boolean(sub.phone && sub.phone.trim());
      if (subscriberFilter === 'with-phone' && !hasPhone) return false;
      if (subscriberFilter === 'without-phone' && hasPhone) return false;
      if (!q) return true;
      return (
        sub.fullName.toLowerCase().includes(q) ||
        (sub.phone || '').toLowerCase().includes(q) ||
        (sub.username || '').toLowerCase().includes(q) ||
        sub.chatId.toLowerCase().includes(q) ||
        (sub.notes || '').toLowerCase().includes(q)
      );
    });
  }, [baleSubscribers, subscriberSearch, subscriberFilter]);

  const selectedSubscribersList = useMemo(() => {
    const selectedSet = new Set(selectedSubscriberIds);
    return baleSubscribers.filter((s) => selectedSet.has(s.id));
  }, [baleSubscribers, selectedSubscriberIds]);

  const singleTargetSub = useMemo(
    () => baleSubscribers.find((s) => s.id === singleTargetId) || null,
    [baleSubscribers, singleTargetId]
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim() && !defaultChatIdInput.trim() && !status?.configured) {
      addToast('لطفاً توکن ربات بله را وارد کنید.', 'warning');
      return;
    }

    setSavingConfig(true);
    setTestError(null);
    try {
      const updated = await saveBaleConfig({
        token: tokenInput.trim() || undefined,
        defaultChatId: defaultChatIdInput.trim(),
      });
      setStatus(updated);
      setTokenInput('');
      if (updated.defaultChatId && !sendChatId.trim()) {
        setSendChatId(updated.defaultChatId);
      }
      if (updated.botInfo) {
        setTestResult({
          ok: true,
          source: updated.source,
          latencyMs: 0,
          botInfo: updated.botInfo,
        });
      }
      addToast('پیکربندی ربات بله روی سرور ذخیره و تایید شد.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ذخیره توکن بله';
      setTestError(msg);
      addToast(msg, 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearRuntimeToken = async () => {
    setSavingConfig(true);
    try {
      const updated = await saveBaleConfig({ clearToken: true });
      setStatus(updated);
      setTestResult(null);
      setTestError(null);
      addToast('توکن موقت سرور پاک شد.', 'info');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در حذف توکن', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestError(null);
    try {
      const res = await testBaleConnection();
      setTestResult(res);
      setStatus((prev) =>
        prev
          ? { ...prev, configured: true, botInfo: res.botInfo }
          : {
              configured: true,
              tokenMasked: '',
              source: 'server-memory',
              defaultChatId: defaultChatIdInput,
              botInfo: res.botInfo,
            }
      );
      addToast(`اتصال با ربات «${res.botInfo.firstName}» برقرار است.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تست اتصال ناموفق بود.';
      setTestResult(null);
      setTestError(msg);
      addToast(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleDiscoverChats = async () => {
    setLoadingChats(true);
    try {
      const res = await fetchBaleRecentChats();
      setRecentChats(res.chats);
      if (res.chats.length === 0) {
        addToast('هنوز پیامی به ربات ارسال نشده است. ابتدا در بله یک پیام /start به ربات بدهید.', 'info');
      } else {
        addToast(`${toPersianDigits(res.chats.length)} گفتگوی اخیر یافت شد.`, 'success');
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در دریافت گفتگوهای اخیر', 'error');
    } finally {
      setLoadingChats(false);
    }
  };

  const handleSyncSubscribers = async () => {
    setSyncingSubscribers(true);
    try {
      const res = await syncBaleSubscribersFromBot();
      if (res.subscribers.length === 0 && (!res.incomingMessages || res.incomingMessages.length === 0)) {
        addToast(
          'هنوز کاربری ربات را استارت نکرده است یا پیام جدیدی در صف بله وجود ندارد.',
          'info'
        );
        return;
      }
      const merged = mergeBaleSubscribers(res.subscribers);
      const mergedMsgs = res.incomingMessages?.length
        ? mergeBaleIncomingMessages(res.incomingMessages)
        : { added: 0, total: 0 };
      const msgPart =
        mergedMsgs.added > 0 ? ` و ${toPersianDigits(mergedMsgs.added)} پیام دریافتی جدید` : '';
      addToast(
        `همگام‌سازی انجام شد: ${toPersianDigits(merged.added)} مخاطب جدید، ${toPersianDigits(
          merged.updated
        )} بروزرسانی${msgPart} (مجموع ${toPersianDigits(merged.total)}).`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در همگام‌سازی مخاطبین ربات', 'error');
    } finally {
      setSyncingSubscribers(false);
    }
  };

  const handleAddManualSubscriber = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = manualName.trim();
    const cleanChatId = manualChatId.trim();
    const cleanPhone = normalizePhoneInput(manualPhone);

    if (!cleanName) {
      addToast('نام مخاطب را وارد کنید.', 'warning');
      return;
    }
    if (!CHAT_ID_PATTERN.test(cleanChatId)) {
      addToast('شناسه گفتگوی بله (Chat ID عددی یا @username) معتبر نیست.', 'warning');
      return;
    }

    const parts = cleanName.split(/\s+/);
    const created = upsertBaleSubscriber({
      firstName: parts[0] || cleanName,
      lastName: parts.length > 1 ? parts.slice(1).join(' ') : undefined,
      fullName: cleanName,
      phone: cleanPhone || undefined,
      chatId: cleanChatId,
      notes: manualNotes.trim() || undefined,
      hasStartedBot: true,
    });

    setManualName('');
    setManualPhone('');
    setManualChatId('');
    setManualNotes('');
    setShowAddSubscriber(false);
    setSingleTargetId(created.id);
    addToast(`مخاطب «${created.fullName}» در لیست ربات ثبت شد.`, 'success');
  };

  const handleStartInlineEdit = (sub: BaleSubscriber) => {
    setEditingSubId(sub.id);
    setEditingPhoneValue(sub.phone || '');
    setEditingNotesValue(sub.notes || '');
  };

  const handleSaveInlineEdit = (sub: BaleSubscriber) => {
    const normalizedPhone = normalizePhoneInput(editingPhoneValue);
    updateBaleSubscriber(sub.id, {
      phone: normalizedPhone,
      notes: editingNotesValue.trim(),
    });
    setEditingSubId(null);
    addToast(`اطلاعات تماس «${sub.fullName}» بروزرسانی شد.`, 'success');
  };

  const handleRequestContactInBale = async (sub: BaleSubscriber) => {
    if (!status?.configured) {
      addToast('ابتدا توکن ربات بله را در بخش تنظیمات توکن ربات وارد و ذخیره کنید.', 'warning');
      return;
    }
    setRequestingContactId(sub.id);
    try {
      await requestBaleSubscriberContact({ chatId: sub.chatId });
      updateBaleSubscriber(sub.id, { lastMessageAt: new Date().toISOString() });
      addToast(
        `دکمه «ارسال شماره تماس» برای ${sub.fullName} در بله ارسال شد. پس از تایید کاربر، دکمه همگام‌سازی را بزنید.`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'ارسال درخواست شماره ناموفق بود.', 'error');
    } finally {
      setRequestingContactId(null);
    }
  };

  const handleSaveToCRM = (sub: BaleSubscriber) => {
    const existingLinked = sub.linkedCustomerId
      ? customers.find((c) => c.id === sub.linkedCustomerId)
      : undefined;
    if (existingLinked) {
      addToast(`این مخاطب قبلاً در CRM با نام «${existingLinked.name}» ثبت شده است.`, 'info');
      return;
    }
    const createdCustomer = addCustomer({
      name: sub.fullName,
      phone: sub.phone || sub.chatId,
      interestedMachineIds: [],
      status: 'new',
      notes: [
        `ثبت شده از مخاطبین ربات بله (Chat ID: ${sub.chatId})`,
        sub.username ? `@${sub.username}` : '',
        sub.notes || '',
      ]
        .filter(Boolean)
        .join(' | '),
    });
    updateBaleSubscriber(sub.id, { linkedCustomerId: createdCustomer.id });
  };

  const handleDeleteSubscriber = (sub: BaleSubscriber) => {
    openConfirm({
      title: 'حذف مخاطب از لیست ربات بله',
      message: `آیا از حذف «${sub.fullName}» (${sub.phone || sub.chatId}) از لیست مخاطبین ربات اطمینان دارید؟`,
      confirmLabel: 'حذف مخاطب',
      cancelLabel: 'انصراف',
      tone: 'danger',
      onConfirm: () => {
        deleteBaleSubscriber(sub.id);
        setSelectedSubscriberIds((prev) => prev.filter((id) => id !== sub.id));
      },
    });
  };

  const handleToggleSelectSubscriber = (id: string) => {
    setSelectedSubscriberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    const filteredIds = filteredSubscribers.map((s) => s.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedSubscriberIds.includes(id));
    if (allSelected) {
      const removeSet = new Set(filteredIds);
      setSelectedSubscriberIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      const merged = new Set([...selectedSubscriberIds, ...filteredIds]);
      setSelectedSubscriberIds(Array.from(merged));
    }
  };

  const handleTargetSingleFromRow = (sub: BaleSubscriber) => {
    setSendMode('single');
    setSingleTargetId(sub.id);
    setLastBulkResult(null);
    if (activeSection !== 'all') setActiveSection('composer');
    setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      messageTextareaRef.current?.focus();
    }, 120);
  };

  const handleInsertVariable = (token: string) => {
    setMessageText((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${token}`);
    messageTextareaRef.current?.focus();
  };

  const runAiAlbumCaption = async (m: Machine, reqId: string, showToastOnDone = false) => {
    setGeneratingAiCaption(true);
    try {
      const statusLabel = statuses.find((st) => st.id === m.statusId)?.label || '';
      const res = await generateMachineAlbumCaption({
        machine: m,
        fields,
        statusLabel,
        settings,
        includePrice: true,
        includeStatus: true,
        includeContact: true,
      });
      if (latestMachineReqRef.current && latestMachineReqRef.current !== reqId) return;
      const captionBody = res.text.trim();
      if (captionBody) {
        setMessageText(captionBody);
      }
      if (showToastOnDone) {
        addToast('کپشن رسمی با هوش مصنوعی بازنویسی شد.', 'success');
      }
    } catch (err) {
      if (showToastOnDone) {
        addToast(
          err instanceof Error ? err.message : 'تولید کپشن هوشمند با خطا مواجه شد.',
          'warning'
        );
      }
    } finally {
      if (!latestMachineReqRef.current || latestMachineReqRef.current === reqId) {
        setGeneratingAiCaption(false);
      }
    }
  };

  const buildStandardCaptionForMachine = (m: Machine) =>
    buildUnifiedMachineCaption({
      machine: m,
      fields,
      statuses,
      settings,
    });

  const handleFillMachineMessage = async (machineId: string) => {
    setSelectedMachineId(machineId);
    const reqId = `${machineId}_${Date.now()}`;
    latestMachineReqRef.current = reqId;

    const m = activeMachines.find((x) => x.id === machineId);
    if (!m) {
      setAlbumPhotosBase64([]);
      setPreparingAlbum(false);
      setGeneratingAiCaption(false);
      return;
    }

    setMessageText(buildStandardCaptionForMachine(m));

    setPreparingAlbum(true);
    setAlbumPhotosBase64([]);
    await prepareMachineAlbumPhotosBase64(m.photos, 20)
      .then((imgs) => {
        if (latestMachineReqRef.current === reqId) {
          setAlbumPhotosBase64(imgs);
        }
      })
      .finally(() => {
        if (latestMachineReqRef.current === reqId) {
          setPreparingAlbum(false);
        }
      });
  };

  const handleSendMessageToBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim()) {
      addToast('متن پیام را وارد کنید.', 'warning');
      return;
    }

    const photosPayload = albumPhotosBase64.length > 0 ? albumPhotosBase64 : undefined;
    const singlePhotoFallback = albumPhotosBase64[0];

    if (sendMode === 'selective') {
      if (selectedSubscribersList.length === 0) {
        addToast('ابتدا حداقل یک مخاطب را از جدول بالا برای ارسال موردی انتخاب کنید.', 'warning');
        return;
      }
      if (selectedSubscribersList.length > 50) {
        addToast('در هر نوبت ارسال موردی حداکثر ۵۰ مخاطب قابل ارسال است.', 'warning');
        return;
      }

      setSendingMessage(true);
      setLastSent(null);
      setLastBulkResult(null);
      try {
        const res = await sendBaleBulkMessages({
          recipients: selectedSubscribersList.map((s) => ({
            chatId: s.chatId,
            name: s.fullName,
            phone: s.phone || '',
          })),
          text: messageText,
          photoBase64: singlePhotoFallback,
          photosBase64: photosPayload,
        });
        setLastBulkResult(res);
        const nowIso = res.sentAt || new Date().toISOString();
        res.results.forEach((item) => {
          if (item.ok) {
            const matched = selectedSubscribersList.find((s) => s.chatId === item.chatId);
            if (matched) {
              updateBaleSubscriber(matched.id, { lastMessageAt: nowIso });
            }
          }
        });
        addBaleSendHistory({
          category: 'bulk_contacts',
          machines: selectedMachine
            ? [
                {
                  machineId: selectedMachine.id,
                  model: selectedMachine.model,
                  brand: selectedMachine.brand,
                  machineType: selectedMachine.machineType,
                  photoCount: albumPhotosBase64.length,
                },
              ]
            : [],
          recipients: res.results.map((r) => {
            const orig = selectedSubscribersList.find((s) => s.chatId === r.chatId);
            return {
              chatId: r.chatId,
              name: r.name || orig?.fullName || r.chatId,
              phone: orig?.phone,
              targetType: r.chatId.startsWith('@') || r.chatId.startsWith('-') ? 'channel' : 'subscriber',
              ok: r.ok,
              messageId: r.messageId,
              albumSent: r.albumSent,
              error: r.error,
            };
          }),
          captionPreview: messageText.slice(0, 1500),
          totalSent: res.sentCount,
          totalFailed: res.failedCount,
          totalPhotos: albumPhotosBase64.length,
          status:
            res.failedCount === 0
              ? 'success'
              : res.sentCount > 0
              ? 'partial'
              : 'failed',
          source: 'bale_settings',
          sentAt: nowIso,
        });
        if (res.failedCount === 0) {
          addToast(
            photosPayload && photosPayload.length >= 2
              ? `آلبوم شامل ${toPersianDigits(photosPayload.length)} عکس برای ${toPersianDigits(
                  res.sentCount
                )} مخاطب انتخاب‌شده ارسال شد.`
              : `پیام با موفقیت برای ${toPersianDigits(res.sentCount)} مخاطب انتخاب‌شده ارسال شد.`,
            'success'
          );
        } else {
          addToast(
            `ارسال موردی کامل شد: ${toPersianDigits(res.sentCount)} موفق و ${toPersianDigits(
              res.failedCount
            )} ناموفق.`,
            res.sentCount > 0 ? 'warning' : 'error'
          );
        }
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'ارسال موردی با خطا مواجه شد.', 'error');
      } finally {
        setSendingMessage(false);
      }
      return;
    }

    // Single subscriber or Direct Chat ID
    let targetChat = '';
    let targetName = 'مشتری گرامی';
    let targetPhone = '';
    let targetSubId: string | undefined;

    if (sendMode === 'single') {
      if (!singleTargetSub) {
        addToast('یک مخاطب را برای ارسال تکی انتخاب کنید یا ابتدا مخاطبین ربات را همگام‌سازی کنید.', 'warning');
        return;
      }
      targetChat = singleTargetSub.chatId;
      targetName = singleTargetSub.fullName;
      targetPhone = singleTargetSub.phone || '';
      targetSubId = singleTargetSub.id;
    } else {
      targetChat = sendChatId.trim() || defaultChatIdInput.trim();
      if (!targetChat) {
        addToast('لطفاً شناسه گفتگو (Chat ID) مقصد را وارد یا انتخاب کنید.', 'warning');
        return;
      }
    }

    setSendingMessage(true);
    setLastBulkResult(null);
    try {
      const finalText = personalizeTemplate(messageText, targetName, targetPhone);
      const res = await sendBaleMessage({
        chatId: targetChat,
        text: finalText,
        photoBase64: singlePhotoFallback,
        photosBase64: photosPayload,
      });
      setLastSent(res);
      if (targetSubId) {
        updateBaleSubscriber(targetSubId, { lastMessageAt: res.sentAt || new Date().toISOString() });
      }
      const isChannelTarget = targetChat.startsWith('@') || targetChat.startsWith('-');
      addBaleSendHistory({
        category: isChannelTarget
          ? 'channel_group'
          : sendMode === 'single'
          ? 'single_contact'
          : 'direct_id',
        machines: selectedMachine
          ? [
              {
                machineId: selectedMachine.id,
                model: selectedMachine.model,
                brand: selectedMachine.brand,
                machineType: selectedMachine.machineType,
                photoCount: res.photoCount || albumPhotosBase64.length,
              },
            ]
          : [],
        recipients: [
          {
            chatId: targetChat,
            name: targetName,
            phone: targetPhone || undefined,
            targetType: isChannelTarget
              ? 'channel'
              : sendMode === 'single'
              ? 'subscriber'
              : 'direct_id',
            ok: true,
            messageId: res.messageId,
            albumSent: res.albumSent,
          },
        ],
        captionPreview: finalText.slice(0, 1500),
        totalSent: 1,
        totalFailed: 0,
        totalPhotos: res.photoCount || albumPhotosBase64.length,
        status: 'success',
        source: 'bale_settings',
        sentAt: res.sentAt || new Date().toISOString(),
      });
      addToast(
        res.photoCount && res.photoCount >= 2
          ? `آلبوم ${toPersianDigits(res.photoCount)} تصویر به همراه کپشن مشخصات برای «${targetName}» ارسال شد.`
          : sendMode === 'single'
          ? `پیام تکی با موفقیت برای «${targetName}» ارسال شد.`
          : 'پیام با موفقیت به ربات بله ارسال شد.',
        'success'
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'ارسال پیام با خطا مواجه شد.';
      const isChannelTarget = targetChat.startsWith('@') || targetChat.startsWith('-');
      addBaleSendHistory({
        category: isChannelTarget
          ? 'channel_group'
          : sendMode === 'single'
          ? 'single_contact'
          : 'direct_id',
        machines: selectedMachine
          ? [
              {
                machineId: selectedMachine.id,
                model: selectedMachine.model,
                brand: selectedMachine.brand,
                machineType: selectedMachine.machineType,
                photoCount: albumPhotosBase64.length,
              },
            ]
          : [],
        recipients: [
          {
            chatId: targetChat,
            name: targetName,
            phone: targetPhone || undefined,
            targetType: isChannelTarget
              ? 'channel'
              : sendMode === 'single'
              ? 'subscriber'
              : 'direct_id',
            ok: false,
            error: errMsg,
          },
        ],
        captionPreview: messageText.slice(0, 1500),
        totalSent: 0,
        totalFailed: 1,
        totalPhotos: albumPhotosBase64.length,
        status: 'failed',
        source: 'bale_settings',
      });
      addToast(errMsg, 'error');
    } finally {
      setSendingMessage(false);
    }
  };

  const activeBot = testResult?.botInfo || status?.botInfo;
  const baleBotDeepLink = activeBot?.username
    ? `https://ble.ir/${activeBot.username.replace(/^@/, '')}`
    : null;

  const allFilteredSelected =
    filteredSubscribers.length > 0 &&
    filteredSubscribers.every((s) => selectedSubscriberIds.includes(s.id));

  return (
    <div className="space-y-4 max-w-6xl">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            اتصالات بله و مدیریت مخاطبین ربات
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            مدیریت امن توکن ربات بله، ثبت خودکار و دستی لیست شماره‌های استارت‌کننده ربات و ارسال پیام تکی یا موردی
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openSettingsTab('integrations')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          >
            <Settings className="w-4 h-4 text-slate-500 shrink-0" />
            <span>پنل مدیریت</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('history')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          >
            <History className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>تاریخچه ارسال‌ها</span>
          </button>

          <button
            type="button"
            onClick={loadStatus}
            disabled={loadingStatus}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>بروزرسانی وضعیت</span>
          </button>
        </div>
      </div>

      {/* Section Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 w-full sm:w-fit">
          {(
            [
              { id: 'all', label: 'نمای یکجا' },
              { id: 'composer', label: '۱. ارسال پیام و آلبوم' },
              { id: 'subscribers', label: `۲. مخاطبین ربات (${toPersianDigits(subscribersStats.total)})` },
              { id: 'connection', label: '۳. توکن و تست ربات' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors truncate ${
                activeSection === tab.id
                  ? 'bg-[var(--rcg-primary)] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {!loadingStatus && !status?.configured && activeSection !== 'connection' && (
          <button
            type="button"
            onClick={() => {
              if (activeSection !== 'all') {
                setActiveSection('connection');
              } else {
                connectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/50 whitespace-nowrap"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>توکن ربات ثبت نشده — رفتن به تنظیم توکن</span>
          </button>
        )}
      </div>

      {/* Section 1 (Top): Single & Selective Bot Message Composer */}
      {(activeSection === 'all' || activeSection === 'composer') && (
      <section
        ref={composerRef}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="w-5 h-5 text-[var(--rcg-accent)]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                ارسال پیام به مخاطبین ربات (تکی و موردی)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ارسال مستقیم به یک مخاطب خاص، ارسال گروهی به مخاطبین انتخاب‌شده از لیست یا ارسال به Chat ID دلخواه
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1 gap-1 w-full lg:w-auto text-xs">
            <button
              type="button"
              onClick={() => setSendMode('single')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition text-center whitespace-nowrap ${
                sendMode === 'single'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              ارسال تکی (یک مخاطب)
            </button>
            <button
              type="button"
              onClick={() => setSendMode('selective')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition text-center whitespace-nowrap ${
                sendMode === 'selective'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              ارسال موردی ({toPersianDigits(selectedSubscribersList.length)})
            </button>
            <button
              type="button"
              onClick={() => setSendMode('direct')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition text-center whitespace-nowrap ${
                sendMode === 'direct'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              ارسال مستقیم (Chat ID)
            </button>
          </div>
        </div>

        <form onSubmit={handleSendMessageToBot} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Target selector */}
            {sendMode === 'single' && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  انتخاب مخاطب هدف (ارسال تکی)
                </label>
                <select
                  value={singleTargetId}
                  onChange={(e) => setSingleTargetId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-xs"
                >
                  {baleSubscribers.length === 0 ? (
                    <option value="">هنوز مخاطبی ثبت نشده است</option>
                  ) : (
                    baleSubscribers.map((sub) => {
                      const contactIdentifier =
                        sub.phone ||
                        (sub.username ? `@${sub.username.replace(/^@/, '')}` : sub.chatId);
                      return (
                        <option key={sub.id} value={sub.id}>
                          {sub.fullName} — {contactIdentifier}
                        </option>
                      );
                    })
                  )}
                </select>
                {singleTargetSub && (
                  <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 tabular-nums">
                    <span className="font-bold text-slate-700 dark:text-slate-200">{singleTargetSub.fullName}</span>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="tabular-nums">
                      {singleTargetSub.phone ||
                        (singleTargetSub.username
                          ? `@${singleTargetSub.username.replace(/^@/, '')}`
                          : singleTargetSub.chatId)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {sendMode === 'selective' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="font-semibold text-slate-700 dark:text-slate-200">
                    مخاطبین انتخاب‌شده برای ارسال موردی ({toPersianDigits(selectedSubscribersList.length)})
                  </label>
                  {selectedSubscribersList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSubscriberIds([])}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span>پاک کردن انتخاب‌ها</span>
                    </button>
                  )}
                </div>
                {selectedSubscribersList.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                    از جدول مخاطبین در بخش پایین، تیک کاربران مورد نظر خود را بزنید تا در این لیست قرار بگیرند.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {selectedSubscribersList.map((sub) => (
                      <span
                        key={sub.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px]"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {sub.fullName}
                        </span>
                        {sub.phone && (
                          <span dir="ltr" className="font-mono text-slate-500">
                            {sub.phone}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleSelectSubscriber(sub.id)}
                          aria-label={`حذف ${sub.fullName} از ارسال`}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {sendMode === 'direct' && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  شناسه گفتگوی مقصد (Chat ID یا @channel)
                </label>
                <input
                  dir="ltr"
                  type="text"
                  value={sendChatId}
                  onChange={(e) => setSendChatId(e.target.value)}
                  placeholder="مثال: 184920312 یا @channel"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                />
              </div>
            )}

            {/* Machine attachment selector */}
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                انتخاب دستگاه برای ارسال آلبوم تصاویر و کپشن یکپارچه (اختیاری)
              </label>
              <select
                value={selectedMachineId}
                onChange={(e) => {
                  void handleFillMachineMessage(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-xs"
              >
                <option value="">بدون دستگاه (متن دلخواه)</option>
                {activeMachines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.model} ({m.brand || m.machineType}) · {toPersianDigits(m.photos.length)} عکس
                  </option>
                ))}
              </select>

              {selectedMachine && (
                <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                      <Layers className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
                      {preparingAlbum ? (
                        <span>در حال آماده‌سازی آلبوم تصاویر دستگاه...</span>
                      ) : albumPhotosBase64.length >= 2 ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          آلبوم آماده ارسال: {toPersianDigits(albumPhotosBase64.length)} تصویر در یک پیام
                        </span>
                      ) : albumPhotosBase64.length === 1 ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          ۱ تصویر دستگاه به همراه کپشن آماده ارسال است
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          برای این دستگاه تصویری ثبت نشده؛ فقط مشخصات متنی ارسال می‌شود.
                        </span>
                      )}
                    </div>
                  </div>

                  {albumPhotosBase64.some((src) => Boolean(src?.trim())) && (
                    <div className="flex flex-wrap gap-1.5">
                      {albumPhotosBase64.map((src, idx) => {
                        const cleanSrc = src?.trim();
                        if (!cleanSrc) return null;
                        return (
                          <div
                            key={`${selectedMachine.id}_alb_${idx}`}
                            className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <img src={cleanSrc} alt={`تصویر ${idx + 1}`} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setAlbumPhotosBase64((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="حذف تصویر از آلبوم"
                              className="absolute top-0.5 left-0.5 w-4 h-4 rounded bg-black/70 text-white flex items-center justify-center hover:bg-rose-600"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="font-semibold text-slate-700 dark:text-slate-200">
                متن پیام / کپشن رسمی آلبوم
              </label>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {selectedMachine && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMessageText(buildStandardCaptionForMachine(selectedMachine))}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      کپشن رسمی پیش‌فرض
                    </button>
                    <button
                      type="button"
                      disabled={generatingAiCaption}
                      onClick={() => {
                        const reqId = `${selectedMachine.id}_manual_${Date.now()}`;
                        latestMachineReqRef.current = reqId;
                        void runAiAlbumCaption(selectedMachine, reqId, true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800 px-2.5 py-1 font-semibold hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      <Sparkles className={`w-3.5 h-3.5 shrink-0 ${generatingAiCaption ? 'animate-spin' : ''}`} />
                      <span>{generatingAiCaption ? 'در حال تنظیم کپشن...' : 'تنظیم کپشن با AI'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setMessageText(
                      `سلام {{name}}،\nلیست دستگاه‌های آماده تحویل و اورهال‌شده ${settings.companyName} هم‌اکنون در کارگاه قابل بازدید و تست حضوری است.\n━━━━━━━━━━━━━━━━━━\n🏢 ${settings.companyName}\n📞 تماس: ${settings.contactPhone}`
                    )
                  }
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  قالب معرفی دستگاه
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMessageText(
                      `سلام {{name}}،\nجهت هماهنگی بازدید حضوری و اعلام شرایط فروش نقدی و اقساطی با ما در تماس باشید.\n━━━━━━━━━━━━━━━━━━\n🏢 ${settings.companyName}\n📞 تماس: ${settings.contactPhone}`
                    )
                  }
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  قالب پیگیری فروش
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertVariable('{{name}}')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-mono hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {'{{name}}'} (نام)
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertVariable('{{phone}}')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-mono hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {'{{phone}}'} (شماره)
                </button>
              </div>
            </div>
            <textarea
              ref={messageTextareaRef}
              rows={7}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="متن پیام یا کپشن آلبوم تصاویر دستگاه..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {lastSent ? (
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 font-mono-num">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  ارسال موفق به {lastSent.chatId}
                  {lastSent.photoCount && lastSent.photoCount > 0
                    ? ` · ${toPersianDigits(lastSent.photoCount)} تصویر (${
                        lastSent.albumSent ? 'آلبوم' : 'تصویر'
                      })`
                    : ''}
                  {' · '}شناسه پیام: {lastSent.messageId ?? '—'} ·{' '}
                  {formatDate(lastSent.sentAt, settings.calendar, true)}
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-slate-400">
                با انتخاب دستگاه، همه تصاویر به صورت یک آلبوم به همراه کپشن یکپارچه و رسمی مشخصات ارسال می‌شوند.
              </span>
            )}

            <button
              type="submit"
              disabled={sendingMessage || preparingAlbum || !status?.configured}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--rcg-primary)] hover:opacity-95 text-white px-4 py-2.5 text-xs font-semibold disabled:opacity-50 shrink-0"
            >
              <Send className={`w-4 h-4 shrink-0 ${sendingMessage || preparingAlbum ? 'animate-pulse' : ''}`} />
              <span>
                {sendingMessage
                  ? 'در حال ارسال...'
                  : preparingAlbum
                  ? 'آماده‌سازی آلبوم...'
                  : sendMode === 'selective'
                  ? `ارسال موردی (${toPersianDigits(selectedSubscribersList.length)} مخاطب)`
                  : sendMode === 'single'
                  ? albumPhotosBase64.length >= 2
                    ? `ارسال آلبوم تکی (${toPersianDigits(albumPhotosBase64.length)} عکس)`
                    : 'ارسال پیام تکی'
                  : albumPhotosBase64.length >= 2
                  ? `ارسال آلبوم (${toPersianDigits(albumPhotosBase64.length)} عکس)`
                  : 'ارسال پیام در بله'}
              </span>
            </button>
          </div>
        </form>

        {/* Per-recipient selective delivery summary */}
        {lastBulkResult && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span className="text-slate-800 dark:text-slate-100">گزارش ارسال موردی</span>
              <div className="flex items-center gap-3 font-mono-num">
                <span className="text-emerald-700 dark:text-emerald-400">
                  موفق: {toPersianDigits(lastBulkResult.sentCount)}
                </span>
                <span className="text-rose-600 dark:text-rose-400">
                  ناموفق: {toPersianDigits(lastBulkResult.failedCount)}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {lastBulkResult.results.map((r) => (
                <div
                  key={r.chatId}
                  className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 ${
                    r.ok
                      ? 'border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900'
                      : 'border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate text-slate-800 dark:text-slate-100">
                      {r.name || r.chatId}
                    </div>
                    <div dir="ltr" className="text-[11px] font-mono text-slate-500">
                      {r.chatId}
                    </div>
                    {r.error && <div className="text-[11px] text-rose-600 mt-0.5">{r.error}</div>}
                  </div>
                  {r.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      )}

      {/* Section 2: Registered Bot Starter Contacts & Phone Directory */}
      {(activeSection === 'all' || activeSection === 'subscribers') && (
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Users className="w-5 h-5 text-[var(--rcg-accent)] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                لیست مخاطبین و شماره‌های استارت‌کننده ربات بله
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                کاربرانی که دستور <code dir="ltr" className="font-mono">/start</code> به ربات ارسال کرده‌اند به همراه شماره تماس و وضعیت ارسال پیام
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs font-mono-num text-slate-600 dark:text-slate-300">
                <span>کل مخاطبین: <strong>{toPersianDigits(subscribersStats.total)}</strong></span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  دارای شماره تماس: <strong>{toPersianDigits(subscribersStats.withPhone)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400">
                  بدون شماره: <strong>{toPersianDigits(subscribersStats.withoutPhone)}</strong>
                </span>
                {selectedSubscriberIds.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--rcg-accent)] font-bold">
                      انتخاب‌شده برای ارسال موردی: {toPersianDigits(selectedSubscriberIds.length)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowAddSubscriber((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {showAddSubscriber ? <X className="w-4 h-4 shrink-0" /> : <UserPlus className="w-4 h-4 shrink-0" />}
              <span>{showAddSubscriber ? 'بستن فرم' : 'ثبت دستی مخاطب'}</span>
            </button>

            <button
              type="button"
              onClick={handleSyncSubscribers}
              disabled={syncingSubscribers || !status?.configured}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white px-3.5 py-2 font-semibold hover:opacity-95 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 shrink-0 ${syncingSubscribers ? 'animate-spin' : ''}`} />
              <span>{syncingSubscribers ? 'در حال دریافت...' : 'همگام‌سازی استارت‌کنندگان'}</span>
            </button>
          </div>
        </div>

        {/* Manual Register Form */}
        {showAddSubscriber && (
          <form
            onSubmit={handleAddManualSubscriber}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 text-xs"
          >
            <div>
              <div className="font-bold text-slate-800 dark:text-slate-100">
                ثبت یا بروزرسانی دستی مخاطب ربات بله
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                شناسه گفتگو (Chat ID عددی یا @username) برای ارسال پیام مستقیم در بله الزامی است.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  نام و نام خانوادگی *
                </label>
                <input
                  type="text"
                  required
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="مثال: مهندس رضایی"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  شماره موبایل / تماس
                </label>
                <input
                  dir="ltr"
                  type="tel"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="09123456789"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  شناسه گفتگو (Chat ID) *
                </label>
                <input
                  dir="ltr"
                  type="text"
                  required
                  value={manualChatId}
                  onChange={(e) => setManualChatId(e.target.value)}
                  placeholder="184920312 یا @username"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  یادداشت / دستگاه مدنظر
                </label>
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="نیازمند لبه چسبان ۶ ایستگاه"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {['استعلام CNC روتر', 'استعلام لبه چسبان', 'خریدار فوری'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setManualNotes(preset)}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-500 hover:border-[var(--rcg-accent)]"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddSubscriber(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>انصراف</span>
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--rcg-accent)] text-white px-3.5 py-2 font-semibold hover:bg-[var(--rcg-accent-hover)]"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>ثبت در لیست مخاطبین</span>
              </button>
            </div>
          </form>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0 w-full sm:w-auto">
            <div className="relative flex-1 w-full sm:w-auto min-w-0 sm:min-w-[180px] sm:max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={subscriberSearch}
                onChange={(e) => setSubscriberSearch(e.target.value)}
                placeholder="جستجو بر اساس نام، شماره، یوزرنیم یا Chat ID..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
              />
            </div>

            <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1">
              {(
                [
                  { id: 'all', label: `همه (${toPersianDigits(subscribersStats.total)})` },
                  { id: 'with-phone', label: `دارای شماره (${toPersianDigits(subscribersStats.withPhone)})` },
                  { id: 'without-phone', label: `بدون شماره (${toPersianDigits(subscribersStats.withoutPhone)})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubscriberFilter(tab.id)}
                  className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] font-semibold transition truncate ${
                    subscriberFilter === tab.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {filteredSubscribers.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  allFilteredSelected
                    ? 'border-[var(--rcg-accent)] bg-[var(--rcg-accent)] text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{allFilteredSelected ? 'لغو انتخاب همه' : 'انتخاب همه'}</span>
              </button>
            )}

            {selectedSubscriberIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSendMode('selective');
                  if (activeSection !== 'all') setActiveSection('composer');
                  setTimeout(() => {
                    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    messageTextareaRef.current?.focus();
                  }, 120);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[var(--rcg-accent-hover)]"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>ارسال موردی</span>
                <span className="font-mono-num">({toPersianDigits(selectedSubscriberIds.length)})</span>
              </button>
            )}
          </div>
        </div>

        {/* Subscribers Table */}
        {filteredSubscribers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {baleSubscribers.length === 0
                ? 'هنوز مخاطبی در لیست ربات ثبت نشده است'
                : 'مخاطبی با این فیلتر یافت نشد'}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              کاربران با ارسال <code dir="ltr" className="font-mono">/start</code> به ربات و زدن دکمه «همگام‌سازی استارت‌کنندگان» به صورت خودکار اینجا ثبت می‌شوند، یا می‌توانید با دکمه «ثبت دستی مخاطب / شماره» شماره تماس را مستقیم اضافه کنید.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {/* Mobile & Tablet Compact Directory (< lg) */}
            <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800 text-[13px]">
              {filteredSubscribers.map((sub) => {
                const isChecked = selectedSubscriberIds.includes(sub.id);
                const isEditing = editingSubId === sub.id;
                const isChannel = sub.chatId.startsWith('@') || sub.chatId.startsWith('-');
                const linkedCustomer = sub.linkedCustomerId
                  ? customers.find((c) => c.id === sub.linkedCustomerId)
                  : undefined;
                const displayHandle = sub.username
                  ? `@${sub.username.replace(/^@/, '')}`
                  : sub.chatId;

                return (
                  <div
                    key={sub.id}
                    className={`p-3.5 space-y-2.5 transition ${
                      isChecked ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleSelectSubscriber(sub.id)}
                          aria-label={`انتخاب ${sub.fullName}`}
                          className="rounded border-slate-300 dark:border-slate-600 accent-[var(--rcg-accent)] w-4 h-4 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-slate-900 dark:text-white truncate">
                            {sub.fullName}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[13px] text-slate-600 dark:text-slate-300 tabular-nums">
                            {sub.phone ? (
                              <>
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400"
                                >
                                  <Phone className="w-3.5 h-3.5 shrink-0" />
                                  <span>{sub.phone}</span>
                                </span>
                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                <span dir="ltr" className="text-slate-500 dark:text-slate-400">
                                  {displayHandle}
                                </span>
                              </>
                            ) : (
                              <span dir="ltr" className="font-semibold text-slate-700 dark:text-slate-200">
                                {displayHandle}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTargetSingleFromRow(sub)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--rcg-primary)] text-white px-2.5 py-1.5 text-xs font-bold hover:opacity-95 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          <span>ارسال</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartInlineEdit(sub)}
                          title={sub.phone ? 'ویرایش شماره' : 'ثبت شماره'}
                          aria-label={sub.phone ? 'ویرایش شماره' : 'ثبت شماره'}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!isChannel && !sub.phone && (
                          <button
                            type="button"
                            onClick={() => handleRequestContactInBale(sub)}
                            disabled={requestingContactId === sub.id || !status?.configured}
                            title="درخواست شماره در بله"
                            aria-label="درخواست شماره در بله"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[var(--rcg-accent)] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteSubscriber(sub)}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          aria-label={`حذف ${sub.fullName}`}
                          title="حذف مخاطب"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            dir="ltr"
                            type="tel"
                            value={editingPhoneValue}
                            onChange={(e) => setEditingPhoneValue(e.target.value)}
                            placeholder="09123456789"
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[13px] tabular-nums text-left"
                            autoFocus
                          />
                          <input
                            type="text"
                            value={editingNotesValue}
                            onChange={(e) => setEditingNotesValue(e.target.value)}
                            placeholder="یادداشت کوتاه..."
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[13px]"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveInlineEdit(sub)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 font-bold"
                            >
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span>ذخیره</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSubId(null)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-semibold text-slate-600 dark:text-slate-300"
                            >
                              <X className="w-3.5 h-3.5 shrink-0" />
                              <span>لغو</span>
                            </button>
                          </div>

                          {!linkedCustomer && (
                            <button
                              type="button"
                              onClick={() => handleSaveToCRM(sub)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200"
                            >
                              <UserPlus className="w-3.5 h-3.5 text-[var(--rcg-accent)] shrink-0" />
                              <span>ذخیره در CRM</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Clean Priority Directory Table (>= lg) */}
            <div className="hidden lg:block">
              <table className="w-full text-[13px] text-right border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[13px] font-bold text-slate-600 dark:text-slate-300">
                    <th className="p-3 w-11 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={handleSelectAllFiltered}
                        aria-label="انتخاب همه مخاطبین"
                        className="rounded border-slate-300 dark:border-slate-600 accent-[var(--rcg-accent)] w-4 h-4 cursor-pointer"
                      />
                    </th>
                    <th className="p-3 font-bold">نام مخاطب</th>
                    <th className="p-3 font-bold">شماره تماس</th>
                    <th className="p-3 font-bold">آیدی مخاطب</th>
                    <th className="p-3 font-bold text-left">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSubscribers.map((sub) => {
                    const isChecked = selectedSubscriberIds.includes(sub.id);
                    const isEditing = editingSubId === sub.id;
                    const isChannel = sub.chatId.startsWith('@') || sub.chatId.startsWith('-');
                    const linkedCustomer = sub.linkedCustomerId
                      ? customers.find((c) => c.id === sub.linkedCustomerId)
                      : undefined;
                    const displayHandle = sub.username
                      ? `@${sub.username.replace(/^@/, '')}`
                      : sub.chatId;

                    return (
                      <tr
                        key={sub.id}
                        className={`transition ${
                          isChecked
                            ? 'bg-blue-50/50 dark:bg-blue-950/20'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="p-3 text-center align-middle">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleSelectSubscriber(sub.id)}
                            aria-label={`انتخاب ${sub.fullName}`}
                            className="rounded border-slate-300 dark:border-slate-600 accent-[var(--rcg-accent)] w-4 h-4 cursor-pointer"
                          />
                        </td>

                        <td className="p-3 align-middle max-w-[240px]">
                          <div className="text-[13px] font-bold text-slate-900 dark:text-white truncate">
                            {sub.fullName}
                          </div>
                        </td>

                        <td className="p-3 align-middle tabular-nums">
                          {isEditing ? (
                            <div className="space-y-1.5 max-w-[220px]">
                              <input
                                dir="ltr"
                                type="tel"
                                value={editingPhoneValue}
                                onChange={(e) => setEditingPhoneValue(e.target.value)}
                                placeholder="09123456789"
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[13px] tabular-nums text-left"
                                autoFocus
                              />
                              <input
                                type="text"
                                value={editingNotesValue}
                                onChange={(e) => setEditingNotesValue(e.target.value)}
                                placeholder="یادداشت کوتاه..."
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-[13px]"
                              />
                              <div className="flex items-center gap-1.5 text-xs">
                                <button
                                  type="button"
                                  onClick={() => handleSaveInlineEdit(sub)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 font-bold hover:bg-emerald-700"
                                >
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  <span>ذخیره</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSubId(null)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <X className="w-3.5 h-3.5 shrink-0" />
                                  <span>لغو</span>
                                </button>
                              </div>
                            </div>
                          ) : sub.phone ? (
                            <span
                              dir="ltr"
                              className="inline-flex items-center gap-1.5 text-[13px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400"
                            >
                              <Phone className="w-3.5 h-3.5 shrink-0" />
                              <span>{sub.phone}</span>
                            </span>
                          ) : (
                            <span className="text-[13px] text-slate-400 dark:text-slate-500 font-medium">
                              —
                            </span>
                          )}
                        </td>

                        <td className="p-3 align-middle">
                          <span
                            dir="ltr"
                            className="inline-block text-[13px] font-semibold tabular-nums text-slate-700 dark:text-slate-200 truncate max-w-[180px]"
                          >
                            {displayHandle}
                          </span>
                        </td>

                        <td className="p-3 align-middle">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleTargetSingleFromRow(sub)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--rcg-primary)] text-white px-3 py-1.5 text-xs font-bold hover:opacity-95 whitespace-nowrap"
                            >
                              <Send className="w-3.5 h-3.5 shrink-0" />
                              <span>ارسال</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartInlineEdit(sub)}
                              title={sub.phone ? 'ویرایش شماره تماس' : 'ثبت شماره تماس'}
                              aria-label={sub.phone ? 'ویرایش شماره تماس' : 'ثبت شماره تماس'}
                              className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {!isChannel && !sub.phone && (
                              <button
                                type="button"
                                onClick={() => handleRequestContactInBale(sub)}
                                disabled={requestingContactId === sub.id || !status?.configured}
                                title="درخواست شماره تماس از کاربر در بله"
                                aria-label="درخواست شماره تماس از کاربر در بله"
                                className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-[var(--rcg-accent)] p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                              >
                                <PhoneCall className={`w-3.5 h-3.5 ${requestingContactId === sub.id ? 'animate-pulse' : ''}`} />
                              </button>
                            )}
                            {linkedCustomer ? (
                              <span
                                title={`ثبت‌شده در CRM: ${linkedCustomer.name}`}
                                className="inline-flex items-center justify-center rounded-lg border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 p-1.5"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSaveToCRM(sub)}
                                title="ذخیره در لیست مشتریان CRM"
                                aria-label="ذخیره در لیست مشتریان CRM"
                                className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSubscriber(sub)}
                              className="inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              aria-label={`حذف ${sub.fullName}`}
                              title="حذف مخاطب"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
      )}

      {/* Section 3 (Bottom): Bot Token & Connection Health */}
      {(activeSection === 'all' || activeSection === 'connection') && (
      <div ref={connectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[var(--rcg-accent)]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  مدیریت توکن ربات و شناسه گفتگو
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  توکن به صورت امن روی سرور نگهداری می‌شود و هرگز در مرورگر ذخیره نمی‌شود.
                </p>
              </div>
            </div>

            <div className="text-xs flex items-center gap-2 text-slate-600 dark:text-slate-300">
              {status?.configured ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    توکن فعال ({status.source === 'env' ? 'متغیر سرور' : 'نشست سرور'})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono text-slate-500">
                    {status.tokenMasked}
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    توکن ثبت نشده است
                  </span>
                </>
              )}
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  توکن ربات بله (دریافتی از BotFather@)
                </label>
                <div className="relative">
                  <input
                    dir="ltr"
                    type={showToken ? 'text' : 'password'}
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={
                      status?.configured
                        ? `توکن فعلی (${status.tokenMasked}) — برای تغییر وارد کنید`
                        : '123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxx'
                    }
                    autoComplete="off"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-3 py-2.5 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                    title={showToken ? 'مخفی کردن توکن' : 'نمایش توکن'}
                    aria-label={showToken ? 'مخفی کردن توکن' : 'نمایش توکن'}
                  >
                    {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                  شناسه گفتگوی پیش‌فرض (Chat ID یا @channel)
                </label>
                <div className="flex gap-2">
                  <input
                    dir="ltr"
                    type="text"
                    value={defaultChatIdInput}
                    onChange={(e) => setDefaultChatIdInput(e.target.value)}
                    placeholder="مثال: 184920312 یا @rcg_sales"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                  />
                  <button
                    type="button"
                    onClick={handleDiscoverChats}
                    disabled={loadingChats || !status?.configured}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 shrink-0 whitespace-nowrap"
                    title="یافتن چت‌هایی که اخیراً به ربات پیام داده‌اند"
                  >
                    {loadingChats ? (
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Search className="w-4 h-4 shrink-0" />
                    )}
                    <span>یافتن چت‌ها</span>
                  </button>
                </div>
              </div>
            </div>

            {recentChats.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  گفتگوهای اخیر شناسایی‌شده (کلیک برای انتخاب پیش‌فرض):
                </div>
                <div className="flex flex-wrap gap-2">
                  {recentChats.map((c) => (
                    <button
                      key={c.chatId}
                      type="button"
                      onClick={() => {
                        setDefaultChatIdInput(c.chatId);
                        setSendChatId(c.chatId);
                        addToast(`شناسه «${c.label}» انتخاب شد.`, 'info');
                      }}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs hover:border-[var(--rcg-accent)]"
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-100">{c.label}</span>
                      <span dir="ltr" className="font-mono text-slate-500">
                        {c.chatId}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
                <span>
                  نگهداری دائمی با متغیر <code dir="ltr" className="font-mono font-semibold">BALE_BOT_TOKEN</code>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {status?.source === 'server-memory' && (
                  <button
                    type="button"
                    onClick={handleClearRuntimeToken}
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 px-3 py-2 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>حذف توکن موقت</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white px-4 py-2.5 text-xs font-semibold hover:opacity-95 disabled:opacity-50"
                >
                  {savingConfig ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Save className="w-4 h-4 shrink-0" />
                  )}
                  <span>{savingConfig ? 'در حال بررسی و ذخیره...' : 'ذخیره و بررسی توکن'}</span>
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Connection Test Card */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Bot className="w-5 h-5 text-[var(--rcg-accent)]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  وضعیت و تست اتصال ربات
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  بررسی ارتباط زنده با درگاه <span dir="ltr" className="font-mono">tapi.bale.ai</span>
                </p>
              </div>
            </div>

            {activeBot ? (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-2.5 text-xs">
                <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>اتصال ربات بله برقرار و تایید شده است</span>
                </div>
                <dl className="grid grid-cols-2 gap-y-2 gap-x-3 pt-2 border-t border-emerald-200/70 dark:border-emerald-900/60">
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">نام ربات</dt>
                    <dd className="font-bold text-slate-900 dark:text-white">{activeBot.firstName}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">نام کاربری</dt>
                    <dd dir="ltr" className="font-mono text-right font-semibold text-slate-800 dark:text-slate-200">
                      {activeBot.username ? `@${activeBot.username.replace(/^@/, '')}` : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">شناسه عددی ربات</dt>
                    <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {activeBot.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">زمان پاسخ</dt>
                    <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {testResult?.latencyMs ? `${toPersianDigits(testResult.latencyMs)} ms` : 'تاییدشده'}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : testError ? (
              <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/25 p-4 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{testError}</span>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs text-slate-500 dark:text-slate-400">
                برای اطمینان از صحت توکن و ارتباط سرویس پیام‌رسان، دکمه تست اتصال را بزنید.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 text-xs">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing || !status?.configured}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-3.5 py-2.5 font-semibold disabled:opacity-50"
            >
              <Wifi className={`w-4 h-4 shrink-0 ${testing ? 'animate-spin' : ''}`} />
              <span>{testing ? 'در حال تست اتصال...' : 'تست اتصال ربات'}</span>
            </button>

            {baleBotDeepLink && (
              <a
                href={baleBotDeepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>باز کردن ربات در بله</span>
              </a>
            )}
          </div>
        </section>
      </div>
      )}
    </div>
  );
};
