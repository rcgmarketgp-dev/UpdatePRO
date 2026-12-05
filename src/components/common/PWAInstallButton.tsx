import React, { useState } from 'react';
import { Check, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white hover:opacity-90 transition-opacity text-xs font-semibold whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-2' : 'px-3.5 py-2'
        }`}
        title="نصب اپلیکیشن روی دستگاه"
        aria-label="نصب اپلیکیشن روی دستگاه"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className={compact ? 'hidden xl:inline' : ''}>نصب اپ</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          title="نصب در آیفون و آیپد"
          aria-label="نصب در آیفون و آیپد"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span className="hidden xl:inline">نصب در آیفون</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  نصب RCG روی آیفون و آیپد
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="بستن"
                  aria-label="بستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs leading-6 text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside">
                <li>دکمه <strong>اشتراک‌گذاری (Share)</strong> در نوار پایین سافاری را بزنید.</li>
                <li>گزینه <strong>Add to Home Screen</strong> را انتخاب کنید.</li>
              </ol>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--rcg-accent-hover)]"
                >
                  <Check className="w-4 h-4" />
                  <span>متوجه شدم</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
