import React, { useState } from 'react';
import { Check, CheckCircle2, X } from 'lucide-react';
import { Machine } from '../../types';

interface SoldInfoModalProps {
  machine: Machine | null;
  onClose: () => void;
  onConfirm: (details: { price: number; buyer: string; date: string; note?: string }) => void;
}

const DELIVERY_NOTE_PRESETS = [
  'تسویه کامل نقدی و تحویل',
  'ارسال با باربری و گارانتی راه‌اندازی',
  'نصب و راه‌اندازی در محل خریدار',
];

export const SoldInfoModal: React.FC<SoldInfoModalProps> = ({ machine, onClose, onConfirm }) => {
  const [price, setPrice] = useState<string>(
    machine?.specs.salePrice ? String(machine.specs.salePrice) : ''
  );
  const [buyer, setBuyer] = useState<string>(machine?.soldInfo?.buyer || '');
  const [date, setDate] = useState<string>(
    machine?.soldInfo?.date || new Date().toISOString().slice(0, 10)
  );
  const [note, setNote] = useState<string>('');

  if (!machine) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({
      price: Number(price) || 0,
      buyer: buyer.trim() || 'خریدار ثبت‌نشده',
      date,
      note: note.trim() || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">ثبت اطلاعات فروش دستگاه</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{machine.model}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          با ثبت فروش نهایی، سود خالص دستگاه در داشبورد محاسبه شده و وضعیت آن به «فروخته‌شده» تغییر می‌یابد.
        </p>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              قیمت نهایی فروش (تومان) *
            </label>
            <input
              type="number"
              required
              min={0}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="مثال: 1850000000"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              نام خریدار / مجموعه *
            </label>
            <input
              type="text"
              required
              value={buyer}
              onChange={(e) => setBuyer(e.target.value)}
              placeholder="نام شخص یا کارگاه خریدار"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                تاریخ فروش
              </label>
              <button
                type="button"
                onClick={() => setDate(new Date().toISOString().slice(0, 10))}
                className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]"
              >
                امروز
              </button>
            </div>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              یادداشت تحویل و شرایط تسویه (اختیاری)
            </label>
            <div className="flex flex-wrap gap-1 mb-1.5">
              {DELIVERY_NOTE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNote(preset)}
                  className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]"
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="توضیحات تحویل، باربری یا گارانتی..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <span>انصراف</span>
          </button>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>ثبت فروش نهایی</span>
          </button>
        </div>
      </form>
    </div>
  );
};
