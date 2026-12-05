import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { formatDate, toPersianDigits } from '../utils/jalali';

export const TrashPage: React.FC = () => {
  const { machines, settings, restoreMachine, permanentlyDeleteMachine, openConfirm } = useAppStore();
  const deletedMachines = machines.filter((m) => m.isDeleted);
  const canEdit = settings.userRole !== 'viewer';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
          سطل بازیافت ({toPersianDigits(deletedMachines.length)})
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          دستگاه‌های حذف‌شده تا زمان حذف دائمی در اینجا نگهداری می‌شوند و قابل بازیابی هستند.
        </p>
      </div>

      {deletedMachines.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center text-xs text-slate-400">
          سطل بازیافت خالی است.
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {deletedMachines.map((m) => (
            <div key={m.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{m.model}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {m.brand} · {m.machineType} · حذف در{' '}
                  {formatDate(m.deletedAt || m.updatedAt, settings.calendar, true)}
                </div>
              </div>

              {canEdit && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => restoreMachine(m.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>بازیابی دستگاه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openConfirm({
                        title: 'حذف دائمی از سیستم و گوگل درایو',
                        message: `آیا مطمئن هستید؟ دستگاه «${m.model}» به همراه ردیف گوگل شیت و پوشه درایو آن برای همیشه حذف می‌شود.`,
                        confirmLabel: 'حذف دائمی',
                        tone: 'danger',
                        onConfirm: () => permanentlyDeleteMachine(m.id),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 text-white font-semibold hover:bg-rose-700"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>حذف دائمی</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
