import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  RefreshCw,
  Share2,
  Download,
  Copy,
  Check,
  Image as ImageIcon,
  FileText,
  MessageSquare,
  Link2,
  ExternalLink,
  Layers,
  Send,
  Mail,
  Sparkles,
  Paperclip,
  CheckSquare,
  RotateCcw,
  Power,
  MessageCircle,
  Users,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { DriveImage } from '../common/DriveImage';
import { formatPrice, toPersianDigits } from '../../utils/jalali';
import {
  buildEmailSubject,
  buildEmlEmailFile,
  buildPlainTextShare,
  captureElementToPngDataUrl,
  dataUrlToFile,
  exportElementToPDF,
  machinePhotosToFiles,
  triggerFileDownload,
  triggerMultiFileDownload,
} from '../../services/shareService';
import {
  getBaleStatus,
  prepareMachineAlbumPhotosBase64,
  sendBaleMessage,
} from '../../services/baleService';
import {
  generateMachineAlbumCaption,
  requestAiAssist,
} from '../../services/specLookupService';

export const ShareWizardModal: React.FC<{ onOpenPublicPreview?: (token: string) => void }> = ({
  onOpenPublicPreview,
}) => {
  const {
    shareWizardMachineId,
    setShareWizardMachineId,
    machines,
    fields,
    statuses,
    settings,
    reloadDrivePhotos,
    updateMachine,
    addBaleSendHistory,
    openBaleQuickSend,
    addToast,
  } = useAppStore();

  const machine = machines.find((m) => m.id === shareWizardMachineId);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [includePrice, setIncludePrice] = useState(true);
  const [includeStatus, setIncludeStatus] = useState(true);
  const [includeContact, setIncludeContact] = useState(true);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [format, setFormat] = useState<'bundle' | 'email' | 'poster' | 'pdf' | 'text' | 'link'>('bundle');
  const [includePosterInBundle, setIncludePosterInBundle] = useState(false);
  const [customCaption, setCustomCaption] = useState<string | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [customEmailSubject, setCustomEmailSubject] = useState<string | null>(null);
  const [aiCaptionBusy, setAiCaptionBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [downloadingOutput, setDownloadingOutput] = useState(false);
  const [desktopFallbackReady, setDesktopFallbackReady] = useState(false);
  const [publicEnabled, setPublicEnabled] = useState(false);
  const [publicExpiry, setPublicExpiry] = useState('');
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [baleConfigured, setBaleConfigured] = useState(false);
  const [baleSending, setBaleSending] = useState(false);

  const posterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!machine) return;
    setStep(1);
    setSelectedFields(
      machine.publicShare?.selectedFields ||
        fields.filter((f) => f.visible && f.key !== 'purchasePrice').map((f) => f.key)
    );
    setIncludePrice(machine.publicShare?.includePrice ?? true);
    setIncludeStatus(machine.publicShare?.includeStatus ?? true);
    setIncludeContact(machine.publicShare?.includeContact ?? true);
    setSelectedPhotoIds(
      machine.publicShare?.selectedPhotoIds?.length
        ? machine.publicShare.selectedPhotoIds
        : machine.photos.map((p) => p.id)
    );
    setPublicEnabled(machine.publicShare?.enabled ?? false);
    setPublicExpiry(machine.publicShare?.expiresAt || '');
    setCustomCaption(null);
    setCustomEmailSubject(null);
    setEmailTo('');
    setDesktopFallbackReady(false);
    getBaleStatus()
      .then((res) => setBaleConfigured(res.configured && Boolean(res.defaultChatId)))
      .catch(() => setBaleConfigured(false));
  }, [machine?.id]);

  useEffect(() => {
    if (!machine) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sharingBusy && !baleSending && !emailBusy && !downloadingOutput) {
        setShareWizardMachineId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [machine, sharingBusy, baleSending, emailBusy, downloadingOutput, setShareWizardMachineId]);

  if (!machine) return null;

  const statusLabel = statuses.find((s) => s.id === machine.statusId)?.label || '';
  const selectedPhotos = machine.photos.filter((p) => selectedPhotoIds.includes(p.id));
  const heroPhoto = selectedPhotos[0] || machine.photos[0];
  const shareToken = machine.publicShare?.token || `pub_${machine.id}`;
  const publicUrl = `${window.location.origin}/?share=${shareToken}`;

  const plainText = buildPlainTextShare({
    machine,
    fields,
    selectedFieldKeys: selectedFields,
    statusLabel,
    settings,
    includePrice,
    includeStatus,
    includeContact,
    publicLink: publicEnabled ? publicUrl : undefined,
  });

  const activeMessageText = customCaption ?? plainText;
  const activeEmailSubject = customEmailSubject ?? buildEmailSubject(machine, settings);

  const handleGenerateAiCaption = async (useAlbumSummary = true) => {
    setAiCaptionBusy(true);
    try {
      const res = useAlbumSummary
        ? await generateMachineAlbumCaption({
            machine,
            fields,
            statusLabel,
            settings,
            selectedFieldKeys: selectedFields,
            includePrice,
            includeStatus,
            includeContact,
            publicLink: publicEnabled ? publicUrl : undefined,
            photos: selectedPhotos,
          })
        : await requestAiAssist({
            task: 'sales-caption',
            photos: selectedPhotos.slice(0, 2),
            payload: {
              model: machine.model,
              brand: machine.brand,
              machineType: machine.machineType,
              status: includeStatus ? statusLabel : undefined,
              specs: fields
                .filter((f) => selectedFields.includes(f.key))
                .reduce<Record<string, unknown>>((acc, f) => {
                  if ((f.key === 'purchasePrice' || f.key === 'salePrice') && !includePrice) return acc;
                  const v = machine.specs[f.key];
                  if (v !== undefined && v !== null && v !== '') {
                    acc[f.label] = f.type === 'price' ? formatPrice(Number(v), settings.currency) : v;
                  }
                  return acc;
                }, {}),
              templateHint: settings.shareCaptionTemplate || plainText,
              companyName: settings.companyName,
              contactPhone: includeContact ? settings.contactPhone : '',
              contactAddress: includeContact ? settings.contactAddress : '',
              publicLink: publicEnabled ? publicUrl : undefined,
            },
          });
      setCustomCaption(res.text);
      if (res.subject) setCustomEmailSubject(res.subject);
      addToast('کپشن ۴ تا ۵ مشخصه اصلی با هوش مصنوعی تنظیم شد.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در تولید کپشن هوشمند', 'error');
    } finally {
      setAiCaptionBusy(false);
    }
  };

  const handleDownloadEmlWithPhotos = async () => {
    setEmailBusy(true);
    try {
      const attachedFiles = await buildAttachedPhotoFiles();
      const emlFile = await buildEmlEmailFile({
        to: emailTo,
        subject: activeEmailSubject,
        textBody: activeMessageText,
        attachments: attachedFiles,
        fileName: `RCG-Email-${machine.model.replace(/[^\w.\-آ-ی]/g, '_')}.eml`,
      });
      triggerFileDownload(emlFile);
      addToast(
        `فایل ایمیل آماده (.eml) با ${toPersianDigits(attachedFiles.length)} عکس ضمیمه دانلود شد — با باز کردن آن، ایمیل آماده ارسال است.`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در ساخت فایل ایمیل', 'error');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleOpenMailtoWithPhotos = async () => {
    setEmailBusy(true);
    try {
      const attachedFiles = await buildAttachedPhotoFiles();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeMessageText).catch(() => {});
      }
      if (attachedFiles.length > 0) {
        triggerMultiFileDownload(attachedFiles);
      }
      const mailtoHref = `mailto:${encodeURIComponent(emailTo.trim())}?subject=${encodeURIComponent(
        activeEmailSubject
      )}&body=${encodeURIComponent(activeMessageText)}`;
      const a = document.createElement('a');
      a.href = mailtoHref;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      addToast(
        attachedFiles.length > 0
          ? `پیش‌نویس ایمیل باز شد و ${toPersianDigits(attachedFiles.length)} عکس انتخابی برای ضمیمه دانلود گردید.`
          : 'پیش‌نویس ایمیل با متن و شماره تماس شرکت باز شد.',
        'info'
      );
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSavePublicConfig = async (enabledVal: boolean) => {
    setPublicEnabled(enabledVal);
    await updateMachine(machine.id, {
      publicShare: {
        enabled: enabledVal,
        token: shareToken,
        expiresAt: publicExpiry || undefined,
        selectedFields,
        includePrice,
        includeStatus,
        includeContact,
        selectedPhotoIds,
      },
    });
  };

  const handleLiveReloadDrive = async () => {
    setLoadingDrive(true);
    try {
      await reloadDrivePhotos(machine.id);
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleCopyText = async (txt: string) => {
    await navigator.clipboard.writeText(txt);
    setCopied(true);
    addToast('در حافظه کپی شد.', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const buildAttachedPhotoFiles = async (): Promise<File[]> => {
    const files: File[] = [];
    if (
      (format === 'poster' || format === 'pdf' || (format === 'bundle' && includePosterInBundle)) &&
      posterRef.current
    ) {
      const pngUrl = await captureElementToPngDataUrl(posterRef.current);
      files.push(dataUrlToFile(pngUrl, `RCG-Catalog-${machine.model}.png`));
    }
    if (selectedPhotos.length > 0 && format !== 'text' && format !== 'link') {
      const photoFiles = await machinePhotosToFiles(selectedPhotos);
      files.push(...photoFiles);
    }
    return files;
  };

  const handleDownloadOutput = async () => {
    setDownloadingOutput(true);
    try {
      if (format === 'pdf' && posterRef.current) {
        await exportElementToPDF(posterRef.current, `RCG-Catalog-${machine.model}.pdf`);
        addToast('کاتالوگ PDF دانلود شد.', 'success');
      } else if (format === 'poster' && posterRef.current) {
        const pngUrl = await captureElementToPngDataUrl(posterRef.current);
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `RCG-Poster-${machine.model}.png`;
        a.click();
        addToast('پوستر تصویری RCG دانلود شد.', 'success');
      } else {
        const files = await buildAttachedPhotoFiles();
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(activeMessageText).catch(() => {});
        }
        if (files.length > 0) {
          triggerMultiFileDownload(files);
          addToast(
            `${toPersianDigits(files.length)} عکس دانلود و متن پیام در حافظه کپی شد.`,
            'success'
          );
        } else {
          addToast('متن معرفی و مشخصات در حافظه کپی شد.', 'success');
        }
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در تولید خروجی کاتالوگ', 'error');
    } finally {
      setDownloadingOutput(false);
    }
  };

  const handleWebShare = async () => {
    setSharingBusy(true);
    try {
      const attachedFiles = await buildAttachedPhotoFiles();

      // Always keep caption ready in clipboard in case a target app strips text with multi-image shares
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeMessageText).catch(() => {});
      }

      const canShareFiles =
        attachedFiles.length > 0 &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: attachedFiles });

      if (typeof navigator.share === 'function' && canShareFiles) {
        await navigator.share({
          title: machine.model,
          text: activeMessageText,
          files: attachedFiles,
        });
        addToast(
          `پیام یکپارچه به همراه ${toPersianDigits(attachedFiles.length)} عکس به اشتراک گذاشته شد.`,
          'success'
        );
        return;
      }

      if (typeof navigator.share === 'function' && attachedFiles.length === 0) {
        await navigator.share({
          title: machine.model,
          text: activeMessageText,
          url: publicEnabled ? publicUrl : undefined,
        });
        return;
      }

      // Desktop / iframe fallback where Web Share multi-file is unavailable
      setDesktopFallbackReady(true);
      if (attachedFiles.length > 0) {
        triggerMultiFileDownload(attachedFiles);
        addToast(
          `متن مشخصات کپی شد و ${toPersianDigits(attachedFiles.length)} عکس ضمیمه برای ارسال یکپارچه دانلود گردید.`,
          'info'
        );
      } else {
        addToast('متن معرفی و مشخصات در حافظه کپی شد.', 'info');
      }
    } catch (err) {
      // Ignore user-cancelled share dialog, otherwise fall back cleanly
      if (err instanceof Error && err.name === 'AbortError') return;
      setDesktopFallbackReady(true);
      await navigator.clipboard?.writeText(activeMessageText).catch(() => {});
      addToast('متن معرفی کپی شد؛ برای ارسال در دسکتاپ از دکمه‌های زیر استفاده کنید.', 'info');
    } finally {
      setSharingBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header & 4-Step Visual Stepper */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              ارسال و اشتراک‌گذاری دستگاه — {machine.model}
            </h2>
            <button
              type="button"
              disabled={sharingBusy || baleSending || emailBusy || downloadingOutput}
              onClick={() => setShareWizardMachineId(null)}
              title="بستن"
              aria-label="بستن"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { n: 1, t: 'انتخاب مشخصات' },
              { n: 2, t: 'انتخاب تصاویر' },
              { n: 3, t: 'انتخاب قالب' },
              { n: 4, t: 'پیش‌نمایش و ارسال' },
            ].map((s) => {
              const isActive = step === s.n;
              const isCompleted = step > s.n;
              return (
                <button
                  key={s.n}
                  type="button"
                  onClick={() => setStep(s.n as 1 | 2 | 3 | 4)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-right text-xs transition-colors ${
                    isActive
                      ? 'border-[var(--rcg-accent)] bg-blue-50/70 dark:bg-blue-950/30 text-[var(--rcg-accent)] font-bold'
                      : isCompleted
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold font-mono-num flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'bg-[var(--rcg-accent)] text-white'
                        : isCompleted
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isCompleted ? <Check className="w-3 h-3" /> : toPersianDigits(s.n)}
                  </span>
                  <span className="truncate">{s.t}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePrice}
                    onChange={(e) => setIncludePrice(e.target.checked)}
                    className="accent-[var(--rcg-accent)]"
                  />
                  نمایش قیمت فروش
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeStatus}
                    onChange={(e) => setIncludeStatus(e.target.checked)}
                    className="accent-[var(--rcg-accent)]"
                  />
                  نمایش وضعیت دستگاه
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeContact}
                    onChange={(e) => setIncludeContact(e.target.checked)}
                    className="accent-[var(--rcg-accent)]"
                  />
                  درج اطلاعات تماس {settings.companyName}
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {fields
                  .filter((f) => f.key !== 'purchasePrice')
                  .map((f) => {
                    const checked = selectedFields.includes(f.key);
                    return (
                      <label
                        key={f.id}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${
                          checked
                            ? 'border-[var(--rcg-accent)] bg-blue-50/50 dark:bg-blue-950/30 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedFields((prev) =>
                              checked ? prev.filter((x) => x !== f.key) : [...prev, f.key]
                            )
                          }
                          className="accent-[var(--rcg-accent)]"
                        />
                        <span className="truncate">{f.label}</span>
                      </label>
                    );
                  })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedPhotoIds(machine.photos.map((p) => p.id))}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
                    <span>انتخاب همه تصاویر</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPhotoIds(
                        machine.photos.filter((p) => p.category === 'after').map((p) => p.id)
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap"
                  >
                    فقط بعد از اورهال
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPhotoIds(
                        machine.photos.filter((p) => p.category === 'before').map((p) => p.id)
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold whitespace-nowrap"
                  >
                    فقط قبل از اورهال
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPhotoIds([])}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>پاک کردن انتخاب</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={loadingDrive}
                  onClick={handleLiveReloadDrive}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[var(--rcg-accent)] ${loadingDrive ? 'animate-spin' : ''}`} />
                  <span>{loadingDrive ? 'در حال دریافت...' : 'بروزرسانی از درایو'}</span>
                </button>
              </div>

              {machine.photos.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  تصویری برای این دستگاه ثبت نشده است.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {machine.photos.map((p) => {
                    const selected = selectedPhotoIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setSelectedPhotoIds((prev) =>
                            selected ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                          )
                        }
                        className={`relative rounded-xl overflow-hidden aspect-[4/3] border-2 transition-all ${
                          selected ? 'border-[var(--rcg-accent)] ring-2 ring-[var(--rcg-accent)]/30' : 'border-transparent opacity-60'
                        }`}
                      >
                        <DriveImage
                          src={p.url}
                          thumbnailUrl={p.thumbnailUrl}
                          driveFileId={p.driveFileId}
                          alt={p.name}
                        />
                        <span className="absolute bottom-1.5 right-1.5 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                          {p.category === 'before' ? 'قبل' : p.category === 'after' ? 'بعد' : 'سایر'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    id: 'bundle',
                    title: 'پیام یکپارچه (متن قالب‌بندی‌شده + همه عکس‌ها)',
                    desc: 'ارسال هم‌زمان متن معرفی طبق قالب و شماره تماس شرکت به همراه تمام عکس‌های انتخاب‌شده',
                    icon: Layers,
                  },
                  {
                    id: 'email',
                    title: 'ارسال خودکار ایمیل با عکس‌های ضمیمه',
                    desc: 'ایجاد پیش‌نویس ایمیل آماده (.eml و mailto) همراه با عکس‌های انتخابی، قالب متن و تلفن شرکت',
                    icon: Mail,
                  },
                  {
                    id: 'poster',
                    title: 'کارت تصویری / پوستر RCG + عکس‌ها',
                    desc: 'پوستر سرمه‌ای RCG به همراه عکس‌های انتخابی و متن مشخصات',
                    icon: ImageIcon,
                  },
                  {
                    id: 'pdf',
                    title: 'کاتالوگ رسمی PDF',
                    desc: 'برگه مشخصات چاپی با جدول کامل فنی و لوگوی شرکت',
                    icon: FileText,
                  },
                  {
                    id: 'text',
                    title: 'فقط پیام متنی آماده',
                    desc: 'متن مرتب با قالب تعیین‌شده و شماره تماس شرکت برای واتساپ و تلگرام',
                    icon: MessageSquare,
                  },
                  {
                    id: 'link',
                    title: 'لینک صفحه عمومی دستگاه',
                    desc: 'صفحه وب اختصاصی فقط‌خواندنی با امکان تنظیم تاریخ انقضا',
                    icon: Link2,
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFormat(opt.id as typeof format)}
                      className={`p-4 rounded-2xl border text-right transition-colors flex items-start gap-3 ${
                        format === opt.id
                          ? 'border-[var(--rcg-accent)] bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-[#0B1F4B] text-white flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">{opt.title}</div>
                        <div className="mt-1 text-xs text-slate-500 leading-relaxed">{opt.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publicEnabled}
                    onChange={(e) => handleSavePublicConfig(e.target.checked)}
                    className="accent-[var(--rcg-accent)] w-4 h-4"
                  />
                  فعال‌سازی لینک عمومی اشتراک‌گذاری
                </label>
                <div className="flex items-center gap-2">
                  <span>تاریخ انقضا (اختیاری):</span>
                  <input
                    type="date"
                    value={publicExpiry}
                    onChange={(e) => {
                      setPublicExpiry(e.target.value);
                      if (publicEnabled) handleSavePublicConfig(true);
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 font-mono-num"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              {(format === 'bundle' || format === 'email') && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {format === 'email'
                          ? `ارسال خودکار ایمیل با ${toPersianDigits(selectedPhotos.length)} عکس ضمیمه`
                          : `پیش‌نمایش پیام یکپارچه (${toPersianDigits(selectedPhotos.length + (includePosterInBundle ? 1 : 0))} عکس ضمیمه + متن معرفی)`}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        متن به صورت خودکار بر اساس قالب تنظیمات و شماره تماس شرکت ({settings.contactPhone}) پر شده و عکس‌های انتخابی ضمیمه می‌شوند.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={aiCaptionBusy}
                        onClick={() => {
                          void handleGenerateAiCaption(true);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800 px-3 py-1.5 text-xs font-semibold hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${aiCaptionBusy ? 'animate-spin' : ''}`} />
                        <span>{aiCaptionBusy ? 'در حال نگارش...' : 'تنظیم کپشن آلبوم با AI'}</span>
                      </button>
                      {format === 'bundle' && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer text-slate-700 dark:text-slate-200">
                          <input
                            type="checkbox"
                            checked={includePosterInBundle}
                            onChange={(e) => setIncludePosterInBundle(e.target.checked)}
                            className="accent-[var(--rcg-accent)] rounded"
                          />
                          <span>افزودن پوستر RCG</span>
                        </label>
                      )}
                    </div>
                  </div>

                  {format === 'email' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          ایمیل گیرنده (اختیاری):
                        </label>
                        <input
                          dir="ltr"
                          type="email"
                          value={emailTo}
                          onChange={(e) => setEmailTo(e.target.value)}
                          placeholder="customer@example.com"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-left"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          موضوع ایمیل (Subject):
                        </label>
                        <input
                          type="text"
                          value={activeEmailSubject}
                          onChange={(e) => setCustomEmailSubject(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {/* Attached photos gallery strip */}
                  <div>
                    <div className="text-[11px] font-bold text-slate-500 mb-2 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>تصاویر ضمیمه خودکار ({toPersianDigits(selectedPhotos.length)} عکس):</span>
                    </div>
                    {selectedPhotos.length === 0 ? (
                      <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">
                        هیچ عکسی در مرحله ۲ انتخاب نشده است. می‌توانید به مرحله ۲ برگردید و عکس‌ها را انتخاب کنید.
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2">
                        {selectedPhotos.map((p, idx) => (
                          <div
                            key={p.id}
                            className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <DriveImage
                              src={p.url}
                              thumbnailUrl={p.thumbnailUrl}
                              driveFileId={p.driveFileId}
                              alt={p.name}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-1 right-1 bg-black/75 text-white text-[9px] px-1.5 py-0.5 rounded">
                              {toPersianDigits(idx + 1)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Editable caption attached with photos */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold text-slate-500">
                        متن معرفی و مشخصات همراه عکس‌ها (قابل ویرایش):
                      </span>
                      {customCaption !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomCaption(null);
                            setCustomEmailSubject(null);
                          }}
                          className="inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>بازنشانی قالب پیش‌فرض</span>
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={8}
                      value={activeMessageText}
                      onChange={(e) => setCustomCaption(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                    />
                  </div>

                  {format === 'email' && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={emailBusy}
                        onClick={handleDownloadEmlWithPhotos}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
                      >
                        <Mail className={`w-4 h-4 ${emailBusy ? 'animate-pulse' : ''}`} />
                        <span>
                          {emailBusy
                            ? 'در حال بسته‌بندی ایمیل...'
                            : `دریافت فایل ایمیل (.eml)${selectedPhotos.length > 0 ? ` (${toPersianDigits(selectedPhotos.length)} عکس)` : ''}`}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={emailBusy}
                        onClick={handleOpenMailtoWithPhotos}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white px-4 py-2 text-xs font-bold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>باز کردن برنامه ایمیل</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {(format === 'poster' || format === 'pdf' || (format === 'bundle' && includePosterInBundle)) && (
                <div className={format === 'bundle' ? 'fixed -left-[9999px] top-0 w-[460px]' : 'flex justify-center py-2'}>
                  {/* Branded RCG Poster / Catalog Preview */}
                  <div
                    ref={posterRef}
                    dir="rtl"
                    className="w-full max-w-[460px] rounded-2xl overflow-hidden text-white shadow-xl relative"
                    style={{
                      background: 'linear-gradient(145deg, #0B1F4B 0%, #123788 55%, #1E6BFF 100%)',
                      fontFamily: 'Vazirmatn, Tahoma, sans-serif',
                    }}
                  >
                    {/* Subtle geometric background lines */}
                    <svg
                      className="absolute inset-0 w-full h-full opacity-10 pointer-events-none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <defs>
                        <pattern id="rcgGrid" width="36" height="36" patternUnits="userSpaceOnUse">
                          <path d="M 36 0 L 0 0 0 36" fill="none" stroke="white" strokeWidth="1" />
                        </pattern>
                      </defs>
                      <rect width="100%" height="100%" fill="url(#rcgGrid)" />
                    </svg>

                    <div className="relative p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-blue-200">{machine.brand} · {machine.machineType}</div>
                        {includeStatus && (
                          <div className="text-xs font-bold bg-[#FF7A1A] text-white px-2.5 py-1 rounded-lg">
                            {statusLabel}
                          </div>
                        )}
                      </div>

                      <h3 className="text-2xl font-extrabold leading-snug text-white">{machine.model}</h3>

                      {heroPhoto && (heroPhoto.thumbnailUrl?.trim() || heroPhoto.url?.trim()) && (
                        <div className="rounded-xl overflow-hidden border-2 border-white/25 bg-white aspect-[16/10]">
                          <img
                            src={(heroPhoto.thumbnailUrl || heroPhoto.url).trim()}
                            alt={machine.model}
                            className="w-full h-full object-cover"
                            crossOrigin="anonymous"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 bg-white/10 backdrop-blur-xs rounded-xl p-3.5 text-xs">
                        {fields
                          .filter(
                            (f) =>
                              selectedFields.includes(f.key) &&
                              f.key !== 'model' &&
                              f.key !== 'brand' &&
                              f.key !== 'machineType' &&
                              f.key !== 'description' &&
                              f.key !== 'purchasePrice' &&
                              f.key !== 'salePrice'
                          )
                          .slice(0, 6)
                          .map((f) => {
                            const v = machine.specs[f.key];
                            if (!v) return null;
                            return (
                              <div key={f.id}>
                                <span className="text-blue-200 block text-[10px]">{f.label}</span>
                                <span className="font-bold text-white">{String(v)}</span>
                              </div>
                            );
                          })}
                      </div>

                      {includePrice && (
                        <div className="rounded-xl bg-white text-[#0B1F4B] px-4 py-2.5 flex items-center justify-between">
                          <span className="text-xs font-bold">قیمت فروش:</span>
                          <span className="text-base font-extrabold font-mono-num">
                            {formatPrice(Number(machine.specs.salePrice), settings.currency)}
                          </span>
                        </div>
                      )}

                      <div className="pt-3 border-t border-white/20 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          {settings.customLogoDataUrl?.trim() ? (
                            <img
                              src={settings.customLogoDataUrl.trim()}
                              alt={settings.companyName}
                              className="w-9 h-9 rounded-lg bg-white p-0.5 object-contain"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-white text-[#0B1F4B] font-extrabold text-xs flex items-center justify-center">
                              RCG
                            </div>
                          )}
                          <div>
                            <div className="text-xs font-extrabold">{settings.companyName}</div>
                            <div className="text-[10px] text-blue-100">{settings.companyTagline}</div>
                          </div>
                        </div>
                        {includeContact && (
                          <div className="text-[11px] font-mono-num text-left text-blue-100">
                            {settings.contactPhone}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {format === 'text' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      متن کپشن با قالب تعیین‌شده و شماره تماس شرکت:
                    </span>
                    <button
                      type="button"
                      disabled={aiCaptionBusy}
                      onClick={() => {
                        void handleGenerateAiCaption(false);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800 px-3 py-1.5 text-xs font-semibold hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${aiCaptionBusy ? 'animate-spin' : ''}`} />
                      <span>{aiCaptionBusy ? 'در حال نگارش...' : 'تولید کپشن با AI'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={12}
                    value={activeMessageText}
                    onChange={(e) => setCustomCaption(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 text-xs leading-relaxed"
                  />
                </div>
              )}

              {format === 'link' && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold">
                      لینک عمومی دستگاه ({publicEnabled ? 'فعال' : 'غیرفعال'})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSavePublicConfig(!publicEnabled)}
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        publicEnabled
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{publicEnabled ? 'غیرفعال‌سازی لینک' : 'فعال‌سازی لینک'}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      readOnly
                      value={publicUrl}
                      dir="ltr"
                      className="flex-1 w-full sm:w-auto min-w-0 sm:min-w-[200px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono-num"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopyText(publicUrl)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-bold hover:opacity-95 whitespace-nowrap"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'کپی شد' : 'کپی لینک'}</span>
                    </button>
                    {onOpenPublicPreview && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!publicEnabled) await handleSavePublicConfig(true);
                          onOpenPublicPreview(shareToken);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>مشاهده صفحه عمومی</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Share Action Buttons */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={sharingBusy}
                  onClick={handleWebShare}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-4 py-2.5 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
                >
                  <Share2 className={`w-4 h-4 ${sharingBusy ? 'animate-pulse' : ''}`} />
                  <span>
                    {sharingBusy
                      ? 'در حال آماده‌سازی...'
                      : format !== 'text' && format !== 'link' && selectedPhotos.length > 0
                      ? `اشتراک‌گذاری یکپارچه (${toPersianDigits(selectedPhotos.length)} عکس + متن)`
                      : 'اشتراک‌گذاری مستقیم'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={downloadingOutput || sharingBusy}
                  onClick={handleDownloadOutput}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Download className={`w-4 h-4 text-[var(--rcg-accent)] ${downloadingOutput ? 'animate-bounce' : ''}`} />
                  <span>
                    {downloadingOutput
                      ? 'در حال آماده‌سازی خروجی...'
                      : format === 'pdf'
                      ? 'دانلود کاتالوگ PDF'
                      : format === 'poster'
                      ? 'دانلود پوستر تصویری'
                      : selectedPhotos.length > 0
                      ? `دانلود عکس‌ها (${toPersianDigits(selectedPhotos.length)}) + کپی متن`
                      : 'کپی و ذخیره خروجی'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyText(activeMessageText)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'متن کپی شد' : 'کپی متن مشخصات'}</span>
                </button>

                {baleConfigured && (
                  <>
                    <button
                      type="button"
                      disabled={baleSending}
                      onClick={async () => {
                        setBaleSending(true);
                        try {
                          const albumPhotos =
                            selectedPhotos.length > 0
                              ? await prepareMachineAlbumPhotosBase64(selectedPhotos, 20)
                              : [];
                          const res = await sendBaleMessage({
                            text: activeMessageText,
                            photoBase64: albumPhotos[0],
                            photosBase64: albumPhotos.length > 0 ? albumPhotos : undefined,
                          });
                          addBaleSendHistory({
                            category: 'share_wizard',
                            machines: [
                              {
                                machineId: machine.id,
                                model: machine.model,
                                brand: machine.brand,
                                machineType: machine.machineType,
                                photoCount: res.photoCount || albumPhotos.length,
                              },
                            ],
                            recipients: [
                              {
                                chatId: res.chatId,
                                name: res.chatId,
                                targetType:
                                  res.chatId.startsWith('@') || res.chatId.startsWith('-')
                                    ? 'channel'
                                    : 'direct_id',
                                ok: true,
                                messageId: res.messageId,
                                albumSent: res.albumSent,
                              },
                            ],
                            captionPreview: activeMessageText.slice(0, 1500),
                            totalSent: 1,
                            totalFailed: 0,
                            totalPhotos: res.photoCount || albumPhotos.length,
                            status: 'success',
                            source: 'share_wizard',
                            sentAt: res.sentAt || new Date().toISOString(),
                          });
                          addToast(
                            res.photoCount && res.photoCount >= 2
                              ? `آلبوم شامل ${toPersianDigits(res.photoCount)} تصویر به همراه کپشن مشخصات در بله ارسال شد.`
                              : 'مشخصات دستگاه از طریق ربات بله ارسال شد.',
                            'success'
                          );
                        } catch (err) {
                          addToast(
                            err instanceof Error ? err.message : 'خطا در ارسال پیام به ربات بله',
                            'error'
                          );
                        } finally {
                          setBaleSending(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
                    >
                      <Send className={`w-4 h-4 ${baleSending ? 'animate-pulse' : ''}`} />
                      <span>
                        {baleSending
                          ? 'در حال ارسال در بله...'
                          : selectedPhotos.length >= 2
                          ? `ارسال در بله (${toPersianDigits(selectedPhotos.length)} عکس)`
                          : 'ارسال سریع در بله'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const targetId = machine.id;
                        const cap = activeMessageText;
                        setShareWizardMachineId(null);
                        openBaleQuickSend([targetId], {
                          prefillCaption: cap,
                          prefillCategory: 'share_wizard',
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 px-3.5 py-2.5 text-xs font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-950/50 whitespace-nowrap"
                    >
                      <Users className="w-4 h-4" />
                      <span>انتخاب مخاطب بله</span>
                    </button>
                  </>
                )}
              </div>

              {desktopFallbackReady && (
                <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 p-3.5 text-xs flex flex-wrap items-center justify-between gap-2.5">
                  <div className="font-bold text-slate-800 dark:text-slate-100">
                    متن معرفی و مشخصات در حافظه کپی شد و عکس‌ها آماده ارسال هستند:
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(activeMessageText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>ارسال در واتساپ</span>
                    </a>
                    <a
                      href={`https://t.me/share/url?url=${encodeURIComponent(publicEnabled ? publicUrl : window.location.origin)}&text=${encodeURIComponent(activeMessageText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>ارسال در تلگرام</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3 | 4)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ChevronRight className="w-4 h-4" />
                <span>مرحله قبل</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3 | 4)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-bold hover:opacity-95 whitespace-nowrap"
              >
                <span>مرحله بعد</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={sharingBusy || baleSending || emailBusy || downloadingOutput}
                onClick={() => setShareWizardMachineId(null)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                <span>بستن</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
