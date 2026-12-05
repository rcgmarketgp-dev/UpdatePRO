import React, { useState } from 'react';
import {
  GripVertical,
  Eye,
  EyeOff,
  Trash2,
  Plus,
  BookmarkPlus,
  ArrowUp,
  ArrowDown,
  Save,
  LayoutGrid,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { FieldDefinition, FieldType } from '../types';

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'متنی',
  number: 'عددی',
  date: 'تاریخ',
  dropdown: 'لیست کشویی (تک‌انتخابی)',
  'multi-select': 'چند انتخابی',
  'yes-no': 'بله / خیر',
  price: 'قیمت / مبلغ',
  url: 'لینک (URL)',
};

const UNIT_PRESETS = ['mm', 'cm', 'kW', 'bar', 'm³/h', 'کیلوگرم'];

export const FieldManagerPage: React.FC = () => {
  const {
    fields,
    presets,
    settings,
    setFields,
    addPreset,
    deletePreset,
    openConfirm,
    addToast,
    openSettingsTab,
  } = useAppStore();

  const [draftFields, setDraftFields] = useState<FieldDefinition[]>(
    [...fields].sort((a, b) => a.order - b.order)
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<FieldType>('text');
  const [newUnit, setNewUnit] = useState('');
  const [newOptions, setNewOptions] = useState('');
  const [presetName, setPresetName] = useState('');
  const [presetType, setPresetType] = useState('CNC روتر');
  const [saving, setSaving] = useState(false);

  const canEdit = settings.userRole !== 'viewer';

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    const key = `custom_${Date.now().toString(36)}`;
    const field: FieldDefinition = {
      id: `f_${Date.now()}`,
      key,
      label: newLabel.trim(),
      type: newType,
      visible: true,
      order: draftFields.length,
      unit: newUnit.trim() || undefined,
      options:
        newType === 'dropdown' || newType === 'multi-select'
          ? newOptions
              .split('،')
              .join(',')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      category: 'custom',
    };
    setDraftFields((prev) => [...prev, field]);
    setNewLabel('');
    setNewUnit('');
    setNewOptions('');
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draftFields.length) return;
    const copy = [...draftFields];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setDraftFields(copy.map((f, i) => ({ ...f, order: i })));
  };

  const handleDrop = (dropIndex: number) => {
    if (dragIndex === null || dragIndex === dropIndex) return;
    const copy = [...draftFields];
    const [moved] = copy.splice(dragIndex, 1);
    copy.splice(dropIndex, 0, moved);
    setDraftFields(copy.map((f, i) => ({ ...f, order: i })));
    setDragIndex(null);
  };

  const handleSaveFields = async () => {
    const persist = async () => {
      setSaving(true);
      try {
        await setFields(draftFields);
        addToast('تغییرات ستون‌ها ذخیره شد.', 'success');
      } finally {
        setSaving(false);
      }
    };

    if (settings.spreadsheetId) {
      openConfirm({
        title: 'بروزرسانی ستون‌های گوگل شیت',
        message:
          'ذخیره این تغییرات باعث بروزرسانی ردیف سرستون‌ها و همگام‌سازی ردیف‌های گوگل شیت «RCG Machines» می‌شود. ادامه می‌دهید؟',
        confirmLabel: 'ذخیره و همگام‌سازی شیت',
        onConfirm: persist,
      });
    } else {
      await persist();
    }
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    addPreset({
      name: presetName.trim(),
      machineType: presetType,
      fieldKeys: draftFields.filter((f) => f.visible).map((f) => f.key),
    });
    setPresetName('');
  };

  const applyPreset = (fieldKeys: string[]) => {
    setDraftFields((prev) =>
      prev.map((f) => ({
        ...f,
        visible: f.isSystem || fieldKeys.includes(f.key),
      }))
    );
    addToast('چیدمان فیلدها بر اساس پکیج انتخابی تنظیم شد.', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            مدیریت ستون‌ها و فیلدهای پویا
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ستون‌های مشخصات فنی دستگاه‌ها را با کشیدن و رها کردن مرتب، ویرایش یا مخفی کنید و با گوگل شیت همگام سازید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
          <button
            type="button"
            onClick={() => openSettingsTab('catalog')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <LayoutGrid className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
            <span>تنظیمات کارت و وضعیت‌ها</span>
          </button>

          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveFields}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white font-semibold disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span>{saving ? 'در حال ذخیره...' : 'ذخیره و همگام‌سازی'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Field List */}
        <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {draftFields.map((field, index) => (
            <div
              key={field.id}
              draggable={canEdit}
              onDragStart={() => setDragIndex(index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDrop(index)}
              className={`p-3 flex flex-wrap items-center justify-between gap-2.5 transition-colors ${
                dragIndex === index ? 'bg-blue-50/50 dark:bg-blue-950/30' : ''
              }`}
            >
              <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto">
                <GripVertical className="w-4 h-4 text-slate-400 cursor-grab shrink-0" />
                <input
                  type="text"
                  disabled={!canEdit}
                  value={field.label}
                  onChange={(e) =>
                    setDraftFields((prev) =>
                      prev.map((x) => (x.id === field.id ? { ...x, label: e.target.value } : x))
                    )
                  }
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold flex-1 min-w-0"
                />
                <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                  {FIELD_TYPE_LABELS[field.type]}
                </span>
              </div>

              {(field.type === 'dropdown' || field.type === 'multi-select') && (
                <input
                  type="text"
                  disabled={!canEdit}
                  value={(field.options || []).join('، ')}
                  onChange={(e) =>
                    setDraftFields((prev) =>
                      prev.map((x) =>
                        x.id === field.id
                          ? {
                              ...x,
                              options: e.target.value
                                .split('،')
                                .join(',')
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            }
                          : x
                      )
                    )
                  }
                  placeholder="گزینه‌ها با کاما"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs w-full sm:w-44"
                />
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canEdit || index === 0}
                  onClick={() => handleMove(index, -1)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  title="انتقال به بالا"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!canEdit || index === draftFields.length - 1}
                  onClick={() => handleMove(index, 1)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  title="انتقال به پایین"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!canEdit || field.isSystem}
                  onClick={() =>
                    setDraftFields((prev) =>
                      prev.map((x) => (x.id === field.id ? { ...x, visible: !x.visible } : x))
                    )
                  }
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                  title={field.visible ? 'مخفی کردن ستون' : 'نمایش ستون'}
                >
                  {field.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
                {!field.isSystem && canEdit && (
                  <button
                    type="button"
                    onClick={() => setDraftFields((prev) => prev.filter((x) => x.id !== field.id))}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                    title="حذف فیلد"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add Field + Presets */}
        <div className="lg:col-span-4 space-y-4">
          {canEdit && (
            <form
              onSubmit={handleAddField}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
            >
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Plus className="w-4 h-4 text-[var(--rcg-accent)]" />
                  <span>افزودن ستون جدید</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ستون‌های سفارشی در فرم ثبت دستگاه، کارت کاتالوگ و گوگل شیت همگام می‌شوند.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  عنوان ستون *
                </label>
                <input
                  required
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="مثال: ظرفیت مخزن چسب"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  نوع داده
                </label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as FieldType)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {Object.entries(FIELD_TYPE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  واحد اندازه‌گیری (اختیاری)
                </label>
                <input
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  placeholder="مثال: mm، kW، لیتر"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {UNIT_PRESETS.map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => setNewUnit(unit)}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-xs font-mono-num text-slate-500 hover:border-[var(--rcg-accent)]"
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
              {(newType === 'dropdown' || newType === 'multi-select') && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    گزینه‌ها (با کاما یا ویرگول جدا کنید)
                  </label>
                  <input
                    value={newOptions}
                    onChange={(e) => setNewOptions(e.target.value)}
                    placeholder="گزینه اول، گزینه دوم، گزینه سوم"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
              )}
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>افزودن به لیست ستون‌ها</span>
                </button>
              </div>
            </form>
          )}

          {/* Presets */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BookmarkPlus className="w-4 h-4 text-[#FF7A1A]" />
                <span>پکیج‌های ستون بر اساس دسته</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                با انتخاب هر پکیج، ستون‌های فعال چیدمان سریع می‌شوند.
              </p>
            </div>
            <div className="space-y-2">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => applyPreset(p.fieldKeys)}
                    className="text-right font-semibold text-slate-700 dark:text-slate-200 hover:text-[var(--rcg-accent)] flex-1"
                  >
                    {p.name}
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => deletePreset(p.id)}
                      className="text-slate-400 hover:text-rose-500 p-1"
                      title="حذف پکیج"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {canEdit && (
              <form onSubmit={handleSavePreset} className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    نام پکیج جدید
                  </label>
                  <input
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="مثلاً پرس وکیوم"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    نوع دستگاه مرتبط
                  </label>
                  <input
                    value={presetType}
                    onChange={(e) => setPresetType(e.target.value)}
                    placeholder="نوع دستگاه"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-4 h-4 text-[#FF7A1A] shrink-0" />
                    <span>ذخیره پکیج جدید</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
