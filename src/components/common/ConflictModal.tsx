import React from 'react';
import { Check, CloudDownload, GitCompare } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { formatDate } from '../../utils/jalali';

export const ConflictModal: React.FC = () => {
  const conflict = useAppStore((s) => s.conflict);
  const resolveConflict = useAppStore((s) => s.resolveConflict);
  const calendar = useAppStore((s) => s.settings.calendar);

  if (!conflict) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <GitCompare className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              تعارض در همگام‌سازی گوگل شیت
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              دستگاه «{conflict.localMachine.model}» همزمان در شیت تغییر کرده است.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
            <div className="font-bold text-slate-900 dark:text-white mb-1">نسخه فعلی دستگاه شما</div>
            <div className="text-slate-500 dark:text-slate-400">
              آخرین تغییر: {formatDate(conflict.localMachine.updatedAt, calendar, true)}
            </div>
            <div className="mt-2 text-slate-700 dark:text-slate-200">
              برند: {conflict.localMachine.brand || '—'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30">
            <div className="font-bold text-slate-900 dark:text-white mb-1">نسخه موجود در گوگل شیت</div>
            <div className="text-slate-500 dark:text-slate-400">
              آخرین تغییر: {formatDate(conflict.remoteMachine.updatedAt, calendar, true)}
            </div>
            <div className="mt-2 text-slate-700 dark:text-slate-200">
              برند: {conflict.remoteMachine.brand || '—'}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => resolveConflict('remote')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <CloudDownload className="w-4 h-4 text-[var(--rcg-accent)]" />
            <span>استفاده از نسخه گوگل شیت</span>
          </button>
          <button
            type="button"
            onClick={() => resolveConflict('local')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] text-white text-xs font-bold hover:bg-[var(--rcg-accent-hover)] transition-colors whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>نگهداری نسخه فعلی من</span>
          </button>
        </div>
      </div>
    </div>
  );
};
