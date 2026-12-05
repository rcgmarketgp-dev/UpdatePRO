import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  History,
  Layers,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  BaleSendCategory,
  BaleSendHistoryMachineItem,
  BaleSendHistoryRecipientItem,
  BaleSendTargetType,
  Machine,
} from '../../types';
import { toPersianDigits } from '../../utils/jalali';
import {
  BaleStatusResponse,
  getBaleStatus,
  prepareMachineAlbumPhotosBase64,
  sendBaleBulkMessages,
  sendBaleMessage,
  syncBaleSubscribersFromBot,
} from '../../services/baleService';
import { buildUnifiedMachineCaption } from '../../services/shareService';
import { generateMachineAlbumCaption } from '../../services/specLookupService';
import { DriveImage } from '../common/DriveImage';

interface SelectedRecipientTarget {
  key: string;
  chatId: string;
  name: string;
  phone?: string;
  targetType: BaleSendTargetType;
  subscriberId?: string;
}

const PERSIAN_DIGITS_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

function toEnglishDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (d) => PERSIAN_DIGITS_MAP[d] ?? d);
}

function normalizePhoneDigits(phone: string): string {
  const digits = toEnglishDigits(phone).replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

function isLikelyPhoneNumber(raw: string): boolean {
  const cleaned = toEnglishDigits(raw).trim();
  if (cleaned.startsWith('@') || cleaned.startsWith('-')) return false;
  const digits = cleaned.replace(/[\s\-()+]/g, '');
  return (
    /^09[0-9]{9}$/.test(digits) ||
    /^989[0-9]{9}$/.test(digits) ||
    /^9[0-9]{9}$/.test(digits) ||
    (/^0[1-8][0-9]{8,9}$/.test(digits) && digits.length >= 10)
  );
}

function normalizeBaleHandleOrId(raw: string): string {
  const trimmed = toEnglishDigits(raw).trim();
  const bleMatch = trimmed.match(/(?:https?:\/\/)?(?:web\.)?ble\.ir\/([A-Za-z0-9_]{3,80})/i);
  if (bleMatch) return `@${bleMatch[1]}`;
  return trimmed;
}

function isValidChatTarget(val: string): boolean {
  return /^(@[A-Za-z0-9_]{3,80}|-?[0-9]{3,30})$/.test(val.trim());
}

function targetTypeLabel(t: BaleSendTargetType): string {
  switch (t) {
    case 'channel':
      return 'کانال / گروه';
    case 'crm':
      return 'مشتری CRM';
    case 'phone_resolved':
      return 'تطبیق با شماره';
    case 'direct_id':
      return 'شناسه مستقیم';
    default:
      return 'مخاطب ربات';
  }
}

const CAMPAIGN_PRESETS = [
  'معرفی دستگاه جدید',
  'پیشنهاد قیمت و فروش',
  'پیگیری مشتری',
  'انتشار در کانال',
  'کاتالوگ آماده تحویل',
];

export const BaleQuickSendModal: React.FC = () => {
  const {
    baleQuickSendModal,
    closeBaleQuickSend,
    machines,
    customers,
    baleSubscribers,
    fields,
    statuses,
    settings,
    mergeBaleSubscribers,
    upsertBaleSubscriber,
    updateBaleSubscriber,
    addBaleSendHistory,
    setActivePage,
    addToast,
  } = useAppStore();

  const { open, machineIds: initialMachineIds, prefillRecipients, prefillCaption, prefillCategory, prefillCampaignLabel } =
    baleQuickSendModal;

  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);

  const [selectedMachineIds, setSelectedMachineIds] = useState<string[]>([]);
  const [activePreviewMachineId, setActivePreviewMachineId] = useState<string>('');
  const [captionsByMachine, setCaptionsByMachine] = useState<Record<string, string>>({});
  const [albumsByMachine, setAlbumsByMachine] = useState<Record<string, string[]>>({});
  const [loadingAlbumIds, setLoadingAlbumIds] = useState<Record<string, boolean>>({});
  const [generatingAiIds, setGeneratingAiIds] = useState<Record<string, boolean>>({});
  const [addMachineId, setAddMachineId] = useState<string>('');

  const [baleStatus, setBaleStatus] = useState<BaleStatusResponse | null>(null);
  const [syncingSubs, setSyncingSubs] = useState(false);

  const [recipientTab, setRecipientTab] = useState<'subscribers' | 'crm'>('subscribers');
  const [recipientSearch, setRecipientSearch] = useState('');
  const [manualTargetInput, setManualTargetInput] = useState('');
  const [manualLabelInput, setManualLabelInput] = useState('');
  const [pendingPhoneBind, setPendingPhoneBind] = useState<{
    phone: string;
    name: string;
    chatIdInput: string;
  } | null>(null);

  const [selectedRecipients, setSelectedRecipients] = useState<SelectedRecipientTarget[]>([]);
  const [categoryOverride, setCategoryOverride] = useState<BaleSendCategory | 'auto'>('auto');
  const [campaignLabel, setCampaignLabel] = useState('');

  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [sendReport, setSendReport] = useState<{
    historyId: string;
    totalSent: number;
    totalFailed: number;
    items: BaleSendHistoryRecipientItem[];
  } | null>(null);

  const sessionNonceRef = useRef(0);

  const selectedMachines = useMemo(
    () =>
      selectedMachineIds
        .map((id) => activeMachines.find((m) => m.id === id))
        .filter((m): m is Machine => Boolean(m)),
    [selectedMachineIds, activeMachines]
  );

  const activeMachine = useMemo(
    () => selectedMachines.find((m) => m.id === activePreviewMachineId) || selectedMachines[0] || null,
    [selectedMachines, activePreviewMachineId]
  );

  const buildFallbackCaption = (m: Machine): string =>
    buildUnifiedMachineCaption({
      machine: m,
      fields,
      statuses,
      settings,
    });

  const prepareMachineAssets = async (
    m: Machine,
    nonce: number,
    options?: { skipCaptionIfSet?: boolean; explicitCaption?: string; showAiToast?: boolean; runAi?: boolean }
  ) => {
    if (options?.explicitCaption) {
      setCaptionsByMachine((prev) => ({ ...prev, [m.id]: options.explicitCaption! }));
    } else if (!options?.skipCaptionIfSet) {
      setCaptionsByMachine((prev) => ({
        ...prev,
        [m.id]: prev[m.id] || buildFallbackCaption(m),
      }));
    }

    setLoadingAlbumIds((prev) => ({ ...prev, [m.id]: true }));
    const albumPromise = prepareMachineAlbumPhotosBase64(m.photos, 20)
      .then((imgs) => {
        if (sessionNonceRef.current === nonce) {
          setAlbumsByMachine((prev) => ({ ...prev, [m.id]: imgs }));
        }
      })
      .finally(() => {
        if (sessionNonceRef.current === nonce) {
          setLoadingAlbumIds((prev) => ({ ...prev, [m.id]: false }));
        }
      });

    if (options?.runAi && !options?.explicitCaption) {
      setGeneratingAiIds((prev) => ({ ...prev, [m.id]: true }));
      try {
        const statusLabel = statuses.find((s) => s.id === m.statusId)?.label || '';
        const aiRes = await generateMachineAlbumCaption({
          machine: m,
          fields,
          statusLabel,
          settings,
          includePrice: true,
          includeStatus: true,
          includeContact: true,
        });
        if (sessionNonceRef.current === nonce && aiRes.text.trim()) {
          setCaptionsByMachine((prev) => ({ ...prev, [m.id]: aiRes.text.trim() }));
          if (options?.showAiToast) {
            addToast(`کپشن رسمی برای «${m.model}» با هوش مصنوعی بازنویسی شد.`, 'success');
          }
        }
      } catch (err) {
        if (options?.showAiToast) {
          addToast(err instanceof Error ? err.message : 'خطا در تنظیم کپشن با AI', 'warning');
        }
      } finally {
        if (sessionNonceRef.current === nonce) {
          setGeneratingAiIds((prev) => ({ ...prev, [m.id]: false }));
        }
      }
    }

    await albumPromise;
  };

  useEffect(() => {
    if (!open) return;
    const nonce = ++sessionNonceRef.current;

    const validIds = initialMachineIds.filter((id) => activeMachines.some((m) => m.id === id));
    setSelectedMachineIds(validIds);
    setActivePreviewMachineId(validIds[0] || '');
    setCaptionsByMachine({});
    setAlbumsByMachine({});
    setLoadingAlbumIds({});
    setGeneratingAiIds({});
    setSendReport(null);
    setSendProgress(null);
    setPendingPhoneBind(null);
    setManualTargetInput('');
    setManualLabelInput('');
    setCategoryOverride(prefillCategory || 'auto');
    setCampaignLabel(prefillCampaignLabel || '');

    if (prefillRecipients && prefillRecipients.length > 0) {
      setSelectedRecipients(
        prefillRecipients.map((r) => ({
          key: r.chatId,
          chatId: r.chatId,
          name: r.name || r.chatId,
          phone: r.phone,
          targetType: r.targetType,
        }))
      );
    } else {
      setSelectedRecipients([]);
    }

    getBaleStatus()
      .then((s) => {
        if (sessionNonceRef.current === nonce) setBaleStatus(s);
      })
      .catch(() => undefined);

    validIds.forEach((id, idx) => {
      const m = activeMachines.find((x) => x.id === id);
      if (m) {
        void prepareMachineAssets(m, nonce, {
          explicitCaption: idx === 0 ? prefillCaption : undefined,
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMachineIds]);

  const phoneToSubscriberMap = useMemo(() => {
    const map = new Map<string, (typeof baleSubscribers)[number]>();
    baleSubscribers.forEach((sub) => {
      if (sub.phone) {
        const norm = normalizePhoneDigits(sub.phone);
        if (norm.length >= 9) map.set(norm, sub);
      }
    });
    return map;
  }, [baleSubscribers]);

  const filteredSubscribers = useMemo(() => {
    const q = toEnglishDigits(recipientSearch.trim().toLowerCase());
    if (!q) return baleSubscribers;
    return baleSubscribers.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.chatId.toLowerCase().includes(q) ||
        (s.username && s.username.toLowerCase().includes(q)) ||
        (s.phone && toEnglishDigits(s.phone).includes(q))
    );
  }, [baleSubscribers, recipientSearch]);

  const filteredCrmCustomers = useMemo(() => {
    const q = toEnglishDigits(recipientSearch.trim().toLowerCase());
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        toEnglishDigits(c.phone).includes(q)
    );
  }, [customers, recipientSearch]);

  const isTargetSelected = (chatId: string) =>
    selectedRecipients.some((r) => r.chatId === chatId);

  const toggleRecipient = (target: SelectedRecipientTarget) => {
    setSelectedRecipients((prev) =>
      prev.some((r) => r.chatId === target.chatId)
        ? prev.filter((r) => r.chatId !== target.chatId)
        : [...prev, target]
    );
  };

  const handleSelectAllFilteredSubscribers = () => {
    setSelectedRecipients((prev) => {
      const existingMap = new Map(prev.map((x) => [x.chatId, x]));
      filteredSubscribers.forEach((sub) => {
        existingMap.set(sub.chatId, {
          key: sub.chatId,
          chatId: sub.chatId,
          name: sub.fullName,
          phone: sub.phone,
          targetType: sub.chatId.startsWith('@') || sub.chatId.startsWith('-') ? 'channel' : 'subscriber',
          subscriberId: sub.id,
        });
      });
      return Array.from(existingMap.values());
    });
  };

  const handleAddMachineToDispatch = (id: string) => {
    if (!id || selectedMachineIds.includes(id)) return;
    const m = activeMachines.find((x) => x.id === id);
    if (!m) return;
    setSelectedMachineIds((prev) => [...prev, id]);
    setActivePreviewMachineId(id);
    setAddMachineId('');
    void prepareMachineAssets(m, sessionNonceRef.current);
  };

  const handleRemoveMachineFromDispatch = (id: string) => {
    setSelectedMachineIds((prev) => {
      const next = prev.filter((x) => x !== id);
      if (activePreviewMachineId === id) {
        setActivePreviewMachineId(next[0] || '');
      }
      return next;
    });
  };

  const handleSyncSubscribers = async () => {
    setSyncingSubs(true);
    try {
      const res = await syncBaleSubscribersFromBot();
      if (res.subscribers.length === 0) {
        addToast('کاربر جدیدی در صف ربات یافت نشد.', 'info');
        return;
      }
      const merged = mergeBaleSubscribers(res.subscribers);
      addToast(
        `${toPersianDigits(merged.added)} مخاطب جدید همگام‌سازی شد (مجموع ${toPersianDigits(
          merged.total
        )}).`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در همگام‌سازی مخاطبین', 'error');
    } finally {
      setSyncingSubs(false);
    }
  };

  const handleAddManualTargets = () => {
    const raw = manualTargetInput.trim();
    if (!raw) {
      addToast('شماره تماس، آیدی عددی، @نام‌کاربری یا @کانال مقصد را وارد کنید.', 'warning');
      return;
    }

    const tokens = raw
      .split(/[\n,،;]+/)
      .map((t) => normalizeBaleHandleOrId(t))
      .filter(Boolean);

    let addedCount = 0;
    const unresolvedPhones: string[] = [];
    const invalidTokens: string[] = [];

    const nextRecipients = [...selectedRecipients];

    for (const token of tokens) {
      if (isLikelyPhoneNumber(token)) {
        const normPhone = normalizePhoneDigits(token);
        const matchedSub = phoneToSubscriberMap.get(normPhone);
        if (matchedSub) {
          if (!nextRecipients.some((r) => r.chatId === matchedSub.chatId)) {
            nextRecipients.push({
              key: matchedSub.chatId,
              chatId: matchedSub.chatId,
              name: matchedSub.fullName,
              phone: matchedSub.phone || token,
              targetType: 'phone_resolved',
              subscriberId: matchedSub.id,
            });
            addedCount++;
          }
        } else {
          const matchedCustomer = customers.find(
            (c) => normalizePhoneDigits(c.phone) === normPhone
          );
          if (tokens.length === 1) {
            setPendingPhoneBind({
              phone: toEnglishDigits(token),
              name: manualLabelInput.trim() || matchedCustomer?.name || 'مخاطب با شماره',
              chatIdInput: '',
            });
          } else {
            unresolvedPhones.push(token);
          }
        }
        continue;
      }

      if (isValidChatTarget(token)) {
        const isChan = token.startsWith('@') || token.startsWith('-');
        const matchedSub = baleSubscribers.find(
          (s) =>
            s.chatId.toLowerCase() === token.toLowerCase() ||
            (s.username && `@${s.username.replace(/^@/, '').toLowerCase()}` === token.toLowerCase())
        );
        const finalChatId = matchedSub?.chatId || token;
        if (!nextRecipients.some((r) => r.chatId === finalChatId)) {
          nextRecipients.push({
            key: finalChatId,
            chatId: finalChatId,
            name: manualLabelInput.trim() || matchedSub?.fullName || token,
            phone: matchedSub?.phone,
            targetType: isChan ? 'channel' : matchedSub ? 'subscriber' : 'direct_id',
            subscriberId: matchedSub?.id,
          });
          addedCount++;
        }
      } else {
        invalidTokens.push(token);
      }
    }

    if (addedCount > 0) {
      setSelectedRecipients(nextRecipients);
      if (unresolvedPhones.length === 0 && invalidTokens.length === 0 && !pendingPhoneBind) {
        setManualTargetInput('');
        setManualLabelInput('');
      }
      addToast(`${toPersianDigits(addedCount)} مقصد به لیست ارسال اضافه شد.`, 'success');
    }

    if (unresolvedPhones.length > 0) {
      addToast(
        `شماره(های) ${unresolvedPhones.join('، ')} هنوز با یک شناسه بله مرتبط نشده‌اند.`,
        'warning'
      );
    }
    if (invalidTokens.length > 0) {
      addToast(
        `مقدار «${invalidTokens[0]}» معتبر نیست. از شماره موبایل، Chat ID عددی یا @username/@channel استفاده کنید.`,
        'warning'
      );
    }
  };

  const handleConfirmPhoneBind = () => {
    if (!pendingPhoneBind) return;
    const chatId = normalizeBaleHandleOrId(pendingPhoneBind.chatIdInput);
    if (!isValidChatTarget(chatId)) {
      addToast('شناسه بله معتبر (عدد Chat ID یا @username) وارد کنید.', 'warning');
      return;
    }
    const cleanName = pendingPhoneBind.name.trim() || chatId;
    const sub = upsertBaleSubscriber({
      firstName: cleanName.split(/\s+/)[0] || cleanName,
      fullName: cleanName,
      chatId,
      phone: pendingPhoneBind.phone,
      hasStartedBot: true,
    });
    toggleRecipient({
      key: sub.chatId,
      chatId: sub.chatId,
      name: sub.fullName,
      phone: sub.phone,
      targetType: 'phone_resolved',
      subscriberId: sub.id,
    });
    setPendingPhoneBind(null);
    setManualTargetInput('');
    setManualLabelInput('');
    addToast(`شماره ${sub.phone} به شناسه بله متصل و به گیرندگان اضافه شد.`, 'success');
  };

  const inferredCategory: BaleSendCategory = useMemo(() => {
    if (categoryOverride !== 'auto') return categoryOverride;
    if (selectedRecipients.length > 1 || selectedMachines.length > 1) {
      return 'bulk_contacts';
    }
    const only = selectedRecipients[0];
    if (only?.targetType === 'channel') return 'channel_group';
    if (only?.targetType === 'direct_id' || only?.targetType === 'phone_resolved') {
      return 'direct_id';
    }
    return 'single_contact';
  }, [categoryOverride, selectedRecipients, selectedMachines.length]);

  const handleSendAll = async () => {
    if (!baleStatus?.configured) {
      addToast('ابتدا توکن ربات بله را در صفحه اتصالات بله تنظیم کنید.', 'warning');
      return;
    }
    if (selectedMachines.length === 0) {
      addToast('حداقل یک دستگاه برای ارسال انتخاب کنید.', 'warning');
      return;
    }
    if (selectedRecipients.length === 0) {
      addToast('حداقل یک مخاطب، شماره، آیدی شخص یا کانال مقصد انتخاب کنید.', 'warning');
      return;
    }

    const isAnyAlbumBusy = selectedMachines.some((m) => loadingAlbumIds[m.id]);
    if (isAnyAlbumBusy) {
      addToast('لطفاً چند لحظه صبر کنید تا تصاویر آلبوم آماده شوند.', 'info');
      return;
    }

    setSending(true);
    setSendReport(null);

    const perRecipientResultsMap = new Map<string, BaleSendHistoryRecipientItem>();
    selectedRecipients.forEach((r) => {
      perRecipientResultsMap.set(r.chatId, {
        chatId: r.chatId,
        name: r.name,
        phone: r.phone,
        targetType: r.targetType,
        ok: false,
      });
    });

    let totalSuccessDeliveries = 0;
    let totalFailedDeliveries = 0;
    let maxPhotosSent = 0;
    const machineSnapshots: BaleSendHistoryMachineItem[] = [];

    try {
      for (let mIdx = 0; mIdx < selectedMachines.length; mIdx++) {
        const machine = selectedMachines[mIdx];
        const caption = (captionsByMachine[machine.id] || buildFallbackCaption(machine)).trim();
        const photos = albumsByMachine[machine.id] || [];
        maxPhotosSent = Math.max(maxPhotosSent, photos.length);

        machineSnapshots.push({
          machineId: machine.id,
          model: machine.model,
          brand: machine.brand,
          machineType: machine.machineType,
          photoCount: photos.length > 0 ? photos.length : machine.photos.length,
        });

        setSendProgress({
          current: mIdx + 1,
          total: selectedMachines.length,
          label: `ارسال «${machine.model}» (${toPersianDigits(photos.length)} تصویر) به ${toPersianDigits(
            selectedRecipients.length
          )} مقصد...`,
        });

        if (selectedRecipients.length === 1) {
          const rec = selectedRecipients[0];
          const personalized = caption
            .replace(/\{\{name\}\}/g, rec.name || 'مشتری گرامی')
            .replace(/\{\{phone\}\}/g, rec.phone || '');
          try {
            const res = await sendBaleMessage({
              chatId: rec.chatId,
              text: personalized,
              photoBase64: photos[0],
              photosBase64: photos.length > 0 ? photos : undefined,
            });
            totalSuccessDeliveries++;
            perRecipientResultsMap.set(rec.chatId, {
              chatId: rec.chatId,
              name: rec.name,
              phone: rec.phone,
              targetType: rec.targetType,
              ok: true,
              messageId: res.messageId,
              albumSent: res.albumSent,
            });
            if (rec.subscriberId) {
              updateBaleSubscriber(rec.subscriberId, { lastMessageAt: res.sentAt || new Date().toISOString() });
            }
          } catch (err) {
            totalFailedDeliveries++;
            perRecipientResultsMap.set(rec.chatId, {
              chatId: rec.chatId,
              name: rec.name,
              phone: rec.phone,
              targetType: rec.targetType,
              ok: false,
              error: err instanceof Error ? err.message : 'خطا در ارسال',
            });
          }
        } else {
          try {
            const bulkRes = await sendBaleBulkMessages({
              recipients: selectedRecipients.map((r) => ({
                chatId: r.chatId,
                name: r.name,
                phone: r.phone || '',
              })),
              text: caption,
              photoBase64: photos[0],
              photosBase64: photos.length > 0 ? photos : undefined,
            });
            totalSuccessDeliveries += bulkRes.sentCount;
            totalFailedDeliveries += bulkRes.failedCount;
            const sentAtIso = bulkRes.sentAt || new Date().toISOString();
            bulkRes.results.forEach((item) => {
              const orig = selectedRecipients.find((r) => r.chatId === item.chatId);
              if (item.ok && orig?.subscriberId) {
                updateBaleSubscriber(orig.subscriberId, { lastMessageAt: sentAtIso });
              }
              perRecipientResultsMap.set(item.chatId, {
                chatId: item.chatId,
                name: item.name || orig?.name || item.chatId,
                phone: orig?.phone,
                targetType: orig?.targetType || 'subscriber',
                ok: item.ok,
                messageId: item.messageId,
                albumSent: item.albumSent,
                error: item.error,
              });
            });
          } catch (err) {
            totalFailedDeliveries += selectedRecipients.length;
            const errMsg = err instanceof Error ? err.message : 'خطا در ارسال گروهی';
            selectedRecipients.forEach((rec) => {
              perRecipientResultsMap.set(rec.chatId, {
                chatId: rec.chatId,
                name: rec.name,
                phone: rec.phone,
                targetType: rec.targetType,
                ok: false,
                error: errMsg,
              });
            });
          }
        }
      }

      const recipientItems = Array.from(perRecipientResultsMap.values());
      const okRecCount = recipientItems.filter((r) => r.ok).length;
      const failRecCount = recipientItems.filter((r) => !r.ok).length;
      const overallStatus: 'success' | 'partial' | 'failed' =
        failRecCount === 0 && totalFailedDeliveries === 0
          ? 'success'
          : okRecCount > 0 || totalSuccessDeliveries > 0
          ? 'partial'
          : 'failed';

      const firstCaption =
        (activeMachine ? captionsByMachine[activeMachine.id] : '') ||
        captionsByMachine[selectedMachines[0]?.id] ||
        '';

      const historyEntry = addBaleSendHistory({
        category: inferredCategory,
        campaignLabel: campaignLabel.trim() || undefined,
        machines: machineSnapshots,
        recipients: recipientItems,
        captionPreview: firstCaption.slice(0, 1500),
        totalSent: totalSuccessDeliveries,
        totalFailed: totalFailedDeliveries,
        totalPhotos: maxPhotosSent,
        status: overallStatus,
        source: 'machines_list',
      });

      setSendReport({
        historyId: historyEntry.id,
        totalSent: totalSuccessDeliveries,
        totalFailed: totalFailedDeliveries,
        items: recipientItems,
      });

      if (overallStatus === 'success') {
        addToast(
          `ارسال یکپارچه با موفقیت برای ${toPersianDigits(selectedRecipients.length)} مخاطب انجام شد و در تاریخچه ثبت گردید.`,
          'success'
        );
      } else if (overallStatus === 'partial') {
        addToast(
          `ارسال کامل شد (${toPersianDigits(okRecCount)} موفق، ${toPersianDigits(failRecCount)} ناموفق).`,
          'warning'
        );
      } else {
        addToast('ارسال با خطا مواجه شد؛ جزئیات در گزارش نمایش داده شده است.', 'error');
      }
    } finally {
      setSending(false);
      setSendProgress(null);
    }
  };

  if (!open) return null;

  const availableMachinesToAdd = activeMachines.filter((m) => !selectedMachineIds.includes(m.id));
  const activePhotos = activeMachine ? albumsByMachine[activeMachine.id] || [] : [];
  const isAlbumLoading = activeMachine ? Boolean(loadingAlbumIds[activeMachine.id]) : false;
  const isAiRunning = activeMachine ? Boolean(generatingAiIds[activeMachine.id]) : false;
  const activeCaption = activeMachine ? captionsByMachine[activeMachine.id] ?? '' : '';

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4">
      <div className="w-full max-w-6xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[94vh] overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--rcg-primary)] text-white flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                ارسال مستقیم کارت دستگاه در بله ({toPersianDigits(selectedMachines.length)} دستگاه)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ارسال آلبوم کامل تصاویر و کپشن یکپارچه و رسمی به مخاطب، شماره، @آیدی شخص، کانال یا چند مخاطب یکجا
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!baleStatus?.configured && (
              <button
                type="button"
                onClick={() => {
                  closeBaleQuickSend();
                  setActivePage('bale-settings');
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>تنظیم توکن ربات</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                closeBaleQuickSend();
                setActivePage('history');
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
              <span>تاریخچه ارسال‌ها</span>
            </button>
            <button
              type="button"
              onClick={closeBaleQuickSend}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="بستن پنجره ارسال"
              aria-label="بستن پنجره ارسال"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body 2-column Split */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Column 1: Selected Machine Cards & Album Caption */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                <Cpu className="w-4 h-4 text-[var(--rcg-accent)]" />
                <span>کارت‌های دستگاه انتخاب‌شده ({toPersianDigits(selectedMachines.length)})</span>
              </div>
              {availableMachinesToAdd.length > 0 && (
                <select
                  value={addMachineId}
                  onChange={(e) => handleAddMachineToDispatch(e.target.value)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs max-w-[200px]"
                  aria-label="افزودن دستگاه دیگر"
                >
                  <option value="">+ افزودن دستگاه دیگر...</option>
                  {availableMachinesToAdd.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.model} ({m.brand || m.machineType})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {selectedMachines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500">
                هیچ دستگاهی انتخاب نشده است. از منوی بالا یک دستگاه اضافه کنید.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pl-1">
                {selectedMachines.map((m) => {
                  const cover = m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0];
                  const isActive = activeMachine?.id === m.id;
                  const albCount = albumsByMachine[m.id]?.length ?? m.photos.length;
                  return (
                    <div
                      key={m.id}
                      onClick={() => setActivePreviewMachineId(m.id)}
                      className={`rounded-xl border p-2.5 flex items-center gap-2.5 cursor-pointer transition-colors ${
                        isActive
                          ? 'border-[var(--rcg-accent)] bg-blue-50/40 dark:bg-blue-950/25'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="w-12 h-10 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                        <DriveImage
                          src={cover?.url}
                          thumbnailUrl={cover?.thumbnailUrl}
                          driveFileId={cover?.driveFileId}
                          alt={m.model}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="font-bold text-slate-900 dark:text-white truncate">{m.model}</div>
                        <div className="text-[11px] text-slate-500 truncate font-mono-num">
                          {m.brand || m.machineType} · {toPersianDigits(albCount)} عکس
                        </div>
                      </div>
                      {selectedMachines.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveMachineFromDispatch(m.id);
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600"
                          aria-label={`حذف ${m.model}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Active Machine Album Strip & AI Caption */}
            {activeMachine && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <Layers className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
                    <span>آلبوم «{activeMachine.model}»</span>
                    <span className="text-slate-400 font-normal font-mono-num">
                      {isAlbumLoading
                        ? '(در حال آماده‌سازی...)'
                        : `(${toPersianDigits(activePhotos.length)} تصویر آماده ارسال)`}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCaptionsByMachine((prev) => ({
                          ...prev,
                          [activeMachine.id]: buildFallbackCaption(activeMachine),
                        }))
                      }
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <span>کپشن رسمی پیش‌فرض</span>
                    </button>
                    <button
                      type="button"
                      disabled={isAiRunning}
                      onClick={() =>
                        void prepareMachineAssets(activeMachine, sessionNonceRef.current, {
                          skipCaptionIfSet: true,
                          runAi: true,
                          showAiToast: true,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300/70 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${isAiRunning ? 'animate-spin' : ''}`} />
                      <span>{isAiRunning ? 'در حال تنظیم...' : 'تنظیم کپشن با AI'}</span>
                    </button>
                  </div>
                </div>

                {activePhotos.some((src) => Boolean(src?.trim())) && (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {activePhotos.map((src, idx) => {
                      const cleanSrc = src?.trim();
                      if (!cleanSrc) return null;
                      return (
                        <div
                          key={`${activeMachine.id}_qalb_${idx}`}
                          className="relative w-12 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700"
                        >
                          <img
                            src={cleanSrc}
                            alt={`تصویر ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setAlbumsByMachine((prev) => ({
                                ...prev,
                                [activeMachine.id]: (prev[activeMachine.id] || []).filter(
                                  (_, i) => i !== idx
                                ),
                              }))
                            }
                            aria-label="حذف عکس از آلبوم"
                            className="absolute top-0.5 left-0.5 w-4 h-4 rounded bg-black/70 text-white flex items-center justify-center hover:bg-rose-600"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                    <span>متن / کپشن ارسالی همراه آلبوم (پشتیبانی از {'{{name}}'})</span>
                    <span className="font-mono-num">{toPersianDigits(activeCaption.length)} کاراکتر</span>
                  </div>
                  <textarea
                    rows={6}
                    value={activeCaption}
                    onChange={(e) =>
                      setCaptionsByMachine((prev) => ({
                        ...prev,
                        [activeMachine.id]: e.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                  />
                </div>
              </div>
            )}

            {/* Category & Campaign Tag for History */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-100">
                دسته‌بندی ثبت در تاریخچه ارسال‌ها
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">دسته ارسال</label>
                  <select
                    value={categoryOverride}
                    onChange={(e) => setCategoryOverride(e.target.value as BaleSendCategory | 'auto')}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="auto">تشخیص خودکار ({inferredCategory === 'bulk_contacts' ? 'ارسال یکجا' : inferredCategory === 'channel_group' ? 'کانال و گروه' : inferredCategory === 'direct_id' ? 'شناسه/شماره مستقیم' : 'ارسال تکی'})</option>
                    <option value="single_contact">ارسال تکی به مخاطب</option>
                    <option value="bulk_contacts">ارسال یکجا (چند مخاطب)</option>
                    <option value="channel_group">انتشار در کانال / گروه</option>
                    <option value="direct_id">ارسال با شناسه / شماره مستقیم</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">برچسب موضوعی (اختیاری)</label>
                  <input
                    type="text"
                    value={campaignLabel}
                    onChange={(e) => setCampaignLabel(e.target.value)}
                    list="rcg-campaign-presets"
                    placeholder="مثلاً: معرفی دستگاه جدید"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <datalist id="rcg-campaign-presets">
                    {CAMPAIGN_PRESETS.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>
          </div>

          {/* Column 2: Recipients (Single, Phone, ID, @channel, or Multi-select Batch) */}
          <div className="lg:col-span-6 space-y-4">
            {/* Manual Direct Input (Phone / ID / @username / @channel / ble.ir link) */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-800 dark:text-slate-100">
                  افزودن شماره تماس، شناسه عددی، @آیدی شخص یا @کانال
                </div>
                <button
                  type="button"
                  onClick={handleSyncSubscribers}
                  disabled={syncingSubs || !baleStatus?.configured}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[var(--rcg-accent)] ${syncingSubs ? 'animate-spin' : ''}`} />
                  <span>{syncingSubs ? 'در حال بروزرسانی...' : 'همگام‌سازی مخاطبین'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  dir="ltr"
                  type="text"
                  value={manualTargetInput}
                  onChange={(e) => setManualTargetInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddManualTargets();
                    }
                  }}
                  placeholder="09123456789 یا @channel یا 184920312 (چند مورد با ویرگول)"
                  className="sm:col-span-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                />
                <input
                  type="text"
                  value={manualLabelInput}
                  onChange={(e) => setManualLabelInput(e.target.value)}
                  placeholder="نام نمایشی (اختیاری)"
                  className="sm:col-span-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddManualTargets}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-xl bg-[var(--rcg-accent)] text-white px-3 py-2 text-xs font-bold hover:opacity-95 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن به لیست</span>
                </button>
              </div>

              {pendingPhoneBind && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2">
                  <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                    شماره <span dir="ltr" className="font-mono">{pendingPhoneBind.phone}</span> هنوز در لیست کاربران استارت‌کننده ربات پیدا نشد. شناسه بله (@username یا Chat ID) این شخص را برای ذخیره و ارسال وارد کنید:
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={pendingPhoneBind.name}
                      onChange={(e) =>
                        setPendingPhoneBind((p) => (p ? { ...p, name: e.target.value } : p))
                      }
                      placeholder="نام مخاطب"
                      className="rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs flex-1 w-full sm:w-auto min-w-0 sm:min-w-[120px]"
                    />
                    <input
                      dir="ltr"
                      type="text"
                      value={pendingPhoneBind.chatIdInput}
                      onChange={(e) =>
                        setPendingPhoneBind((p) => (p ? { ...p, chatIdInput: e.target.value } : p))
                      }
                      placeholder="Chat ID یا @username"
                      className="rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-left flex-1 w-full sm:w-auto min-w-0 sm:min-w-[140px]"
                    />
                    <button
                      type="button"
                      onClick={handleConfirmPhoneBind}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>اتصال و انتخاب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingPhoneBind(null)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <span>انصراف</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Searchable Multi-Select Recipient Directory */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setRecipientTab('subscribers')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      recipientTab === 'subscribers'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    مخاطبین ربات بله ({toPersianDigits(baleSubscribers.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecipientTab('crm')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      recipientTab === 'crm'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    مشتریان CRM ({toPersianDigits(customers.length)})
                  </button>
                </div>

                {recipientTab === 'subscribers' && filteredSubscribers.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSelectAllFilteredSubscribers}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>انتخاب همه ({toPersianDigits(filteredSubscribers.length)})</span>
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={recipientSearch}
                  onChange={(e) => setRecipientSearch(e.target.value)}
                  placeholder="جستجوی نام، شماره موبایل، @آیدی یا Chat ID..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                />
              </div>

              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl">
                {recipientTab === 'subscribers' ? (
                  filteredSubscribers.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">
                      مخاطبی یافت نشد. از بخش بالا همگام‌سازی کنید یا شناسه/شماره را دستی وارد نمایید.
                    </div>
                  ) : (
                    filteredSubscribers.map((sub) => {
                      const checked = isTargetSelected(sub.chatId);
                      const isChannel = sub.chatId.startsWith('@') || sub.chatId.startsWith('-');
                      const displayHandle = sub.username
                        ? `@${sub.username.replace(/^@/, '')}`
                        : sub.chatId;
                      return (
                        <label
                          key={sub.id}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
                            checked
                              ? 'bg-blue-50/50 dark:bg-blue-950/25'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleRecipient({
                                  key: sub.chatId,
                                  chatId: sub.chatId,
                                  name: sub.fullName,
                                  phone: sub.phone,
                                  targetType: isChannel ? 'channel' : 'subscriber',
                                  subscriberId: sub.id,
                                })
                              }
                              className="w-4 h-4 accent-[var(--rcg-accent)] shrink-0"
                            />
                            <div className="min-w-0 flex-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[13px]">
                              <span className="font-bold text-slate-900 dark:text-white truncate">
                                {sub.fullName}
                              </span>
                              <div className="flex items-center gap-2 tabular-nums shrink-0">
                                {sub.phone ? (
                                  <>
                                    <span dir="ltr" className="font-bold text-emerald-700 dark:text-emerald-400">
                                      {sub.phone}
                                    </span>
                                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                    <span dir="ltr" className="text-slate-500 dark:text-slate-400">
                                      {displayHandle}
                                    </span>
                                  </>
                                ) : (
                                  <span dir="ltr" className="font-semibold text-slate-600 dark:text-slate-300">
                                    {displayHandle}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )
                ) : filteredCrmCustomers.length === 0 ? (
                  <div className="p-6 text-center text-slate-500">مشتری در CRM یافت نشد.</div>
                ) : (
                  filteredCrmCustomers.map((cust) => {
                    const matchedSub =
                      baleSubscribers.find((s) => s.linkedCustomerId === cust.id) ||
                      phoneToSubscriberMap.get(normalizePhoneDigits(cust.phone));
                    const checked = matchedSub ? isTargetSelected(matchedSub.chatId) : false;

                    return (
                      <div
                        key={cust.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                          checked ? 'bg-blue-50/50 dark:bg-blue-950/25' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!matchedSub}
                            checked={checked}
                            onChange={() => {
                              if (!matchedSub) return;
                              toggleRecipient({
                                key: matchedSub.chatId,
                                chatId: matchedSub.chatId,
                                name: cust.name,
                                phone: cust.phone || matchedSub.phone,
                                targetType: 'crm',
                                subscriberId: matchedSub.id,
                              });
                            }}
                            className="w-4 h-4 accent-[var(--rcg-accent)] shrink-0 disabled:opacity-40"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white truncate">
                              {cust.name}
                              {cust.company ? ` (${cust.company})` : ''}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 font-mono-num">
                              <Phone className="w-3 h-3 shrink-0" />
                              <span dir="ltr">{cust.phone}</span>
                              {matchedSub && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span dir="ltr" className="text-emerald-700 dark:text-emerald-400">
                                    ID: {matchedSub.chatId}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {matchedSub ? (
                          <button
                            type="button"
                            onClick={() =>
                              toggleRecipient({
                                key: matchedSub.chatId,
                                chatId: matchedSub.chatId,
                                name: cust.name,
                                phone: cust.phone || matchedSub.phone,
                                targetType: 'crm',
                                subscriberId: matchedSub.id,
                              })
                            }
                            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              checked
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{checked ? 'انتخاب‌شده' : 'انتخاب'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingPhoneBind({
                                phone: toEnglishDigits(cust.phone),
                                name: cust.name,
                                chatIdInput: '',
                              })
                            }
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-300 dark:border-amber-800 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap shrink-0"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>ثبت آیدی بله</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Recipients Queue */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  لیست گیرندگان نهایی ({toPersianDigits(selectedRecipients.length)})
                </span>
                {selectedRecipients.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedRecipients([])}
                    className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>پاک کردن انتخاب‌ها</span>
                  </button>
                )}
              </div>

              {selectedRecipients.length === 0 ? (
                <div className="text-[11px] text-slate-400">
                  یک یا چند مخاطب، شماره تماس، آیدی عددی یا کانال را از بخش بالا اضافه/تیک بزنید.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {selectedRecipients.map((r) => (
                    <span
                      key={r.chatId}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-[11px]"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-100">{r.name}</span>
                      <span className="text-slate-400">· {targetTypeLabel(r.targetType)}</span>
                      <button
                        type="button"
                        onClick={() => toggleRecipient(r)}
                        aria-label={`حذف ${r.name}`}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Dispatch Result Report */}
            {sendReport && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span>نتیجه ارسال و ثبت در تاریخچه</span>
                  <div className="flex items-center gap-3 font-mono-num">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      موفق: {toPersianDigits(sendReport.totalSent)}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      ناموفق: {toPersianDigits(sendReport.totalFailed)}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto">
                  {sendReport.items.map((item) => (
                    <div
                      key={item.chatId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{item.name}</div>
                        {item.error && <div className="text-[10px] text-rose-600 truncate">{item.error}</div>}
                      </div>
                      {item.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer CTA */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-num">
            {sendProgress ? (
              <span className="font-semibold text-[var(--rcg-accent)]">
                ({toPersianDigits(sendProgress.current)}/{toPersianDigits(sendProgress.total)}){' '}
                {sendProgress.label}
              </span>
            ) : (
              <span>
                آماده ارسال {toPersianDigits(selectedMachines.length)} دستگاه برای{' '}
                {toPersianDigits(selectedRecipients.length)} مقصد
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={closeBaleQuickSend}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <span>بستن</span>
            </button>
            <button
              type="button"
              onClick={handleSendAll}
              disabled={
                sending ||
                selectedMachines.length === 0 ||
                selectedRecipients.length === 0 ||
                !baleStatus?.configured
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] hover:opacity-95 text-white px-4 py-2 text-xs font-bold disabled:opacity-50 whitespace-nowrap"
            >
              <Send className={`w-4 h-4 ${sending ? 'animate-pulse' : ''}`} />
              <span>
                {sending
                  ? 'در حال ارسال آلبوم...'
                  : selectedRecipients.length > 1
                  ? `ارسال یکجا به ${toPersianDigits(selectedRecipients.length)} مقصد`
                  : 'ارسال آلبوم در بله'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
