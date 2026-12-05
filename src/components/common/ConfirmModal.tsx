import React, { useState } from 'react';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export const ConfirmModal: React.FC = () => {
  const confirmDialog = useAppStore((s) => s.confirmDialog);
  const closeConfirm = useAppStore((s) => s.closeConfirm);
  const [busy, setBusy] = useState(false);

  if (!confirmDialog) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await confirmDialog.onConfirm();
    } finally {
      setBusy(false);
      closeConfirm();
    }
  };

  const confirmBtnClass =
    confirmDialog.tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : confirmDialog.tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-700 text-white'
      : 'bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                confirmDialog.tone === 'danger'
                  ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
                  : 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id="confirm-title" className="text-base font-bold text-slate-900 dark:text-white">
              {confirmDialog.title}
            </h3>
          </div>
          <button
            onClick={closeConfirm}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {confirmDialog.message}
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={closeConfirm}
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <span>{confirmDialog.cancelLabel || 'انصراف'}</span>
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors disabled:opacity-60 whitespace-nowrap ${confirmBtnClass}`}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{busy ? 'در حال انجام...' : confirmDialog.confirmLabel || 'تایید و ادامه'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
