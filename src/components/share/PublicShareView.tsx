import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Phone,
  MapPin,
  ChevronRight,
  ChevronLeft,
  Share2,
  Copy,
  Check,
  Download,
  Send,
  Maximize2,
  X,
  MessageCircle,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { AppSettings, FieldDefinition, Machine, StatusDefinition } from '../../types';
import { fetchPublicMachineApi } from '../../services/workspaceApiService';
import { DriveImage } from '../common/DriveImage';
import { formatPrice, toPersianDigits } from '../../utils/jalali';
import {
  buildPlainTextShare,
  machinePhotosToFiles,
  triggerMultiFileDownload,
} from '../../services/shareService';

interface PublicShareViewProps {
  token?: string | null;
  qrMachineId?: string | null;
  onExit: () => void;
}

export const PublicShareView: React.FC<PublicShareViewProps> = ({
  token,
  qrMachineId,
  onExit,
}) => {
  const { machines, fields, statuses, settings, addToast } = useAppStore();

  const localMachine = useMemo(() => {
    if (qrMachineId) {
      return machines.find((m) => m.id === qrMachineId && !m.isDeleted);
    }
    if (token) {
      return machines.find(
        (m) => (m.publicShare?.token === token || `pub_${m.id}` === token) && !m.isDeleted
      );
    }
    return undefined;
  }, [machines, qrMachineId, token]);

  const [remoteData, setRemoteData] = useState<{
    machine: Machine;
    fields: FieldDefinition[];
    statuses: StatusDefinition[];
    settings: AppSettings;
  } | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  useEffect(() => {
    if (localMachine || (!token && !qrMachineId)) return;
    let active = true;
    setRemoteLoading(true);
    setRemoteError(null);
    fetchPublicMachineApi({ share: token, qr: qrMachineId })
      .then((res) => {
        if (!active) return;
        setRemoteData(res);
      })
      .catch((err) => {
        if (!active) return;
        setRemoteError(err instanceof Error ? err.message : 'لینک اشتراک‌گذاری نامعتبر است.');
      })
      .finally(() => {
        if (active) setRemoteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [localMachine, token, qrMachineId]);

  const machine = localMachine || remoteData?.machine;
  const activeFields = localMachine ? fields : remoteData?.fields || fields;
  const activeStatuses = localMachine ? statuses : remoteData?.statuses || statuses;
  const activeSettings = localMachine ? settings : remoteData?.settings || settings;

  const [activeIdx, setActiveIdx] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const isQrMode = Boolean(qrMachineId);

  if (remoteLoading && !machine) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-56 rounded-3xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!machine || (!isQrMode && machine.publicShare && !machine.publicShare.enabled)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
          <h1 className="text-lg font-extrabold">
            {isQrMode ? 'اطلاعات این دستگاه یافت نشد' : 'لینک اشتراک‌گذاری غیرفعال یا نامعتبر است'}
          </h1>
          <p className="text-xs text-slate-500">
            {remoteError ||
              (isQrMode
                ? 'دستگاه مربوط به این کد QR در فهرست موجود نیست.'
                : 'ممکن است اعتبار این لینک به پایان رسیده باشد یا توسط فروشنده غیرفعال شده باشد.')}
          </p>
          <button
            type="button"
            onClick={onExit}
            className="mt-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>ورود به سامانه RCG</span>
          </button>
        </div>
      </div>
    );
  }

  const cfg = isQrMode ? undefined : machine.publicShare;
  if (cfg?.expiresAt && new Date(cfg.expiresAt).getTime() < Date.now()) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
          <h1 className="text-lg font-extrabold">مهلت مشاهده این کاتالوگ به پایان رسیده است</h1>
          <button
            type="button"
            onClick={onExit}
            className="mt-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به سامانه</span>
          </button>
        </div>
      </div>
    );
  }

  const photos = cfg?.selectedPhotoIds?.length
    ? machine.photos.filter((p) => cfg.selectedPhotoIds.includes(p.id))
    : machine.photos;

  const safeIdx = photos.length > 0 ? activeIdx % photos.length : 0;
  const currentPhoto = photos[safeIdx];
  const st = activeStatuses.find((s) => s.id === machine.statusId);
  const selectedFieldKeys =
    cfg?.selectedFields ||
    activeFields.filter((f) => f.visible && f.key !== 'purchasePrice').map((f) => f.key);

  const pageShareUrl = isQrMode
    ? `${window.location.origin}/?qr=${machine.id}`
    : `${window.location.origin}/?share=${cfg?.token || `pub_${machine.id}`}`;

  const fullMessageText = buildPlainTextShare({
    machine,
    fields: activeFields,
    selectedFieldKeys,
    statusLabel: st?.label || '',
    settings: activeSettings,
    includePrice: cfg?.includePrice ?? true,
    includeStatus: cfg?.includeStatus ?? true,
    includeContact: cfg?.includeContact ?? true,
    publicLink: pageShareUrl,
  });

  const goPrev = () => {
    if (photos.length <= 1) return;
    setActiveIdx((i) => (i - 1 + photos.length) % photos.length);
  };

  const goNext = () => {
    if (photos.length <= 1) return;
    setActiveIdx((i) => (i + 1) % photos.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || photos.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const diff = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(diff) < 35) return;
    // In RTL, swiping right moves to next or previous naturally
    if (diff > 0) goPrev();
    else goNext();
  };

  const handleCopyMessage = async () => {
    await navigator.clipboard.writeText(fullMessageText);
    setCopied(true);
    addToast('کل متن اطلاعات و مشخصات دستگاه کپی شد.', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShareAsMessage = async () => {
    setSharingBusy(true);
    try {
      await navigator.clipboard?.writeText(fullMessageText).catch(() => {});
      const files = photos.length > 0 ? await machinePhotosToFiles(photos) : [];

      const canShareFiles =
        files.length > 0 &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files });

      if (typeof navigator.share === 'function' && canShareFiles) {
        await navigator.share({
          title: machine.model,
          text: fullMessageText,
          files,
        });
        addToast('کل محتوای صفحه (عکس‌ها + متن) به صورت پیام ارسال شد.', 'success');
        return;
      }

      if (typeof navigator.share === 'function' && files.length === 0) {
        await navigator.share({
          title: machine.model,
          text: fullMessageText,
          url: pageShareUrl,
        });
        return;
      }

      setFallbackOpen(true);
      if (files.length > 0) {
        triggerMultiFileDownload(files);
        addToast(
          `متن کامل کپی شد و ${toPersianDigits(files.length)} عکس برای ارسال در پیام دانلود گردید.`,
          'info'
        );
      } else {
        addToast('متن کامل اطلاعات در حافظه کپی شد.', 'info');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setFallbackOpen(true);
      await navigator.clipboard?.writeText(fullMessageText).catch(() => {});
      addToast('متن کامل در حافظه کپی شد؛ از دکمه‌های پیام‌رسان استفاده کنید.', 'info');
    } finally {
      setSharingBusy(false);
    }
  };

  const handleDownloadPhotosAndCopy = async () => {
    await navigator.clipboard?.writeText(fullMessageText).catch(() => {});
    const files = photos.length > 0 ? await machinePhotosToFiles(photos) : [];
    if (files.length > 0) {
      triggerMultiFileDownload(files);
      addToast(
        `${toPersianDigits(files.length)} عکس دانلود و متن کامل پیام کپی شد.`,
        'success'
      );
    } else {
      addToast('متن کامل پیام کپی شد.', 'success');
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-10">
      {/* Top Brand Header */}
      <header className="bg-[#0B1F4B] text-white py-3.5 px-4 sm:px-6 sticky top-0 z-30 shadow-md">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeSettings.customLogoDataUrl?.trim() ? (
              <img
                src={activeSettings.customLogoDataUrl.trim()}
                alt={activeSettings.companyName}
                className="w-9 h-9 rounded-xl bg-white p-0.5 object-contain shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-white text-[#0B1F4B] font-extrabold text-xs flex items-center justify-center shrink-0">
                RCG
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">{activeSettings.companyName}</div>
              <div className="text-[11px] text-blue-200 truncate">{activeSettings.companyTagline}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={sharingBusy}
              onClick={handleShareAsMessage}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white px-3 py-2 text-xs font-bold shadow-sm disabled:opacity-60 whitespace-nowrap"
            >
              <Share2 className={`w-4 h-4 ${sharingBusy ? 'animate-pulse' : ''}`} />
              <span>{sharingBusy ? 'آماده‌سازی...' : 'اشتراک‌گذاری'}</span>
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4" />
              <span className="hidden sm:inline">ورود به سامانه</span>
            </button>
          </div>
        </div>
      </header>

      {/* Single-Page Unified Card: Swipeable Photos on Top + Machine Info Frame Below */}
      <main className="max-w-3xl mx-auto p-3 sm:p-5">
        <article className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
          {/* Swipeable / Flippable Photo Viewer */}
          <div className="bg-slate-950 relative">
            {photos.length > 0 && currentPhoto ? (
              <div
                className="relative aspect-[16/11] sm:aspect-[16/10] select-none overflow-hidden"
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                <DriveImage
                  src={currentPhoto.url}
                  thumbnailUrl={currentPhoto.thumbnailUrl}
                  driveFileId={currentPhoto.driveFileId}
                  alt={currentPhoto.name || machine.model}
                  className="w-full h-full object-contain bg-slate-950 transition-opacity duration-200"
                />

                {/* Top overlay badges */}
                <div className="absolute top-3 right-3 left-3 flex items-center justify-between pointer-events-none">
                  <div className="flex items-center gap-2">
                    <span className="rounded-xl bg-black/70 backdrop-blur-xs text-white text-[11px] font-bold px-2.5 py-1 font-mono-num">
                      {toPersianDigits(safeIdx + 1)} / {toPersianDigits(photos.length)}
                    </span>
                    <span className="rounded-xl bg-[#0B1F4B]/80 backdrop-blur-xs text-blue-100 text-[11px] font-semibold px-2.5 py-1">
                      {currentPhoto.category === 'before'
                        ? 'قبل از اورهال'
                        : currentPhoto.category === 'after'
                        ? 'بعد از اورهال'
                        : 'تصویر دستگاه'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    className="pointer-events-auto p-2 rounded-xl bg-black/65 hover:bg-black/85 text-white"
                    title="نمایش تمام‌صفحه"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Prev / Next Navigation Buttons */}
                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={goPrev}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white shadow-md transition-colors"
                      aria-label="تصویر قبلی"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white shadow-md transition-colors"
                      aria-label="تصویر بعدی"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>

                    {/* Dots indicator */}
                    <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-1.5 pointer-events-none">
                      {photos.map((p, idx) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setActiveIdx(idx)}
                          className={`pointer-events-auto h-2 rounded-full transition-all ${
                            idx === safeIdx
                              ? 'w-6 bg-[#1E6BFF]'
                              : 'w-2 bg-white/55 hover:bg-white/85'
                          }`}
                          aria-label={`تصویر ${idx + 1}`}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="aspect-[16/9] flex items-center justify-center text-xs text-slate-400">
                تصویری برای این دستگاه ثبت نشده است.
              </div>
            )}

            {/* Thumbnail switcher strip */}
            {photos.length > 1 && (
              <div className="bg-slate-900/95 px-3 py-2.5 flex flex-wrap items-center gap-2 border-t border-white/10">
                {photos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={`w-16 h-11 rounded-lg overflow-hidden border-2 shrink-0 transition-all ${
                      idx === safeIdx
                        ? 'border-[#1E6BFF] scale-105'
                        : 'border-transparent opacity-55 hover:opacity-90'
                    }`}
                  >
                    <DriveImage
                      src={p.url}
                      thumbnailUrl={p.thumbnailUrl}
                      driveFileId={p.driveFileId}
                      alt={p.name}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bottom Frame Directly Below Photos: Complete Machine Info & Specs */}
          <div className="p-5 sm:p-6 space-y-5 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {machine.brand} · {machine.machineType}
                  {machine.specs.year ? ` · ساخت ${toPersianDigits(String(machine.specs.year))}` : ''}
                </div>
                <h1 className="mt-1 text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                  {machine.model}
                </h1>
              </div>

              {(cfg?.includeStatus ?? true) && st && (
                <span
                  style={{ color: st.color }}
                  className="text-xs sm:text-sm font-extrabold px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                >
                  {st.label}
                </span>
              )}
            </div>

            {machine.specs.description && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-950/60 rounded-xl p-3.5 border border-slate-100 dark:border-slate-800">
                {String(machine.specs.description)}
              </p>
            )}

            {(cfg?.includePrice ?? true) && Number(machine.specs.salePrice) > 0 && (
              <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-4 flex items-center justify-between">
                <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                  قیمت فروش پیشنهادی:
                </span>
                <span className="text-base sm:text-lg font-extrabold font-mono-num text-[var(--rcg-accent)]">
                  {formatPrice(Number(machine.specs.salePrice), activeSettings.currency)}
                </span>
              </div>
            )}

            {/* Machine Specs Grid inside the Bottom Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4">
              <h2 className="text-xs font-extrabold text-[#0B1F4B] dark:text-blue-300 mb-3">
                مشخصات فنی دستگاه
              </h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                {activeFields
                  .filter(
                    (f) =>
                      selectedFieldKeys.includes(f.key) &&
                      f.key !== 'purchasePrice' &&
                      f.key !== 'description'
                  )
                  .map((f) => {
                    const v =
                      f.key === 'model'
                        ? machine.model
                        : f.key === 'brand'
                        ? machine.brand
                        : f.key === 'machineType'
                        ? machine.machineType
                        : machine.specs[f.key];
                    if (v === undefined || v === null || v === '') return null;
                    const display =
                      f.type === 'price'
                        ? formatPrice(Number(v), activeSettings.currency)
                        : typeof v === 'boolean'
                        ? v
                          ? 'بله'
                          : 'خیر'
                        : Array.isArray(v)
                        ? v.join('، ')
                        : `${v}${f.unit ? ` ${f.unit}` : ''}`;
                    return (
                      <div
                        key={f.id}
                        className="py-1.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3"
                      >
                        <dt className="text-slate-500 dark:text-slate-400 shrink-0">{f.label}</dt>
                        <dd className="font-bold text-slate-900 dark:text-slate-100 text-left font-mono-num break-words">
                          {display}
                        </dd>
                      </div>
                    );
                  })}
              </dl>
            </div>

            {(cfg?.includeContact ?? true) && (
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-mono-num font-semibold">
                  <Phone className="w-4 h-4 text-[var(--rcg-accent)]" />
                  {activeSettings.contactPhone}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#FF7A1A]" />
                  {activeSettings.contactAddress}
                </span>
              </div>
            )}

            {/* Unified Page Share-as-Message Action Bar */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={sharingBusy}
                  onClick={handleShareAsMessage}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-4 py-2.5 text-xs font-bold shadow-sm disabled:opacity-60 whitespace-nowrap"
                >
                  <Share2 className={`w-4 h-4 ${sharingBusy ? 'animate-pulse' : ''}`} />
                  <span>
                    {sharingBusy
                      ? 'در حال آماده‌سازی...'
                      : photos.length > 0
                      ? `اشتراک‌گذاری یکپارچه (${toPersianDigits(photos.length)} عکس + متن)`
                      : 'اشتراک‌گذاری مشخصات'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyMessage}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>{copied ? 'متن کپی شد' : 'کپی متن مشخصات'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPhotosAndCopy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 text-[var(--rcg-accent)]" />
                  <span>
                    {photos.length > 0 ? 'دانلود عکس‌ها و کپی متن' : 'ذخیره و کپی متن'}
                  </span>
                </button>
              </div>

              {fallbackOpen && (
                <div className="rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    متن کامل کپی شد و عکس‌ها دانلود شدند. ارسال سریع در پیام‌رسان:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(fullMessageText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>ارسال در واتساپ</span>
                    </a>
                    <a
                      href={`https://t.me/share/url?url=${encodeURIComponent(pageShareUrl)}&text=${encodeURIComponent(fullMessageText)}`}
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
          </div>
        </article>
      </main>

      {/* Fullscreen Photo Preview Modal */}
      {zoomOpen && currentPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col justify-between p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-center justify-between text-white text-xs">
            <span>
              {machine.model} — {toPersianDigits(safeIdx + 1)} از {toPersianDigits(photos.length)}
            </span>
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="relative flex-1 flex items-center justify-center my-4">
            {photos.length > 1 && (
              <button
                type="button"
                onClick={goPrev}
                className="absolute right-2 p-3 rounded-full bg-white/15 hover:bg-white/25 text-white"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
            <DriveImage
              src={currentPhoto.url}
              thumbnailUrl={currentPhoto.thumbnailUrl}
              driveFileId={currentPhoto.driveFileId}
              alt={currentPhoto.name}
              className="max-h-[82vh] max-w-[92vw] object-contain rounded-xl"
            />
            {photos.length > 1 && (
              <button
                type="button"
                onClick={goNext}
                className="absolute left-2 p-3 rounded-full bg-white/15 hover:bg-white/25 text-white"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
