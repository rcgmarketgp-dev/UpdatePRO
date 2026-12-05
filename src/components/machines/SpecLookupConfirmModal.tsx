import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Check,
  X,
  ExternalLink,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
  CheckSquare,
} from 'lucide-react';
import { FieldDefinition } from '../../types';
import { SpecLookupResult } from '../../services/specLookupService';
import { toPersianDigits } from '../../utils/jalali';

interface SpecLookupConfirmModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  machineSummary: {
    model: string;
    brand: string;
    machineType: string;
    year?: string | number;
  };
  fields: FieldDefinition[];
  preservedCount: number;
  result: SpecLookupResult | null;
  onRetry: () => void;
  onConfirm: (approvedSpecs: Record<string, string | number | boolean | string[]>) => void;
  onClose: () => void;
}

export const SpecLookupConfirmModal: React.FC<SpecLookupConfirmModalProps> = ({
  open,
  loading,
  error,
  machineSummary,
  fields,
  preservedCount,
  result,
  onRetry,
  onConfirm,
  onClose,
}) => {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [draftValues, setDraftValues] = useState<
    Record<string, string | number | boolean | string[]>
  >({});

  useEffect(() => {
    if (!result) {
      setSelectedKeys([]);
      setDraftValues({});
      return;
    }
    const keys = Object.keys(result.specs);
    setSelectedKeys(keys);
    setDraftValues({ ...result.specs });
  }, [result]);

  if (!open) return null;

  const foundEntries = Object.entries(draftValues).filter(([key]) =>
    fields.some((f) => f.key === key)
  );

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleConfirm = () => {
    const approved: Record<string, string | number | boolean | string[]> = {};
    for (const key of selectedKeys) {
      if (draftValues[key] !== undefined && draftValues[key] !== null) {
        approved[key] = draftValues[key];
      }
    }
    onConfirm(approved);
  };

  return (
    <div
      className="fixed inset-0 z-[115] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-[#0B1F4B] text-white">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#FF7A1A]" />
            <div>
              <h3 className="text-sm font-extrabold">
                پیشنهاد مشخصات فنی با هوش مصنوعی (تحلیل تصویر و جستجوی اینترنت)
              </h3>
              <p className="text-[11px] text-blue-200 mt-0.5">
                {[
                  machineSummary.model,
                  machineSummary.brand,
                  machineSummary.machineType,
                  machineSummary.year ? `ساخت ${toPersianDigits(String(machineSummary.year))}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'تشخیص خودکار از روی تصاویر دستگاه'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10"
            title="بستن"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Strict preservation guarantee */}
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-3 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">
                فقط فیلدهای خالی با تایید شما تکمیل می‌شوند
              </div>
              <div className="text-[11px] opacity-90 mt-0.5">
                {preservedCount > 0
                  ? `${toPersianDigits(preservedCount)} فیلد که قبلاً توسط شما وارد شده بدون هیچ تغییری حفظ می‌شوند.`
                  : 'هیچ مقدار واردشده‌ای توسط کاربر بازنویسی نخواهد شد.'}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
              <div className="w-10 h-10 rounded-full border-3 border-[var(--rcg-accent)] border-t-transparent animate-spin" />
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                در حال تحلیل تصاویر دستگاه و جستجو در کاتالوگ سازنده و منابع معتبر صنعتی...
              </div>
              <p className="text-[11px] text-slate-400">
                استخراج مشخصات قطعی برای فیلدهای خالی پروفایل
              </p>
            </div>
          ) : error ? (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 p-4 text-xs text-rose-800 dark:text-rose-200 space-y-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 text-white px-3.5 py-2 text-xs font-semibold hover:bg-rose-700 whitespace-nowrap"
              >
                <RefreshCw className="w-4 h-4" />
                <span>تلاش مجدد</span>
              </button>
            </div>
          ) : foundEntries.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-xs text-slate-500">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                مشخصات قطعی جدیدی برای فیلدهای خالی این دستگاه یافت نشد.
              </p>
              <p>
                نام مدل یا برند را دقیق‌تر وارد کنید یا یک تصویر واضح از دستگاه و پلاک مشخصات اضافه نمایید.
              </p>
            </div>
          ) : (
            <>
              {result?.usedImageAnalysis && result.analyzedThumbnails && result.analyzedThumbnails.length > 0 && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20 p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <span className="font-bold text-blue-900 dark:text-blue-200">
                      تحلیل هوشمند تصویر فعال شد ({toPersianDigits(result.analyzedThumbnails.length)} تصویر بررسی گردید)
                    </span>
                    <div className="text-[11px] text-blue-700/80 dark:text-blue-300/80 mt-0.5">
                      ترکیب بررسی پلاک/بدنه دستگاه در تصویر و جستجو در منابع معتبر صنعتی
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {result.analyzedThumbnails
                      .filter((src) => Boolean(src && src.trim()))
                      .map((src, idx) => (
                        <img
                          key={idx}
                          src={src.trim()}
                          alt={`تصویر تحلیل‌شده ${idx + 1}`}
                          className="w-10 h-10 rounded-lg object-cover border border-blue-200 dark:border-blue-800"
                        />
                      ))}
                  </div>
                </div>
              )}

              {result?.note && (
                <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                  {result.note}
                </p>
              )}

              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  مقادیر پیشنهادی ({toPersianDigits(selectedKeys.length)} مورد انتخابی برای ثبت):
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(foundEntries.map(([k]) => k))}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>انتخاب همه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedKeys([])}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>لغو انتخاب</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {foundEntries.map(([key, val]) => {
                  const field = fields.find((f) => f.key === key);
                  if (!field) return null;
                  const checked = selectedKeys.includes(key);

                  return (
                    <div
                      key={key}
                      className={`p-3 rounded-xl border transition-colors ${
                        checked
                          ? 'border-[var(--rcg-accent)] bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 opacity-65'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-800 dark:text-slate-100">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleKey(key)}
                            className="accent-[var(--rcg-accent)] rounded w-4 h-4"
                          />
                          <span>
                            {field.label}
                            {field.unit ? (
                              <span className="text-slate-400 font-normal mr-1">
                                ({field.unit})
                              </span>
                            ) : null}
                          </span>
                        </label>
                      </div>

                      {field.type === 'yes-no' ? (
                        <select
                          disabled={!checked}
                          value={val ? 'true' : 'false'}
                          onChange={(e) =>
                            setDraftValues((prev) => ({
                              ...prev,
                              [key]: e.target.value === 'true',
                            }))
                          }
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                        >
                          <option value="true">بله</option>
                          <option value="false">خیر</option>
                        </select>
                      ) : (
                        <input
                          disabled={!checked}
                          type={field.type === 'number' ? 'number' : 'text'}
                          value={Array.isArray(val) ? val.join('، ') : String(val ?? '')}
                          onChange={(e) =>
                            setDraftValues((prev) => ({
                              ...prev,
                              [key]:
                                field.type === 'number'
                                  ? e.target.value === ''
                                    ? ''
                                    : Number(e.target.value)
                                  : field.type === 'multi-select'
                                  ? e.target.value
                                      .split(/[،,]/)
                                      .map((s) => s.trim())
                                      .filter(Boolean)
                                  : e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {result && result.sources.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[11px] font-bold text-slate-500 mb-2">
                    منابع اینترنتی بررسی‌شده:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 px-2.5 py-1 text-[11px] text-[var(--rcg-accent)] max-w-[260px]"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5 bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <span>انصراف</span>
          </button>
          <button
            type="button"
            disabled={loading || selectedKeys.length === 0}
            onClick={handleConfirm}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold disabled:opacity-50 whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>
              تایید و ثبت در فیلدهای خالی
              {selectedKeys.length > 0 ? ` (${toPersianDigits(selectedKeys.length)})` : ''}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
