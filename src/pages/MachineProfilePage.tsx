import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Edit3,
  Share2,
  QrCode,
  Copy,
  Trash2,
  Printer,
  Upload,
  Camera,
  Star,
  Plus,
  FileText,
  RefreshCw,
  ArrowLeftRight,
  ChevronRight,
  ChevronLeft,
  FolderOpen,
  Check,
  Sparkles,
  Save,
  X,
  Paperclip,
  MoreVertical,
  Info,
  Images,
  Wrench,
  Clock,
  Send,
  Calendar,
  Zap,
  Maximize2,
  Globe,
  Cpu,
  Gauge,
  MapPin,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { DriveImage } from '../components/common/DriveImage';
import { BeforeAfterSlider } from '../components/machines/BeforeAfterSlider';
import { DirectoryGalleryBrowser } from '../components/machines/DirectoryGalleryBrowser';
import { PhotoLightbox } from '../components/machines/PhotoLightbox';
import { SpecLookupConfirmModal } from '../components/machines/SpecLookupConfirmModal';
import { SoldInfoModal } from '../components/common/SoldInfoModal';
import { compressImageFile, fileToDataUrl } from '../utils/imageCompression';
import { formatDate, formatPrice, toPersianDigits } from '../utils/jalali';
import { exportElementToPDF, generateQRCodeDataUrl } from '../services/shareService';
import {
  countPreservedUserFields,
  getEligibleEmptySpecFields,
  isSpecValueEmpty,
  lookupMachineSpecs,
  mergeOnlyEmptySpecs,
  requestAiAssist,
  SpecLookupResult,
} from '../services/specLookupService';

export const MachineProfilePage: React.FC = () => {
  const {
    machines,
    selectedMachineId,
    fields,
    statuses,
    settings,
    activityLog,
    setActivePage,
    openMachineForm,
    setShareWizardMachineId,
    setQrLabelMachineId,
    changeMachineStatus,
    duplicateMachine,
    softDeleteMachine,
    updateMachine,
    uploadMachinePhoto,
    deleteMachinePhoto,
    reloadDrivePhotos,
    addOverhaulLog,
    deleteOverhaulLog,
    uploadMachineDocument,
    deleteMachineDocument,
    openBaleQuickSend,
    openConfirm,
    addToast,
  } = useAppStore();

  const machine = machines.find((m) => m.id === selectedMachineId);
  const canEdit = settings.userRole !== 'viewer';

  const [profileTab, setProfileTab] = useState<'specs' | 'gallery' | 'overhaul' | 'history'>('specs');
  const [galleryTab, setGalleryTab] = useState<'all' | 'before' | 'after' | 'other' | 'directory' | 'compare'>('all');
  const [activeHeroPhotoId, setActiveHeroPhotoId] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [soldModalOpen, setSoldModalOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [notesDraft, setNotesDraft] = useState(machine?.notes || '');
  const prevMachineIdRef = useRef<string | undefined>(machine?.id);
  const prevRemoteNotesRef = useRef<string>(machine?.notes || '');
  const [reloadingDrive, setReloadingDrive] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<SpecLookupResult | null>(null);
  const [aiOverhaulSummary, setAiOverhaulSummary] = useState<string | null>(null);
  const [aiOverhaulLoading, setAiOverhaulLoading] = useState(false);

  useEffect(() => {
    const nextNotes = machine?.notes || '';
    if (prevMachineIdRef.current !== machine?.id) {
      prevMachineIdRef.current = machine?.id;
      prevRemoteNotesRef.current = nextNotes;
      setActiveHeroPhotoId(null);
      setNotesDraft(nextNotes);
      return;
    }
    if (prevRemoteNotesRef.current !== nextNotes) {
      setNotesDraft((current) =>
        current === prevRemoteNotesRef.current ? nextNotes : current
      );
      prevRemoteNotesRef.current = nextNotes;
    }
  }, [machine?.id, machine?.notes]);

  // Overhaul log form
  const [ovOpen, setOvOpen] = useState(false);
  const [ovTitle, setOvTitle] = useState('');
  const [ovParts, setOvParts] = useState('');
  const [ovDesc, setOvDesc] = useState('');
  const [ovCost, setOvCost] = useState('');
  const [ovTech, setOvTech] = useState('');
  const [ovDate, setOvDate] = useState(new Date().toISOString().slice(0, 10));

  const printSheetRef = useRef<HTMLDivElement>(null);
  const [printQrUrl, setPrintQrUrl] = useState<string>('');

  useEffect(() => {
    if (!headerMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeaderMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [headerMenuOpen]);

  if (!machine) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center">
        <p className="text-sm font-semibold">دستگاه مورد نظر یافت نشد.</p>
        <button
          type="button"
          onClick={() => setActivePage('machines')}
          className="mt-4 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold"
        >
          <ArrowRight className="w-4 h-4" />
          <span>بازگشت به فهرست دستگاه‌ها</span>
        </button>
      </div>
    );
  }

  const coverPhoto = machine.photos.find((p) => p.id === machine.coverPhotoId) || machine.photos[0];
  const activeHeroPhoto = machine.photos.find((p) => p.id === activeHeroPhotoId) || coverPhoto;
  const activeHeroIdx = activeHeroPhoto
    ? machine.photos.findIndex((p) => p.id === activeHeroPhoto.id)
    : -1;
  const quickPhotos = machine.photos.slice(0, 4);
  const st = statuses.find((s) => s.id === machine.statusId);
  const beforePhotos = machine.photos.filter((p) => p.category === 'before');
  const afterPhotos = machine.photos.filter((p) => p.category === 'after');
  const otherPhotos = machine.photos.filter((p) => p.category === 'other');
  const filteredPhotos =
    galleryTab === 'before'
      ? beforePhotos
      : galleryTab === 'after'
      ? afterPhotos
      : galleryTab === 'other'
      ? otherPhotos
      : machine.photos;

  const totalOverhaulCost = machine.overhaulLogs.reduce((s, l) => s + (Number(l.cost) || 0), 0);
  const machineLogs = activityLog.filter((a) => a.machineId === machine.id);

  const handlePhotoFiles = async (files: File[], category: 'before' | 'after' | 'other') => {
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const compressed = await compressImageFile(file);
      await uploadMachinePhoto(
        machine.id,
        compressed.blob,
        compressed.dataUrl,
        file.name.replace(/\.[^.]+$/, '.jpg'),
        category
      );
    }
  };

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    await uploadMachineDocument(machine.id, file, dataUrl);
    e.target.value = '';
  };

  const handleReorderPhoto = async (photoId: string, dir: -1 | 1) => {
    const idx = machine.photos.findIndex((p) => p.id === photoId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= machine.photos.length) return;
    const copy = [...machine.photos];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    await updateMachine(machine.id, { photos: copy.map((p, i) => ({ ...p, order: i })) });
  };

  const previewPhotoIds = machine.previewPhotoIds || (machine.coverPhotoId ? [machine.coverPhotoId] : []);

  const toggleCardPreviewPhoto = async (photoId: string) => {
    if (!canEdit) return;
    const exists = previewPhotoIds.includes(photoId);
    const next = exists
      ? previewPhotoIds.filter((id) => id !== photoId)
      : [...previewPhotoIds, photoId];
    await updateMachine(machine.id, {
      previewPhotoIds: next,
      coverPhotoId: next[0] || machine.coverPhotoId,
    });
  };

  const handleAddOverhaul = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ovTitle.trim()) return;
    await addOverhaulLog(machine.id, {
      title: ovTitle.trim(),
      partsReplaced: ovParts.trim(),
      description: ovDesc.trim(),
      cost: Number(ovCost) || 0,
      technician: ovTech.trim() || undefined,
      date: ovDate,
    });
    setOvTitle('');
    setOvParts('');
    setOvDesc('');
    setOvCost('');
    setOvTech('');
    setOvOpen(false);
  };

  const handlePrintSpecPdf = async () => {
    try {
      const qr = await generateQRCodeDataUrl(`${window.location.origin}/?machine=${machine.id}`);
      setPrintQrUrl(qr);
      setTimeout(async () => {
        try {
          if (printSheetRef.current) {
            await exportElementToPDF(printSheetRef.current, `RCG-${machine.model}.pdf`);
            addToast('فایل PDF مشخصات فنی آماده شد.', 'success');
          }
        } catch (err) {
          addToast(err instanceof Error ? err.message : 'خطا در تولید فایل PDF', 'error');
        }
      }, 180);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در تولید کد QR', 'error');
    }
  };

  const visibleSpecFields = [...fields].filter((f) => f.visible).sort((a, b) => a.order - b.order);

  const runSpecLookup = async () => {
    const hasPhotos = machine.photos.length > 0;
    const currentWithTop = {
      ...machine.specs,
      model: machine.model || machine.specs.model,
      brand: machine.brand || machine.specs.brand,
      machineType: machine.machineType || machine.specs.machineType,
    };
    const emptyFields = getEligibleEmptySpecFields(fields, currentWithTop, hasPhotos);
    if (emptyFields.length === 0) {
      addToast('تمام فیلدهای مشخصات فنی این دستگاه از قبل تکمیل شده‌اند.', 'info');
      return;
    }

    setLookupOpen(true);
    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);

    try {
      const res = await lookupMachineSpecs({
        model: machine.model,
        brand: machine.brand,
        machineType: machine.machineType,
        year: machine.specs.year as string | number | undefined,
        emptyFields,
        photos: machine.photos,
      });
      setLookupResult(res);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'خطا در تحلیل یا جستجوی مشخصات فنی');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleConfirmSpecLookup = async (
    approvedSpecs: Record<string, string | number | boolean | string[]>
  ) => {
    const hasPhotos = machine.photos.length > 0;
    const merged = mergeOnlyEmptySpecs(machine.specs, approvedSpecs, hasPhotos);
    let addedCount = 0;
    for (const k of Object.keys(approvedSpecs)) {
      if (isSpecValueEmpty(machine.specs[k]) && !isSpecValueEmpty(merged[k])) {
        addedCount += 1;
      }
    }
    if (addedCount > 0) {
      const topUpdates: Partial<typeof machine> = { specs: merged };
      if (!machine.model.trim() && typeof merged.model === 'string') {
        topUpdates.model = merged.model;
      }
      if (!machine.brand.trim() && typeof merged.brand === 'string') {
        topUpdates.brand = merged.brand;
      }
      if (!machine.machineType.trim() && typeof merged.machineType === 'string') {
        topUpdates.machineType = merged.machineType;
      }
      await updateMachine(
        machine.id,
        topUpdates,
        `تکمیل ${toPersianDigits(addedCount)} فیلد خالی مشخصات فنی با هوش مصنوعی`
      );
      addToast(
        `${toPersianDigits(addedCount)} فیلد خالی مشخصات فنی بدون تغییر اطلاعات قبلی ثبت شد.`,
        'success'
      );
    }
    setLookupOpen(false);
  };

  const handleGenerateOverhaulSummary = async () => {
    setAiOverhaulLoading(true);
    try {
      const res = await requestAiAssist({
        task: 'overhaul-summary',
        photos: machine.photos.slice(0, 2),
        payload: {
          model: machine.model,
          brand: machine.brand,
          machineType: machine.machineType,
          specs: machine.specs,
          overhaulLogs: machine.overhaulLogs,
          notes: machine.notes,
        },
      });
      setAiOverhaulSummary(res.text);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در دریافت تحلیل هوش مصنوعی', 'error');
    } finally {
      setAiOverhaulLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb + Primary Actions & Overflow Menu */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <button
            type="button"
            onClick={() => setActivePage('machines')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-[var(--rcg-accent)] hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            <span>فهرست دستگاه‌ها</span>
          </button>
          <span className="text-slate-300 dark:text-slate-700">/</span>
          <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
            {machine.model}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => openBaleQuickSend([machine.id])}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap transition-colors"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>ارسال در بله</span>
          </button>

          <button
            type="button"
            onClick={() => setShareWizardMachineId(machine.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-primary)] text-white hover:opacity-95 text-xs font-semibold whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>اشتراک‌گذاری</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => openMachineForm(machine.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-accent)] text-white hover:bg-[var(--rcg-accent-hover)] text-xs font-bold whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>ویرایش دستگاه</span>
            </button>
          )}

          <div className="relative" ref={headerMenuRef}>
            <button
              type="button"
              onClick={() => setHeaderMenuOpen((v) => !v)}
              aria-expanded={headerMenuOpen}
              aria-haspopup="menu"
              aria-label="عملیات بیشتر دستگاه"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {headerMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 mt-2 w-52 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-40 text-xs"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    handlePrintSpecPdf();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span>خروجی PDF فنی</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setQrLabelMachineId(machine.id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>برچسب و کد QR</span>
                </button>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        duplicateMachine(machine.id);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                    >
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span>ایجاد رونوشت (کپی)</span>
                    </button>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        openConfirm({
                          title: 'حذف دستگاه',
                          message: `آیا دستگاه «${machine.model}» به سطل بازیافت منتقل شود؟`,
                          confirmLabel: 'انتقال به بازیافت',
                          tone: 'danger',
                          onConfirm: () => softDeleteMachine(machine.id),
                        });
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>انتقال به سطل بازیافت</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hero Showcase (Inspired by Reference 2) */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Media + Photos Strip Column */}
          <div className="lg:col-span-6 space-y-5">
            <div
              onClick={() => {
                if (machine.photos.length > 0) {
                  setLightboxIdx(activeHeroIdx >= 0 ? activeHeroIdx : 0);
                }
              }}
              className="group relative aspect-[16/11] w-full rounded-3xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer"
            >
              <DriveImage
                src={activeHeroPhoto?.url}
                thumbnailUrl={activeHeroPhoto?.thumbnailUrl}
                driveFileId={activeHeroPhoto?.driveFileId}
                alt={activeHeroPhoto?.name || machine.model}
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
              />
              <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />

              {/* Bottom-right Status & Sale Price Scrim Overlay */}
              <div className="absolute bottom-4 right-4 left-24 z-10 text-white">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/90">
                  {st && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: st.color }}
                    />
                  )}
                  <span>{st?.label || 'آماده بررسی'}</span>
                </div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold font-mono-num tracking-tight">
                  {formatPrice(Number(machine.specs.salePrice), settings.currency)}
                </div>
              </div>

              {/* Bottom-left Circular Action Buttons */}
              <div
                className="absolute bottom-4 left-4 z-10 flex items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                {canEdit && activeHeroPhoto && (
                  <button
                    type="button"
                    onClick={() => updateMachine(machine.id, { coverPhotoId: activeHeroPhoto.id })}
                    className={`w-10 h-10 rounded-xl backdrop-blur-md flex items-center justify-center transition-colors ${
                      machine.coverPhotoId === activeHeroPhoto.id
                        ? 'bg-amber-500 text-white'
                        : 'bg-black/45 hover:bg-black/70 text-white'
                    }`}
                    title="انتخاب به عنوان تصویر اصلی"
                    aria-label="انتخاب به عنوان تصویر اصلی"
                  >
                    <Star className="w-4 h-4" />
                  </button>
                )}
                {machine.photos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLightboxIdx(activeHeroIdx >= 0 ? activeHeroIdx : 0)}
                    className="w-10 h-10 rounded-xl bg-black/45 hover:bg-black/70 backdrop-blur-md text-white flex items-center justify-center transition-colors"
                    title="بزرگنمایی تصویر"
                    aria-label="بزرگنمایی تصویر"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Photos 4-Thumbnail Strip (Reference 2: "Photos" + "See all") */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  تصاویر دستگاه
                </h2>
                <button
                  type="button"
                  onClick={() => setProfileTab('gallery')}
                  className="text-xs font-bold text-[var(--rcg-accent)] hover:underline whitespace-nowrap"
                >
                  مشاهده همه ({toPersianDigits(machine.photos.length)})
                </button>
              </div>

              {quickPhotos.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setProfileTab('gallery')}
                  className="w-full py-6 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-400 hover:border-[var(--rcg-accent)] hover:text-[var(--rcg-accent)] transition-colors"
                >
                  تصویری ثبت نشده است — برای افزودن کلیک کنید
                </button>
              ) : (
                <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
                  {quickPhotos.map((ph) => {
                    const isActive = activeHeroPhoto?.id === ph.id;
                    return (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => setActiveHeroPhotoId(ph.id)}
                        className={`relative aspect-square sm:aspect-[4/3] rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 border-2 transition-all ${
                          isActive
                            ? 'border-[var(--rcg-accent)] ring-2 ring-[var(--rcg-accent)]/25'
                            : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                        title={ph.name}
                      >
                        <DriveImage
                          src={ph.url}
                          thumbnailUrl={ph.thumbnailUrl}
                          driveFileId={ph.driveFileId}
                          alt={ph.name}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                  {quickPhotos.length < 4 && (
                    <button
                      type="button"
                      onClick={() => setProfileTab('gallery')}
                      className="aspect-square sm:aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 text-slate-400 hover:border-[var(--rcg-accent)] hover:text-[var(--rcg-accent)] transition-colors text-[11px] font-semibold"
                    >
                      <Plus className="w-4 h-4" />
                      <span>افزودن</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Model Header + 3-Col Key Details Grid + Description Column */}
          <div className="lg:col-span-6 flex flex-col gap-5">
            {/* Title, Origin/Brand Subtitle & Status Selector */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white leading-tight">
                  {machine.model}
                </h1>
                <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{machine.brand}</span>
                  <span>·</span>
                  <span>{machine.machineType}</span>
                  {machine.specs.originCountry && (
                    <>
                      <span>·</span>
                      <span>ساخت {String(machine.specs.originCountry)}</span>
                    </>
                  )}
                  {machine.specs.serialNumber && (
                    <>
                      <span>·</span>
                      <span className="font-mono-num">سریال: {String(machine.specs.serialNumber)}</span>
                    </>
                  )}
                </div>
              </div>

              <select
                disabled={!canEdit}
                value={machine.statusId}
                onChange={(e) => {
                  if (e.target.value === 'sold') setSoldModalOpen(true);
                  else changeMachineStatus(machine.id, e.target.value);
                }}
                style={{ color: st?.color }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs font-extrabold shrink-0"
                aria-label="وضعیت دستگاه"
              >
                {statuses.map((s) => (
                  <option key={s.id} value={s.id} className="text-slate-900">
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {/* 3-Column Icon-Metric Key Details (Inspired by Reference 2: "Property Details") */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white mb-4">
                مشخصات کلیدی
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5">
                <div>
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-sm font-extrabold font-mono-num truncate">
                      {machine.specs.year ? toPersianDigits(String(machine.specs.year)) : '—'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">سال ساخت</div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Zap className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-sm font-extrabold font-mono-num truncate">
                      {machine.specs.motorPower ? String(machine.specs.motorPower) : '—'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">قدرت موتور</div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Maximize2 className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-sm font-extrabold font-mono-num truncate">
                      {machine.specs.workingDimensions ? String(machine.specs.workingDimensions) : '—'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">ابعاد کاری</div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Globe className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-sm font-extrabold truncate">
                      {machine.specs.originCountry ? String(machine.specs.originCountry) : '—'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">کشور سازنده</div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Cpu className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-sm font-extrabold font-mono-num truncate">
                      {String(machine.specs.controlSystem || machine.specs.axesHeads || '—')}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">کنترلر / محورها</div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Gauge className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-sm font-extrabold font-mono-num truncate">
                      {String(
                        machine.specs.voltagePhase ||
                          (machine.specs.weight
                            ? `${toPersianDigits(String(machine.specs.weight))} کیلوگرم`
                            : '—')
                      )}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">برق / وزن</div>
                </div>
              </div>
            </div>

            {/* Description & Drive Directory */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {String(
                  machine.specs.description ||
                    machine.specs.conditionNotes ||
                    'توضیحات تکمیلی برای این دستگاه ثبت نشده است.'
                )}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {machine.photoDirectoryPath && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileTab('gallery');
                      setGalleryTab('directory');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 hover:text-[var(--rcg-accent)]"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>دایرکتوری:</span>
                    <span dir="ltr" className="font-mono text-[11px] truncate max-w-[200px]">
                      {machine.photoDirectoryPath}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActivePage('drive-gallery', machine.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--rcg-accent)] hover:text-[var(--rcg-accent)] whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--rcg-accent)] shrink-0" />
                  <span>{machine.photoDirectoryPath ? 'تنظیمات پوشه درایو' : 'اتصال پوشه درایو'}</span>
                </button>
              </div>
            </div>

            {/* Financial Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-[11px] text-slate-400">قیمت خرید</div>
                <div className="mt-0.5 text-sm font-bold font-mono-num text-slate-800 dark:text-slate-100">
                  {formatPrice(Number(machine.specs.purchasePrice), settings.currency)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">هزینه کل اورهال</div>
                <div className="mt-0.5 text-sm font-bold font-mono-num text-[#FF7A1A]">
                  {formatPrice(totalOverhaulCost, settings.currency)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">قیمت فروش پیشنهادی</div>
                <div className="mt-0.5 text-sm font-extrabold font-mono-num text-[var(--rcg-accent)]">
                  {formatPrice(Number(machine.specs.salePrice), settings.currency)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">آخرین بروزرسانی</div>
                <div className="mt-0.5 text-xs font-semibold font-mono-num text-slate-600 dark:text-slate-300">
                  {formatDate(machine.updatedAt, settings.calendar)}
                </div>
              </div>
            </div>

            {machine.soldInfo && (
              <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3 text-xs flex flex-wrap items-center gap-4">
                <span><strong>خریدار:</strong> {machine.soldInfo.buyer}</span>
                <span className="font-mono-num"><strong>مبلغ فروش:</strong> {formatPrice(machine.soldInfo.price, settings.currency)}</span>
                <span className="font-mono-num"><strong>تاریخ:</strong> {formatDate(machine.soldInfo.date, settings.calendar)}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Workspace Navigation Tabs */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1.5 grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-1.5 no-print">
        {(
          [
            {
              id: 'specs' as const,
              label: 'مشخصات فنی و یادداشت‌ها',
              icon: Info,
              count: null,
            },
            {
              id: 'gallery' as const,
              label: 'گالری تصاویر و دایرکتوری',
              icon: Images,
              count: machine.photos.length,
            },
            {
              id: 'overhaul' as const,
              label: 'اورهال، سرویس و اسناد',
              icon: Wrench,
              count: machine.overhaulLogs.length + machine.documents.length,
            },
            {
              id: 'history' as const,
              label: 'سوابق وضعیت و فعالیت‌ها',
              icon: Clock,
              count: machine.statusHistory.length + machineLogs.length,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = profileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setProfileTab(tab.id)}
              className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors min-w-0 ${
                active
                  ? 'bg-[var(--rcg-primary)] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
              {tab.count !== null && tab.count > 0 && (
                <span
                  className={`font-mono-num text-[11px] shrink-0 ${
                    active ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  ({toPersianDigits(tab.count)})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SPECS + NOTES */}
      {profileTab === 'specs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Dynamic Specs Table */}
          <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">مشخصات فنی کامل</h2>
              {canEdit && (
                <button
                  type="button"
                  onClick={runSpecLookup}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)] border border-blue-200 dark:border-blue-900 hover:bg-blue-100 dark:hover:bg-blue-950/70 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#FF7A1A] shrink-0" />
                  <span>تکمیل خودکار فیلدهای خالی با AI</span>
                </button>
              )}
            </div>
            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {visibleSpecFields.map((f) => {
                const raw =
                  f.key === 'model'
                    ? machine.model
                    : f.key === 'brand'
                    ? machine.brand
                    : f.key === 'machineType'
                    ? machine.machineType
                    : machine.specs[f.key];
                const display =
                  raw === undefined || raw === null || raw === ''
                    ? '—'
                    : f.type === 'price'
                    ? formatPrice(Number(raw), settings.currency)
                    : typeof raw === 'boolean'
                    ? raw
                      ? 'بله'
                      : 'خیر'
                    : Array.isArray(raw)
                    ? raw.join('، ')
                    : `${raw}${f.unit ? ` ${f.unit}` : ''}`;

                return (
                  <div key={f.id} className="py-2.5 flex items-start justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">{f.label}</dt>
                    <dd className="font-semibold text-slate-900 dark:text-slate-100 text-left break-words font-mono-num">
                      {display}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>

          {/* Internal Notes + AI Assistant */}
          <section className="lg:col-span-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">یادداشت‌های فنی و داخلی</h2>
              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    disabled={aiOverhaulLoading}
                    onClick={handleGenerateOverhaulSummary}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800 hover:bg-amber-500/25 text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className={`w-3.5 h-3.5 shrink-0 ${aiOverhaulLoading ? 'animate-spin' : ''}`} />
                    <span>{aiOverhaulLoading ? 'در حال تحلیل...' : 'تحلیل و پیشنهاد اورهال AI'}</span>
                  </button>
                )}
                {canEdit && notesDraft !== machine.notes && (
                  <button
                    type="button"
                    onClick={() => updateMachine(machine.id, { notes: notesDraft }, 'بروزرسانی یادداشت')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--rcg-accent)] text-white hover:bg-[var(--rcg-accent-hover)] text-xs font-bold whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span>ذخیره یادداشت</span>
                  </button>
                )}
              </div>
            </div>

            {aiOverhaulSummary && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#FF7A1A]" />
                    <span>تحلیل و پیشنهاد دستیار فنی AI:</span>
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        const combined = notesDraft ? `${notesDraft}\n\n${aiOverhaulSummary}` : aiOverhaulSummary;
                        setNotesDraft(combined);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-[var(--rcg-accent)] hover:bg-amber-100/70 dark:hover:bg-amber-900/40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>افزودن به یادداشت</span>
                    </button>
                  )}
                </div>
                <p className="text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                  {aiOverhaulSummary}
                </p>
              </div>
            )}

            <textarea
              rows={9}
              disabled={!canEdit}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="یادداشت‌های فنی، نکات بازدید کارشناسی و جزئیات وضعیت دستگاه..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs leading-relaxed"
            />
          </section>
        </div>
      )}

      {/* TAB 2: PHOTO GALLERY, DIRECTORY & BEFORE/AFTER */}
      {profileTab === 'gallery' && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `همه (${toPersianDigits(machine.photos.length)})` },
                { id: 'before', label: `قبل از اورهال (${toPersianDigits(beforePhotos.length)})` },
                { id: 'after', label: `بعد از اورهال (${toPersianDigits(afterPhotos.length)})` },
                { id: 'other', label: `سایر (${toPersianDigits(otherPhotos.length)})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGalleryTab(tab.id as typeof galleryTab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    galleryTab === tab.id
                      ? 'bg-[var(--rcg-primary)] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setGalleryTab('directory')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  galleryTab === 'directory'
                    ? 'bg-[var(--rcg-primary)] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                <span>پوشه درایو</span>
              </button>
              <button
                type="button"
                onClick={() => setGalleryTab('compare')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  galleryTab === 'compare'
                    ? 'bg-[var(--rcg-primary)] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span>مقایسه قبل و بعد</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {machine.driveFolderId && (
                <button
                  type="button"
                  disabled={reloadingDrive}
                  onClick={async () => {
                    setReloadingDrive(true);
                    try {
                      await reloadDrivePhotos(machine.id);
                    } finally {
                      setReloadingDrive(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reloadingDrive ? 'animate-spin' : ''}`} />
                  <span>بروزرسانی از درایو</span>
                </button>
              )}

              {canEdit && (
                <>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>تصویر قبل اورهال</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => handlePhotoFiles(Array.from(e.target.files || []), 'before')}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold cursor-pointer hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap">
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>آپلود تصویر دستگاه</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      multiple
                      onChange={(e) => handlePhotoFiles(Array.from(e.target.files || []), 'after')}
                      className="hidden"
                    />
                  </label>
                </>
              )}
            </div>
          </div>

          {galleryTab === 'directory' ? (
            <DirectoryGalleryBrowser machine={machine} canEdit={canEdit} />
          ) : galleryTab === 'compare' ? (
            beforePhotos.length > 0 && afterPhotos.length > 0 ? (
              <BeforeAfterSlider beforePhoto={beforePhotos[0]} afterPhoto={afterPhotos[0]} />
            ) : (
              <div className="py-10 text-center text-xs text-slate-500">
                برای استفاده از مقایسه تعاملی، حداقل یک تصویر در دسته «قبل از اورهال» و یک تصویر در «بعد از اورهال» ثبت کنید.
              </div>
            )
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setIsDragging(false);
                if (!canEdit) return;
                const cat = galleryTab === 'before' ? 'before' : galleryTab === 'other' ? 'other' : 'after';
                await handlePhotoFiles(Array.from(e.dataTransfer.files), cat);
              }}
              className={`rounded-xl transition-colors ${
                isDragging ? 'ring-2 ring-[var(--rcg-accent)] bg-blue-50/40 dark:bg-blue-950/20 p-3' : ''
              }`}
            >
              {filteredPhotos.length === 0 ? (
                <div className="py-12 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-center text-xs text-slate-400">
                  تصویری در این بخش وجود ندارد. تصاویر را بکشید و رها کنید یا از دکمه‌های بالا آپلود نمایید.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {filteredPhotos.map((p) => {
                    const isCover = machine.coverPhotoId === p.id;
                    const isCardPreview = previewPhotoIds.includes(p.id);
                    const globalIndex = machine.photos.findIndex((x) => x.id === p.id);
                    return (
                      <div
                        key={p.id}
                        className={`group relative rounded-xl overflow-hidden border bg-slate-100 dark:bg-slate-800 aspect-[4/3] ${
                          isCardPreview
                            ? 'border-[var(--rcg-accent)] ring-2 ring-[var(--rcg-accent)]/30'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setLightboxIdx(globalIndex)}
                          className="w-full h-full block"
                        >
                          <DriveImage
                            src={p.url}
                            thumbnailUrl={p.thumbnailUrl}
                            driveFileId={p.driveFileId}
                            alt={p.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        </button>

                        <div className="absolute bottom-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1 pointer-events-none">
                          <span className="bg-slate-900/75 text-white text-[10px] px-1.5 py-0.5 rounded">
                            {p.category === 'before' ? 'قبل از اورهال' : p.category === 'after' ? 'بعد از اورهال' : 'سایر'}
                          </span>
                          {isCardPreview && (
                            <span className="bg-[var(--rcg-accent)] text-white text-[10px] px-1.5 py-0.5 rounded font-semibold">
                              پیش‌نمایش کارت
                            </span>
                          )}
                        </div>

                        {canEdit && (
                          <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => toggleCardPreviewPhoto(p.id)}
                                className={`p-1 rounded-lg ${
                                  isCardPreview
                                    ? 'bg-[var(--rcg-accent)] text-white'
                                    : 'bg-black/60 text-white hover:bg-[var(--rcg-accent)]'
                                }`}
                                title="انتخاب برای پیش‌نمایش کارت معرفی"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateMachine(machine.id, { coverPhotoId: p.id })}
                                className={`p-1 rounded-lg ${
                                  isCover ? 'bg-amber-500 text-white' : 'bg-black/60 text-white hover:bg-amber-500'
                                }`}
                                title="انتخاب به عنوان عکس کاور"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReorderPhoto(p.id, -1)}
                                className="p-1 rounded-lg bg-black/60 text-white"
                                title="جابجایی به راست"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReorderPhoto(p.id, 1)}
                                className="p-1 rounded-lg bg-black/60 text-white"
                                title="جابجایی به چپ"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                openConfirm({
                                  title: 'حذف تصویر',
                                  message: `آیا تصویر «${p.name}» از گالری و گوگل درایو حذف شود؟`,
                                  confirmLabel: 'حذف تصویر',
                                  tone: 'danger',
                                  onConfirm: () => deleteMachinePhoto(machine.id, p.id),
                                })
                              }
                              className="p-1 rounded-lg bg-rose-600 text-white"
                              title="حذف تصویر"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: OVERHAUL LOGS & ATTACHED DOCUMENTS */}
      {profileTab === 'overhaul' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  گزارش مراحل اورهال و تعمیرات
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                  مجموع هزینه قطعات و خدمات: {formatPrice(totalOverhaulCost, settings.currency)}
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setOvOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                    ovOpen
                      ? 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      : 'bg-[var(--rcg-accent)] text-white hover:bg-[var(--rcg-accent-hover)]'
                  }`}
                >
                  {ovOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{ovOpen ? 'بستن فرم' : 'ثبت رکورد اورهال'}</span>
                </button>
              )}
            </div>

            {ovOpen && (
              <form
                onSubmit={handleAddOverhaul}
                className="mb-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    value={ovTitle}
                    onChange={(e) => setOvTitle(e.target.value)}
                    placeholder="عنوان عملیات (مثال: تعویض بلبرینگ اسپیندل)"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    value={ovCost}
                    onChange={(e) => setOvCost(e.target.value)}
                    placeholder="هزینه (تومان)"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono-num"
                  />
                  <input
                    value={ovParts}
                    onChange={(e) => setOvParts(e.target.value)}
                    placeholder="قطعات تعویض شده"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      value={ovTech}
                      onChange={(e) => setOvTech(e.target.value)}
                      placeholder="تکنسین"
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <input
                      type="date"
                      value={ovDate}
                      onChange={(e) => setOvDate(e.target.value)}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono-num"
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={ovDesc}
                  onChange={(e) => setOvDesc(e.target.value)}
                  placeholder="شرح فنی عملیات انجام شده..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOvOpen(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>انصراف</span>
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--rcg-primary)] text-white text-xs font-bold hover:opacity-90"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>ثبت گزارش</span>
                  </button>
                </div>
              </form>
            )}

            {machine.overhaulLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">گزارش اورهالی ثبت نشده است.</p>
            ) : (
              <div className="space-y-3">
                {machine.overhaulLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{log.title}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500 flex items-center gap-2">
                          <span className="font-mono-num">{formatDate(log.date, settings.calendar)}</span>
                          {log.technician && (
                            <>
                              <span>·</span>
                              <span>{log.technician}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold font-mono-num text-[#FF7A1A]">
                          {formatPrice(log.cost, settings.currency)}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => deleteOverhaulLog(machine.id, log.id)}
                            className="p-1 text-slate-400 hover:text-rose-500"
                            title="حذف گزارش"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {log.partsReplaced && (
                      <div className="mt-2 text-xs text-slate-700 dark:text-slate-300">
                        <strong>قطعات:</strong> {log.partsReplaced}
                      </div>
                    )}
                    {log.description && (
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {log.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Attached Documents */}
          <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                اسناد، کاتالوگ‌ها و فاکتورها
              </h2>
              {canEdit && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
                  <Paperclip className="w-3.5 h-3.5 shrink-0" />
                  <span>پیوست فایل</span>
                  <input type="file" accept=".pdf,.doc,.docx,.png,.jpg" onChange={handleDocUpload} className="hidden" />
                </label>
              )}
            </div>

            {machine.documents.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">سندی پیوست نشده است.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {machine.documents.map((doc) => (
                  <div key={doc.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 font-medium text-[var(--rcg-accent)] hover:underline truncate"
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span className="truncate">{doc.name}</span>
                    </a>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          openConfirm({
                            title: 'حذف سند پیوست',
                            message: `آیا فایل «${doc.name}» حذف شود؟`,
                            confirmLabel: 'حذف فایل',
                            tone: 'danger',
                            onConfirm: () => deleteMachineDocument(machine.id, doc.id),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-rose-500"
                        title="حذف سند"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: STATUS HISTORY & AUDIT LOGS */}
      {profileTab === 'history' && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              تاریخچه تغییر وضعیت دستگاه
            </h2>
            {machine.statusHistory.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">تغییر وضعیتی ثبت نشده است.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {machine.statusHistory.map((sh) => {
                  const label = statuses.find((s) => s.id === sh.toStatusId)?.label || sh.toStatusId;
                  return (
                    <div key={sh.id} className="py-2.5 flex items-center justify-between gap-3 text-slate-600 dark:text-slate-300">
                      <span>
                        تغییر به <strong>{label}</strong> {sh.note ? `(${sh.note})` : ''}
                      </span>
                      <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                        {formatDate(sh.changedAt, settings.calendar, true)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              گزارش رویدادها و ویرایش‌های ثبت‌شده
            </h3>
            {machineLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">فعالیتی ثبت نشده است.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {machineLogs.map((a) => (
                  <div key={a.id} className="py-2.5 flex items-center justify-between gap-3 text-slate-500 dark:text-slate-300">
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100">{a.action}:</strong> {a.details}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                      {formatDate(a.timestamp, settings.calendar, true)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Lightbox */}
      {lightboxIdx !== null && (
        <PhotoLightbox
          photos={machine.photos}
          initialIndex={lightboxIdx}
          onClose={() => setLightboxIdx(null)}
        />
      )}

      <SoldInfoModal
        machine={soldModalOpen ? machine : null}
        onClose={() => setSoldModalOpen(false)}
        onConfirm={(details) => {
          changeMachineStatus(machine.id, 'sold', details);
          setSoldModalOpen(false);
        }}
      />

      <SpecLookupConfirmModal
        open={lookupOpen}
        loading={lookupLoading}
        error={lookupError}
        machineSummary={{
          model: machine.model,
          brand: machine.brand,
          machineType: machine.machineType,
          year: machine.specs.year as string | number | undefined,
        }}
        fields={fields}
        preservedCount={countPreservedUserFields(fields, machine.specs)}
        result={lookupResult}
        onRetry={runSpecLookup}
        onConfirm={handleConfirmSpecLookup}
        onClose={() => setLookupOpen(false)}
      />

      {/* Offscreen A4 Print-Ready PDF Spec Sheet */}
      <div className="fixed -left-[9999px] top-0">
        <div
          ref={printSheetRef}
          dir="rtl"
          style={{ width: '794px', fontFamily: 'Vazirmatn, Tahoma, sans-serif' }}
          className="bg-white text-slate-900 p-8"
        >
          <div className="flex items-center justify-between border-b-2 border-[#0B1F4B] pb-4 mb-6">
            <div>
              <div className="text-2xl font-extrabold text-[#0B1F4B]">{settings.companyName}</div>
              <div className="text-xs text-slate-500 mt-1">{settings.companyTagline}</div>
            </div>
            {printQrUrl?.trim() && <img src={printQrUrl.trim()} alt="QR" className="w-20 h-20" />}
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 mb-1">{machine.model}</h2>
          <div className="text-sm text-slate-600 mb-4">
            برند: {machine.brand} | نوع: {machine.machineType} | وضعیت: {st?.label}
          </div>
          {coverPhoto && (coverPhoto.thumbnailUrl?.trim() || coverPhoto.url?.trim()) && (
            <img
              src={(coverPhoto.thumbnailUrl || coverPhoto.url).trim()}
              alt={machine.model}
              className="w-full h-64 object-cover rounded-xl mb-5 border border-slate-200"
            />
          )}
          <table className="w-full text-xs border-collapse mb-6">
            <tbody>
              {visibleSpecFields
                .filter((f) => f.key !== 'purchasePrice')
                .map((f) => {
                  const val = machine.specs[f.key];
                  if (!val) return null;
                  return (
                    <tr key={f.id} className="border-b border-slate-200">
                      <td className="py-2 font-bold text-slate-700 w-1/3">{f.label}</td>
                      <td className="py-2 text-slate-900">
                        {f.type === 'price' ? formatPrice(Number(val), settings.currency) : String(val)}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          <div className="border-t border-slate-300 pt-3 text-xs text-slate-600 flex justify-between">
            <span>تلفن تماس: {settings.contactPhone}</span>
            <span>{settings.contactAddress}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
