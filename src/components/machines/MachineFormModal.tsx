import React, { useEffect, useRef, useState } from 'react';
import { X, Camera, Upload, Check, ChevronLeft, ChevronRight, FolderOpen, Sparkles, Star, RotateCcw } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { FieldDefinition, MachinePhoto } from '../../types';
import { compressImageFile } from '../../utils/imageCompression';
import {
  countPreservedUserFields,
  getEligibleEmptySpecFields,
  isSpecValueEmpty,
  lookupMachineSpecs,
  mergeOnlyEmptySpecs,
  SpecLookupResult,
} from '../../services/specLookupService';
import { SpecLookupConfirmModal } from './SpecLookupConfirmModal';
import { formatPrice, toPersianDigits } from '../../utils/jalali';

const DRAFT_KEY = 'rcg_machine_form_draft_v1';

const COMMON_BRANDS = ['Homag', 'Biesse', 'SCM', 'Nanxing', 'KDT', 'Felder'];
const DIMENSION_PRESETS = ['2100×2800 mm', '1300×2500 mm', '1550×3200 mm'];
const MOTOR_PRESETS = ['9 kW HSD', '12 kW', 'سه‌فاز ۳۸۰ ولت'];
const WORKSHOP_NOTE_PRESETS = [
  'سرویس کامل اسپیندل و پمپ وکیوم انجام شد',
  'آماده تست حضوری در کارگاه',
  'شامل گارانتی نصب و راه‌اندازی',
];

export const MachineFormModal: React.FC = () => {
  const {
    machineFormModal,
    closeMachineForm,
    machines,
    fields,
    presets,
    statuses,
    settings,
    addMachine,
    updateMachine,
    addToast,
  } = useAppStore();

  const editingMachine = machineFormModal.editingId
    ? machines.find((m) => m.id === machineFormModal.editingId)
    : undefined;

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [statusId, setStatusId] = useState('overhauling');
  const [notes, setNotes] = useState('');
  const [specs, setSpecs] = useState<Record<string, string | number | boolean | string[]>>({});
  const [photos, setPhotos] = useState<MachinePhoto[]>([]);
  const [coverPhotoId, setCoverPhotoId] = useState<string | undefined>(undefined);
  const [photoDirectoryPath, setPhotoDirectoryPath] = useState('');
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<SpecLookupResult | null>(null);
  const hydratedSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!machineFormModal.open) {
      hydratedSessionRef.current = null;
      return;
    }
    const sessionKey = machineFormModal.editingId || 'new';
    if (hydratedSessionRef.current === sessionKey) return;
    hydratedSessionRef.current = sessionKey;

    setStep(1);
    setErrors({});
    const targetMachine = machineFormModal.editingId
      ? machines.find((m) => m.id === machineFormModal.editingId)
      : undefined;

    if (targetMachine) {
      setStatusId(targetMachine.statusId);
      setNotes(targetMachine.notes || '');
      setPhotoDirectoryPath(targetMachine.photoDirectoryPath || '');
      setSpecs({
        model: targetMachine.model,
        brand: targetMachine.brand,
        machineType: targetMachine.machineType,
        ...targetMachine.specs,
      });
      setPhotos(targetMachine.photos || []);
      setCoverPhotoId(targetMachine.coverPhotoId || targetMachine.photos?.[0]?.id);
      setHasRestoredDraft(false);
    } else {
      const savedDraft = localStorage.getItem(DRAFT_KEY);
      if (savedDraft) {
        try {
          const parsed = JSON.parse(savedDraft);
          const draftSpecs = parsed.specs || {};
          const hasMeaningfulDraft = Boolean(
            String(draftSpecs.model || '').trim() ||
              String(draftSpecs.brand || '').trim() ||
              String(parsed.notes || '').trim() ||
              String(parsed.photoDirectoryPath || '').trim()
          );
          setSpecs(draftSpecs);
          setStatusId(parsed.statusId || 'overhauling');
          setNotes(parsed.notes || '');
          setPhotoDirectoryPath(parsed.photoDirectoryPath || '');
          setHasRestoredDraft(hasMeaningfulDraft);
        } catch {
          setSpecs({ machineType: 'CNC روتر' });
          setPhotoDirectoryPath('');
          setHasRestoredDraft(false);
        }
      } else {
        setSpecs({ machineType: 'CNC روتر' });
        setPhotoDirectoryPath('');
        setHasRestoredDraft(false);
      }
      setPhotos([]);
      setCoverPhotoId(undefined);
    }
  }, [machineFormModal.open, machineFormModal.editingId, machines]);

  useEffect(() => {
    if (machineFormModal.open && !machineFormModal.editingId) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ specs, statusId, notes, photoDirectoryPath }));
    }
  }, [machineFormModal.open, machineFormModal.editingId, specs, statusId, notes, photoDirectoryPath]);

  useEffect(() => {
    if (!machineFormModal.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lookupOpen && !saving) {
        closeMachineForm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [machineFormModal.open, lookupOpen, saving, closeMachineForm]);

  if (!machineFormModal.open) return null;

  const visibleFields = [...fields].filter((f) => f.visible).sort((a, b) => a.order - b.order);
  const basicFields = visibleFields.filter((f) => f.category === 'basic');
  const techFields = visibleFields.filter((f) => f.category === 'technical' || f.category === 'custom' || !f.category);
  const financialFields = visibleFields.filter((f) => f.category === 'financial');

  const purchasePriceVal = Number(specs.purchasePrice || 0);
  const salePriceVal = Number(specs.salePrice || 0);
  const estimatedMargin = salePriceVal > 0 && purchasePriceVal > 0 ? salePriceVal - purchasePriceVal : null;

  const setFieldValue = (key: string, value: string | number | boolean | string[]) => {
    setSpecs((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const applyPreset = (presetId: string) => {
    const p = presets.find((x) => x.id === presetId);
    if (p) {
      setFieldValue('machineType', p.machineType);
      addToast(`قالب «${p.name}» اعمال شد.`, 'info');
    }
  };

  const validateStep1 = () => {
    const nextErr: Record<string, string> = {};
    if (!String(specs.model || '').trim()) nextErr.model = 'نام یا مدل دستگاه الزامی است';
    if (!String(specs.brand || '').trim()) nextErr.brand = 'نام برند الزامی است';
    setErrors(nextErr);
    return Object.keys(nextErr).length === 0;
  };

  const runSpecLookup = async () => {
    const model = String(specs.model || '').trim();
    const brand = String(specs.brand || '').trim();
    const machineType = String(specs.machineType || '').trim();
    const year = specs.year as string | number | undefined;
    const hasPhotos = photos.length > 0;

    if (!model && !brand && !hasPhotos) {
      addToast('لطفاً نام مدل/برند دستگاه را وارد کنید یا عکسی از دستگاه اضافه نمایید.', 'warning');
      return;
    }

    const emptyFields = getEligibleEmptySpecFields(fields, specs, hasPhotos);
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
        model,
        brand,
        machineType,
        year,
        emptyFields,
        photos,
      });
      setLookupResult(res);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'خطا در تحلیل یا جستجوی مشخصات فنی');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleConfirmSpecLookup = (
    approvedSpecs: Record<string, string | number | boolean | string[]>
  ) => {
    let addedCount = 0;
    setSpecs((prev) => {
      const merged = mergeOnlyEmptySpecs(prev, approvedSpecs, photos.length > 0);
      for (const k of Object.keys(approvedSpecs)) {
        if (isSpecValueEmpty(prev[k]) && !isSpecValueEmpty(merged[k])) {
          addedCount += 1;
        }
      }
      return merged;
    });
    setLookupOpen(false);
    if (addedCount > 0) {
      addToast(
        `${toPersianDigits(addedCount)} فیلد خالی مشخصات فنی با تایید شما تکمیل شد.`,
        'success'
      );
      if (step === 1) setStep(2);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>, category: 'before' | 'after') => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      try {
        const compressed = await compressImageFile(file);
        setPhotos((prev) => [
          ...prev,
          {
            id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            url: compressed.dataUrl,
            thumbnailUrl: compressed.dataUrl,
            name: file.name.replace(/\.[^.]+$/, '.jpg'),
            category,
            order: prev.length,
            createdAt: new Date().toISOString(),
          },
        ]);
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'خطا در پردازش تصویر', 'error');
      }
    }
    e.target.value = '';
  };

  const handleResetDraft = () => {
    localStorage.removeItem(DRAFT_KEY);
    setSpecs({ machineType: 'CNC روتر' });
    setStatusId('overhauling');
    setNotes('');
    setPhotoDirectoryPath('');
    setPhotos([]);
    setCoverPhotoId(undefined);
    setErrors({});
    setHasRestoredDraft(false);
    addToast('پیش‌نویس فرم پاک شد.', 'info');
  };

  const handleSave = async () => {
    if (!validateStep1()) {
      setStep(1);
      return;
    }
    setSaving(true);
    try {
      const model = String(specs.model || '').trim();
      const brand = String(specs.brand || '').trim();
      const machineType = String(specs.machineType || 'سایر');
      const resolvedCoverId =
        coverPhotoId && photos.some((p) => p.id === coverPhotoId)
          ? coverPhotoId
          : photos[0]?.id;

      if (editingMachine) {
        await updateMachine(
          editingMachine.id,
          {
            model,
            brand,
            machineType,
            statusId,
            specs,
            photos,
            coverPhotoId: resolvedCoverId,
            notes,
            photoDirectoryPath: photoDirectoryPath.trim() || undefined,
          },
          'ویرایش مشخصات دستگاه'
        );
        addToast('تغییرات دستگاه ذخیره شد.', 'success');
      } else {
        await addMachine({
          model,
          brand,
          machineType,
          statusId,
          specs,
          photos,
          coverPhotoId: resolvedCoverId,
          previewPhotoIds: resolvedCoverId ? [resolvedCoverId] : undefined,
          photoDirectoryPath: photoDirectoryPath.trim() || undefined,
          overhaulLogs: [],
          documents: [],
          statusHistory: [
            {
              id: `sh_${Date.now()}`,
              fromStatusId: null,
              toStatusId: statusId,
              changedAt: new Date().toISOString(),
              note: 'ثبت اولیه دستگاه',
            },
          ],
          notes,
        });
        localStorage.removeItem(DRAFT_KEY);
      }
      closeMachineForm();
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات دستگاه. لطفاً دوباره تلاش کنید.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const renderFieldInput = (field: FieldDefinition) => {
    const val = specs[field.key];
    const commonClass =
      'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]';

    if (field.type === 'dropdown') {
      return (
        <select
          value={String(val || '')}
          onChange={(e) => setFieldValue(field.key, e.target.value)}
          className={commonClass}
        >
          <option value="">انتخاب کنید...</option>
          {(field.options || []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (field.type === 'yes-no') {
      return (
        <select
          value={val === true ? 'yes' : val === false ? 'no' : ''}
          onChange={(e) => setFieldValue(field.key, e.target.value === 'yes')}
          className={commonClass}
        >
          <option value="">نامشخص</option>
          <option value="yes">بله</option>
          <option value="no">خیر</option>
        </select>
      );
    }

    if (field.type === 'multi-select') {
      const selectedArr = Array.isArray(val) ? val : [];
      return (
        <div className="flex flex-wrap gap-1.5">
          {(field.options || []).map((opt) => {
            const active = selectedArr.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  const next = active
                    ? selectedArr.filter((x) => x !== opt)
                    : [...selectedArr, opt];
                  setFieldValue(field.key, next);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                  active
                    ? 'bg-[var(--rcg-accent)] text-white border-[var(--rcg-accent)]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <input
        type={field.type === 'number' || field.type === 'price' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'}
        value={val !== undefined && val !== null ? String(val) : ''}
        onChange={(e) =>
          setFieldValue(
            field.key,
            field.type === 'number' || field.type === 'price' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value
          )
        }
        placeholder={field.unit ? `واحد: ${field.unit}` : undefined}
        className={`${commonClass} ${field.type === 'number' || field.type === 'price' ? 'font-mono-num' : ''}`}
      />
    );
  };

  const stepHints: Record<1 | 2 | 3 | 4, string> = {
    1: 'اطلاعات هویتی و برند دستگاه را مشخص کنید. پیش‌نویس فرم به‌صورت خودکار ذخیره می‌شود.',
    2: 'مشخصات فنی را وارد کنید یا از دکمه تکمیل هوشمند برای پرکردن خودکار فیلدهای خالی استفاده نمایید.',
    3: 'وضعیت فعلی در کارگاه، قیمت خرید و فروش پیشنهادی و یادداشت تحویل را ثبت کنید.',
    4: 'تصاویر قبل/بعد از اورهال یا مسیر پوشه درایو دستگاه را اضافه کنید.',
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header & 4-Step Visual Stepper */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingMachine ? `ویرایش ${editingMachine.model}` : 'ثبت دستگاه صنعتی جدید'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{stepHints[step]}</p>
            </div>
            <button
              type="button"
              onClick={closeMachineForm}
              title="بستن"
              aria-label="بستن"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { n: 1, t: 'اطلاعات پایه' },
              { n: 2, t: 'مشخصات فنی' },
              { n: 3, t: 'وضعیت و قیمت' },
              { n: 4, t: 'تصاویر و یادداشت' },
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
                    className={`w-5 h-5 rounded-full text-xs font-bold font-mono-num flex items-center justify-center shrink-0 ${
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
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {step === 1 && (
            <>
              {!editingMachine && hasRestoredDraft && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-800 dark:text-amber-200 font-medium">
                    پیش‌نویس ذخیره‌شده قبلی بازیابی شد.
                  </span>
                  <button
                    type="button"
                    onClick={handleResetDraft}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-200 font-semibold hover:bg-amber-100/60 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>پاک کردن پیش‌نویس</span>
                  </button>
                </div>
              )}
              {!editingMachine && presets.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    انتخاب سریع قالب نوع دستگاه
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {presets.map((p) => {
                      const active = specs.machineType === p.machineType;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => applyPreset(p.id)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[var(--rcg-accent)] bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)]'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]'
                          }`}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {basicFields.map((f) => (
                  <div key={f.id}>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {f.label} {f.required ? '*' : ''}
                    </label>
                    {renderFieldInput(f)}
                    {f.key === 'brand' && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {COMMON_BRANDS.map((brandName) => (
                          <button
                            key={brandName}
                            type="button"
                            onClick={() => setFieldValue('brand', brandName)}
                            className={`px-2 py-0.5 rounded-md border text-xs transition-colors ${
                              specs.brand === brandName
                                ? 'border-[var(--rcg-accent)] bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)] font-semibold'
                                : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            {brandName}
                          </button>
                        ))}
                      </div>
                    )}
                    {errors[f.key] && (
                      <p className="mt-1 text-xs text-rose-500 font-medium">{errors[f.key]}</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 dark:text-slate-200 min-w-0 flex-1">
                    <div className="font-bold">تکمیل هوشمند مشخصات از تصویر پلاک یا وب</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      فقط فیلدهای خالی را با تایید شما پیشنهاد می‌دهد و اطلاعات قبلی تغییر نمی‌کند.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-[var(--rcg-accent)] whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4 text-[var(--rcg-accent)]" />
                      <span>
                        {photos.length > 0
                          ? `آپلود عکس (${toPersianDigits(photos.length)})`
                          : 'آپلود عکس'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => handlePhotoSelect(e, 'after')}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={runSpecLookup}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-3.5 py-2 text-xs font-bold whitespace-nowrap"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>پیشنهاد با AI</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5">
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  تکمیل خودکار فیلدهای خالی از روی {photos.length > 0 ? `${toPersianDigits(photos.length)} تصویر و ` : ''}منابع اینترنتی
                </span>
                <button
                  type="button"
                  onClick={runSpecLookup}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--rcg-primary)] text-white px-3 py-1.5 text-xs font-semibold hover:opacity-95 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#FF7A1A]" />
                  <span>تکمیل خودکار با AI</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {techFields.map((f) => (
                  <div key={f.id} className={f.key === 'description' ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {f.label} {f.unit ? `(${f.unit})` : ''}
                    </label>
                    {renderFieldInput(f)}
                    {f.key === 'workingDimensions' && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {DIMENSION_PRESETS.map((dim) => (
                          <button
                            key={dim}
                            type="button"
                            onClick={() => setFieldValue('workingDimensions', dim)}
                            className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-mono-num text-slate-500 hover:border-[var(--rcg-accent)]"
                          >
                            {dim}
                          </button>
                        ))}
                      </div>
                    )}
                    {f.key === 'motorPower' && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {MOTOR_PRESETS.map((pwr) => (
                          <button
                            key={pwr}
                            type="button"
                            onClick={() => setFieldValue('motorPower', pwr)}
                            className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-500 hover:border-[var(--rcg-accent)]"
                          >
                            {pwr}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  وضعیت فعلی دستگاه در کارگاه
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {statuses.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatusId(st.id)}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-right transition-colors ${
                        statusId === st.id
                          ? 'border-[var(--rcg-accent)] bg-blue-50/60 dark:bg-blue-950/30 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {financialFields.map((f) => (
                  <div key={f.id}>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {f.label} ({settings.currency === 'rial' ? 'ریال' : 'تومان'})
                    </label>
                    {renderFieldInput(f)}
                  </div>
                ))}
              </div>

              {estimatedMargin !== null && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">حاشیه ناخالص برآوردی (پیش از هزینه اورهال):</span>
                  <span
                    className={`font-bold font-mono-num ${
                      estimatedMargin >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                    }`}
                  >
                    {formatPrice(estimatedMargin, settings.currency)}
                  </span>
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    یادداشت داخلی کارگاه و شرایط تحویل
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {WORKSHOP_NOTE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setNotes((prev) => (prev.trim() ? `${prev.trim()} — ${preset}` : preset))
                      }
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="نکات فنی، لوازم جانبی همراه دستگاه، شرایط تسویه و تحویل..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <FolderOpen className="w-4 h-4 text-amber-500" />
                  <span>آدرس دایرکتوری یا لینک پوشه عکس‌های دستگاه (اختیاری)</span>
                </label>
                <input
                  dir="ltr"
                  type="text"
                  value={photoDirectoryPath}
                  onChange={(e) => setPhotoDirectoryPath(e.target.value)}
                  placeholder="D:\RCG-Photos\Homag-KL78  یا  لینک پوشه گوگل درایو"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  پس از ثبت، در پروفایل دستگاه می‌توانید پوشه‌بندی و تصاویر داخل این دایرکتوری را ببینید و عکس‌های اسلاید کارت را انتخاب کنید.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-4 cursor-pointer hover:border-[var(--rcg-accent)] transition-colors text-center">
                  <Upload className="w-5 h-5 text-amber-500" />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    آپلود تصاویر «قبل از اورهال»
                  </span>
                  <span className="text-xs text-slate-400">فشرده‌سازی خودکار پیش از ذخیره</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => handlePhotoSelect(e, 'before')}
                    className="hidden"
                  />
                </label>

                <label className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-4 cursor-pointer hover:border-[var(--rcg-accent)] transition-colors text-center">
                  <Camera className="w-5 h-5 text-emerald-500" />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    آپلود تصاویر «بعد از اورهال»
                  </span>
                  <span className="text-xs text-slate-400">پشتیبانی از دوربین و انتخاب چندتایی</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    onChange={(e) => handlePhotoSelect(e, 'after')}
                    className="hidden"
                  />
                </label>
              </div>

              {photos.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {photos.map((p, idx) => {
                    const isCover = (coverPhotoId || photos[0]?.id) === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`relative rounded-xl overflow-hidden aspect-square border ${
                          isCover
                            ? 'border-amber-500 ring-2 ring-amber-400/40'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {(p.thumbnailUrl || p.url || '').trim() ? (
                          <img src={(p.thumbnailUrl || p.url).trim()} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-400 px-2 text-center">
                            {p.name || 'بدون پیش‌نمایش'}
                          </div>
                        )}
                        <span className="absolute bottom-1 right-1 bg-black/70 text-white text-[11px] px-1.5 py-0.5 rounded">
                          {p.category === 'before' ? 'قبل' : 'بعد'}
                          {isCover || idx === 0 && !coverPhotoId ? ' · کاور' : ''}
                        </span>
                        <div className="absolute top-1 left-1 right-1 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              setCoverPhotoId(p.id);
                              addToast('به عنوان تصویر اصلی کارت انتخاب شد.', 'info');
                            }}
                            className={`rounded-full p-1 transition-colors ${
                              isCover ? 'bg-amber-500 text-white' : 'bg-black/60 text-white hover:bg-amber-500'
                            }`}
                            title="تنظیم به عنوان تصویر اصلی"
                            aria-label="تنظیم به عنوان تصویر اصلی"
                          >
                            <Star className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPhotos((prev) => {
                                const next = prev.filter((x) => x.id !== p.id);
                                if (coverPhotoId === p.id) {
                                  setCoverPhotoId(next[0]?.id);
                                }
                                return next;
                              })
                            }
                            className="bg-rose-600 text-white rounded-full p-1"
                            title="حذف تصویر"
                            aria-label="حذف تصویر"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={closeMachineForm}
              disabled={saving}
              className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <span>انصراف</span>
            </button>
            {editingMachine && step < 4 && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap"
              >
                <Check className={`w-4 h-4 ${saving ? 'animate-pulse' : ''}`} />
                <span>{saving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}</span>
              </button>
            )}
            {step < 4 ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 1 && !validateStep1()) return;
                  setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-bold hover:opacity-95 whitespace-nowrap"
              >
                <span>مرحله بعد</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap"
              >
                <Check className={`w-4 h-4 ${saving ? 'animate-pulse' : ''}`} />
                <span>
                  {saving ? 'در حال ذخیره...' : editingMachine ? 'ذخیره تغییرات' : 'ثبت نهایی دستگاه'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      <SpecLookupConfirmModal
        open={lookupOpen}
        loading={lookupLoading}
        error={lookupError}
        machineSummary={{
          model: String(specs.model || ''),
          brand: String(specs.brand || ''),
          machineType: String(specs.machineType || ''),
          year: specs.year as string | number | undefined,
        }}
        fields={fields}
        preservedCount={countPreservedUserFields(fields, specs)}
        result={lookupResult}
        onRetry={runSpecLookup}
        onConfirm={handleConfirmSpecLookup}
        onClose={() => setLookupOpen(false)}
      />
    </div>
  );
};
