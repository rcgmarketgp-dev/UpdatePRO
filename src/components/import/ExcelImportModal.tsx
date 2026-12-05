import React, { useState } from 'react';
import {
  X,
  Upload,
  Download,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Layers,
  Columns3,
  RefreshCw,
  Check,
  CheckSquare,
  ChevronRight,
  ChevronLeft,
  Plus,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  downloadImportTemplate,
  parseExcelWorkbook,
  ParsedWorkbook,
  suggestFieldMapping,
} from '../../services/excelService';
import { FieldDefinition, Machine } from '../../types';
import { toPersianDigits } from '../../utils/jalali';

export const ExcelImportModal: React.FC = () => {
  const {
    excelImportOpen,
    setExcelImportOpen,
    fields,
    setFields,
    machines,
    addMachine,
    updateMachine,
    addToast,
  } = useAppStore();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [duplicateStrategy, setDuplicateStrategy] = useState<'skip' | 'update' | 'create'>('skip');
  const [progress, setProgress] = useState(0);
  const [importing, setImporting] = useState(false);

  if (!excelImportOpen) return null;

  const activeSheetData = workbook && selectedSheet ? workbook.sheets[selectedSheet] : undefined;
  const excelHeaders = activeSheetData?.headers || [];
  const excelRows = activeSheetData?.rows || [];

  const resetAndClose = () => {
    setStep(1);
    setWorkbook(null);
    setSelectedSheet('');
    setSelectedColumns([]);
    setMapping({});
    setProgress(0);
    setImporting(false);
    setExcelImportOpen(false);
  };

  const selectSheet = (wb: ParsedWorkbook, sheetName: string) => {
    setSelectedSheet(sheetName);
    const data = wb.sheets[sheetName];
    const headers = data?.headers || [];
    setSelectedColumns(headers);
    setMapping(suggestFieldMapping(headers, fields));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsedWb = await parseExcelWorkbook(file);
      if (parsedWb.sheetNames.length === 0) {
        addToast('فایل اکسل هیچ شیت معتبری ندارد.', 'warning');
        return;
      }
      // Prefer first non-empty sheet
      const firstNonEmpty =
        parsedWb.sheetNames.find((n) => parsedWb.sheets[n].headers.length > 0) ||
        parsedWb.sheetNames[0];
      setWorkbook(parsedWb);
      selectSheet(parsedWb, firstNonEmpty);
    } catch {
      addToast('خطا در خواندن فایل اکسل / CSV', 'error');
    }
    e.target.value = '';
  };

  const toggleColumn = (col: string) => {
    setSelectedColumns((prev) =>
      prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
    );
  };

  const handleCreateFieldFromColumn = async (excelCol: string) => {
    const key = `excel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 4)}`;
    const newField: FieldDefinition = {
      id: `f_${Date.now()}`,
      key,
      label: excelCol,
      type: 'text',
      visible: true,
      order: fields.length,
      category: 'custom',
    };
    await setFields([...fields, newField]);
    setMapping((prev) => ({ ...prev, [excelCol]: key }));
    addToast(`فیلد جدید «${excelCol}» ایجاد و نگاشت شد.`, 'success');
  };

  // Compute preview rows with duplicate + validation info using ONLY selected columns
  const previewRows = excelRows.map((row, idx) => {
    const specs: Record<string, string | number> = {};
    selectedColumns.forEach((col) => {
      const fieldKey = mapping[col];
      if (!fieldKey) return;
      const raw = row[col] || '';
      const f = fields.find((x) => x.key === fieldKey);
      if (raw !== '' && (f?.type === 'number' || f?.type === 'price')) {
        const n = Number(raw.replace(/,/g, ''));
        specs[fieldKey] = Number.isNaN(n) ? raw : n;
      } else if (raw !== '') {
        specs[fieldKey] = raw;
      }
    });

    const model = String(specs.model || '').trim();
    const serial = String(specs.serialNumber || '').trim();
    const errors: string[] = [];
    if (!model) errors.push('مدل دستگاه خالی است');

    const duplicateMatch: Machine | undefined = machines.find(
      (m) =>
        !m.isDeleted &&
        m.model.toLowerCase() === model.toLowerCase() &&
        (!serial || String(m.specs.serialNumber || '').toLowerCase() === serial.toLowerCase())
    );

    return { index: idx + 1, specs, model, errors, duplicateMatch };
  });

  const handleRunImport = async () => {
    const validRows = previewRows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      addToast('هیچ ردیف معتبری برای ورود وجود ندارد.', 'warning');
      return;
    }

    setStep(4);
    setImporting(true);
    let done = 0;

    for (const row of validRows) {
      if (row.duplicateMatch) {
        if (duplicateStrategy === 'skip') {
          done++;
          setProgress(Math.round((done / validRows.length) * 100));
          continue;
        }
        if (duplicateStrategy === 'update') {
          await updateMachine(
            row.duplicateMatch.id,
            {
              model: row.model,
              brand: String(row.specs.brand || row.duplicateMatch.brand),
              machineType: String(row.specs.machineType || row.duplicateMatch.machineType),
              specs: { ...row.duplicateMatch.specs, ...row.specs },
            },
            'بروزرسانی از فایل اکسل'
          );
          done++;
          setProgress(Math.round((done / validRows.length) * 100));
          continue;
        }
      }

      await addMachine({
        model: row.model,
        brand: String(row.specs.brand || ''),
        machineType: String(row.specs.machineType || 'سایر'),
        statusId: 'overhauling',
        specs: row.specs,
        photos: [],
        overhaulLogs: [],
        documents: [],
        statusHistory: [
          {
            id: `sh_${Date.now()}_${done}`,
            fromStatusId: null,
            toStatusId: 'overhauling',
            changedAt: new Date().toISOString(),
            note: 'ورود گروهی از فایل اکسل',
          },
        ],
        notes: '',
      });

      done++;
      setProgress(Math.round((done / validRows.length) * 100));
    }

    setImporting(false);
    addToast(`ورود گروهی ${toPersianDigits(validRows.length)} ردیف به پایان رسید.`, 'success');
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-5xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92vh]">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                ورود گروهی دستگاه‌ها از اکسل و CSV
              </h2>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              title="بستن"
              aria-label="بستن"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { n: 1, t: 'انتخاب فایل و شیت' },
              { n: 2, t: 'نگاشت فیلدها' },
              { n: 3, t: 'بررسی نهایی' },
              { n: 4, t: 'ورود اطلاعات' },
            ].map((s) => {
              const isActive = step === s.n;
              const isCompleted = step > s.n;
              return (
                <div
                  key={s.n}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs transition-colors ${
                    isActive
                      ? 'border-[var(--rcg-accent)] bg-blue-50/70 dark:bg-blue-950/30 text-[var(--rcg-accent)] font-bold'
                      : isCompleted
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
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
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {step === 1 && !workbook && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs">
                  <div className="font-bold text-slate-800 dark:text-slate-100">فایل نمونه آماده اکسل</div>
                  <div className="text-slate-500 mt-0.5">
                    شامل تمام سرستون‌های فعلی و یک ردیف نمونه برای شروع سریع
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => downloadImportTemplate(fields)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="w-4 h-4 text-[var(--rcg-accent)]" />
                  <span>دانلود فایل نمونه اکسل</span>
                </button>
              </div>

              <label className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-12 cursor-pointer hover:border-[var(--rcg-accent)] transition-colors">
                <Upload className="w-8 h-8 text-[var(--rcg-accent)]" />
                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  فایل .xlsx، .xls یا .csv را انتخاب کنید
                </span>
                <span className="text-xs text-slate-400">
                  بلافاصله پیش‌نمایش شیت‌ها و ستون‌های فایل نمایش داده می‌شود
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {step === 1 && workbook && (
            <div className="space-y-4">
              {/* File info & Re-upload */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span className="font-bold text-slate-900 dark:text-white">{workbook.fileName}</span>
                  <span className="text-slate-500">
                    ({toPersianDigits(workbook.sheetNames.length)} شیت · {toPersianDigits(excelRows.length)} ردیف در شیت فعال)
                  </span>
                </div>
                <label
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
                  <span>انتخاب فایل دیگر</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Sheet Tabs Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <Layers className="w-4 h-4 text-[var(--rcg-accent)]" />
                  <span>انتخاب شیت (Sheet) مورد نظر:</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {workbook.sheetNames.map((sheetName) => {
                    const sheetInfo = workbook.sheets[sheetName];
                    const active = selectedSheet === sheetName;
                    return (
                      <button
                        key={sheetName}
                        type="button"
                        onClick={() => selectSheet(workbook, sheetName)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-[var(--rcg-primary)] text-white border-[var(--rcg-primary)]'
                            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {sheetName} ({toPersianDigits(sheetInfo?.rows.length || 0)})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Column Selection Checkboxes */}
              <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Columns3 className="w-4 h-4 text-[var(--rcg-accent)]" />
                    <span>
                      انتخاب ستون‌های مورد نظر برای آپلود ({toPersianDigits(selectedColumns.length)} از {toPersianDigits(excelHeaders.length)} ستون):
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedColumns(excelHeaders)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>انتخاب همه ستون‌ها</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedColumns([])}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>لغو انتخاب همه</span>
                    </button>
                  </div>
                </div>

                {excelHeaders.length === 0 ? (
                  <p className="text-xs text-amber-600 py-2">این شیت خالی است و ستونی ندارد.</p>
                ) : (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {excelHeaders.map((col) => {
                      const checked = selectedColumns.includes(col);
                      return (
                        <label
                          key={col}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-[var(--rcg-accent)] bg-blue-50/70 dark:bg-blue-950/40 text-slate-900 dark:text-white font-semibold'
                              : 'border-slate-200 dark:border-slate-700 text-slate-400 bg-slate-50 dark:bg-slate-950'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleColumn(col)}
                            className="accent-[var(--rcg-accent)]"
                          />
                          <span>{col}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live File Data Preview Table */}
              {excelHeaders.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      پیش‌نمایش زنده محتوای شیت «{selectedSheet}»
                    </span>
                    <span className="text-[11px] text-slate-400">
                      نمایش {toPersianDigits(Math.min(20, excelRows.length))} ردیف اول
                    </span>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl max-h-64">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="p-2.5 text-slate-400 w-10">#</th>
                          {excelHeaders.map((col) => {
                            const active = selectedColumns.includes(col);
                            return (
                              <th
                                key={col}
                                className={`p-2.5 whitespace-nowrap font-bold ${
                                  active
                                    ? 'text-slate-900 dark:text-white'
                                    : 'text-slate-300 dark:text-slate-600 line-through'
                                }`}
                              >
                                {col}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {excelRows.length === 0 ? (
                          <tr>
                            <td colSpan={excelHeaders.length + 1} className="p-6 text-center text-slate-400">
                              ردیفی در این شیت یافت نشد.
                            </td>
                          </tr>
                        ) : (
                          excelRows.slice(0, 20).map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="p-2.5 font-mono-num text-slate-400">{toPersianDigits(idx + 1)}</td>
                              {excelHeaders.map((col) => {
                                const active = selectedColumns.includes(col);
                                return (
                                  <td
                                    key={col}
                                    className={`p-2.5 whitespace-nowrap max-w-[200px] truncate ${
                                      active
                                        ? 'text-slate-700 dark:text-slate-200'
                                        : 'text-slate-300 dark:text-slate-700 opacity-50'
                                    }`}
                                  >
                                    {row[col] || '—'}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                فقط ستون‌های انتخاب‌شده ({toPersianDigits(selectedColumns.length)} ستون) به فیلدهای برنامه متصل می‌شوند.
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {selectedColumns.map((col) => (
                  <div key={col} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-100">{col}</span>
                      {excelRows[0]?.[col] && (
                        <span className="mr-2 text-[11px] text-slate-400">
                          (نمونه: {excelRows[0][col].slice(0, 28)})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={mapping[col] || ''}
                        onChange={(e) => setMapping((p) => ({ ...p, [col]: e.target.value }))}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5"
                      >
                        <option value="">نادیده گرفتن این ستون</option>
                        {fields.map((f) => (
                          <option key={f.id} value={f.key}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      {!mapping[col] && (
                        <button
                          type="button"
                          onClick={() => handleCreateFieldFromColumn(col)}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950 text-[var(--rcg-accent)] text-[11px] font-semibold hover:bg-blue-100 dark:hover:bg-blue-900 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>ایجاد فیلد جدید</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-3.5 text-xs">
                <span className="font-semibold">رفتار در برخورد با دستگاه تکراری (مدل + سریال):</span>
                <div className="flex items-center gap-2">
                  {[
                    { id: 'skip', label: 'رد کردن تکراری‌ها' },
                    { id: 'update', label: 'بروزرسانی موجودی' },
                    { id: 'create', label: 'ثبت ردیف جدید' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDuplicateStrategy(opt.id as typeof duplicateStrategy)}
                      className={`px-3 py-1.5 rounded-lg font-semibold ${
                        duplicateStrategy === opt.id
                          ? 'bg-[var(--rcg-primary)] text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl max-h-72">
                <table className="w-full table-fixed text-right text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                    <tr>
                      <th className="p-2.5 w-12">ردیف</th>
                      <th className="p-2.5 w-1/4">مدل دستگاه</th>
                      <th className="p-2.5 w-1/5">برند</th>
                      <th className="p-2.5">وضعیت بررسی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {previewRows.map((r) => (
                      <tr key={r.index} className={r.errors.length > 0 ? 'bg-rose-50/70 dark:bg-rose-950/30' : ''}>
                        <td className="p-2.5 font-mono-num">{toPersianDigits(r.index)}</td>
                        <td className="p-2.5 font-semibold break-words">{r.model || '—'}</td>
                        <td className="p-2.5 break-words">{String(r.specs.brand || '—')}</td>
                        <td className="p-2.5 break-words">
                          {r.errors.length > 0 ? (
                            <span className="text-rose-600 flex items-center gap-1 flex-wrap">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{r.errors.join('، ')}</span>
                            </span>
                          ) : r.duplicateMatch ? (
                            <span className="text-amber-600 font-medium">تکراری در انبار</span>
                          ) : (
                            <span className="text-emerald-600 flex items-center gap-1 flex-wrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>آماده ثبت</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="py-10 space-y-4 text-center">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {importing ? 'در حال ثبت دستگاه‌ها، ایجاد پوشه درایو و همگام‌سازی شیت...' : 'ورود گروهی با موفقیت تکمیل شد'}
              </div>
              <div className="w-full max-w-md mx-auto h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[var(--rcg-accent)] transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="text-xs font-mono-num font-bold text-[var(--rcg-accent)]">
                {toPersianDigits(progress)}٪
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
          <div>
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ChevronRight className="w-4 h-4" />
                <span>مرحله قبل</span>
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ChevronRight className="w-4 h-4" />
                <span>مرحله قبل</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {step < 4 && (
              <button
                type="button"
                onClick={resetAndClose}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <span>انصراف</span>
              </button>
            )}
            {step === 1 && workbook && (
              <button
                type="button"
                disabled={selectedColumns.length === 0 || excelRows.length === 0}
                onClick={() => setStep(2)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-bold disabled:opacity-50 whitespace-nowrap"
              >
                <span>مرحله بعد ({toPersianDigits(selectedColumns.length)} ستون)</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-bold hover:opacity-95 whitespace-nowrap"
              >
                <span>بررسی نهایی</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                onClick={handleRunImport}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>
                  شروع ورود ({toPersianDigits(previewRows.filter((r) => r.errors.length === 0).length)} دستگاه)
                </span>
              </button>
            )}
            {step === 4 && !importing && (
              <button
                type="button"
                onClick={resetAndClose}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>بستن و مشاهده لیست</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
