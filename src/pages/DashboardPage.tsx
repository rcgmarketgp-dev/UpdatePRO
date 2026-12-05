import React, { useMemo } from 'react';
import {
  Plus,
  ArrowUpLeft,
  Wrench,
  CheckCircle2,
  TrendingUp,
  Package,
  CalendarClock,
  FileSpreadsheet,
  Sun,
  Moon,
  Cpu,
  Eye,
  Maximize2,
  Zap,
  Globe,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { formatDate, formatNumber, formatPrice, toPersianDigits } from '../utils/jalali';
import { DriveImage } from '../components/common/DriveImage';

export const DashboardPage: React.FC = () => {
  const {
    machines,
    statuses,
    reminders,
    activityLog,
    settings,
    updateSettings,
    setActivePage,
    openMachineForm,
    setExcelImportOpen,
    toggleReminder,
  } = useAppStore();

  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);
  const canEdit = settings.userRole !== 'viewer';
  const isDark = settings.themeMode === 'dark';

  const stats = useMemo(() => {
    const total = activeMachines.length;
    const ready = activeMachines.filter((m) => m.statusId === 'ready').length;
    const overhauling = activeMachines.filter((m) => m.statusId === 'overhauling').length;
    const sold = activeMachines.filter((m) => m.statusId === 'sold');

    const inventoryValue = activeMachines
      .filter((m) => m.statusId !== 'sold')
      .reduce((sum, m) => sum + (Number(m.specs.salePrice) || Number(m.specs.purchasePrice) || 0), 0);

    const soldProfit = sold.reduce((sum, m) => {
      const sell = Number(m.soldInfo?.price || m.specs.salePrice || 0);
      const buy = Number(m.specs.purchasePrice || 0);
      const overhaulCost = m.overhaulLogs.reduce((acc, l) => acc + (Number(l.cost) || 0), 0);
      return sum + (sell - buy - overhaulCost);
    }, 0);

    const byTypeMap = new Map<string, number>();
    const byBrandMap = new Map<string, number>();
    activeMachines.forEach((m) => {
      const t = m.machineType || 'سایر';
      byTypeMap.set(t, (byTypeMap.get(t) || 0) + 1);
      const b = m.brand || 'نامشخص';
      byBrandMap.set(b, (byBrandMap.get(b) || 0) + 1);
    });

    const byType = Array.from(byTypeMap.entries()).sort((a, b) => b[1] - a[1]);
    const byBrand = Array.from(byBrandMap.entries()).sort((a, b) => b[1] - a[1]);

    return { total, ready, overhauling, soldCount: sold.length, inventoryValue, soldProfit, byType, byBrand };
  }, [activeMachines]);

  const pendingReminders = reminders.filter((r) => !r.completed).slice(0, 4);
  const recentMachines = activeMachines.slice(0, 4);

  return (
    <div className="space-y-4">
      {/* Slim Top Utility Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white whitespace-nowrap">
            داشبورد {settings.companyName}
          </h1>
          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            <span>کل: {toPersianDigits(stats.total)}</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              آماده: {toPersianDigits(stats.ready)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#FF7A1A] font-semibold">
              اورهال: {toPersianDigits(stats.overhauling)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => updateSettings({ themeMode: isDark ? 'light' : 'dark' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            title={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تیره'}
            aria-label="تغییر تم روشن و تیره"
          >
            {isDark ? (
              <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            )}
            <span>{isDark ? 'تم روشن' : 'تم تیره'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('machines')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Cpu className="w-3.5 h-3.5 text-[var(--rcg-accent)] shrink-0" />
            <span>فهرست دستگاه‌ها</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => setExcelImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>ورود اکسل</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              کل دستگاه‌های فعال
            </span>
            <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#1E6BFF] dark:text-blue-400 flex items-center justify-center shrink-0">
              <Package className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-extrabold font-mono-num text-slate-900 dark:text-white">
            {formatNumber(stats.total)} <span className="text-xs font-normal text-slate-500">دستگاه</span>
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
            <span>آماده فروش: {toPersianDigits(stats.ready)}</span>
            <span aria-hidden="true">·</span>
            <span>فروش: {toPersianDigits(stats.soldCount)}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              در حال اورهال (کارگاه)
            </span>
            <span className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-[#FF7A1A] flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-xl sm:text-2xl font-extrabold font-mono-num text-slate-900 dark:text-white">
            {formatNumber(stats.overhauling)} <span className="text-xs font-normal text-slate-500">دستگاه</span>
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-[#FF7A1A] font-medium truncate">
            در خط بازسازی و کنترل کیفیت
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              ارزش موجودی فعلی
            </span>
            <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-base sm:text-xl font-extrabold font-mono-num text-slate-900 dark:text-white truncate">
            {formatPrice(stats.inventoryValue, settings.currency)}
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
            بر اساس قیمت فروش پیشنهادی
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              سود خالص فروش‌ها
            </span>
            <span className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2 text-base sm:text-xl font-extrabold font-mono-num text-emerald-600 dark:text-emerald-400 truncate">
            {formatPrice(stats.soldProfit, settings.currency)}
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
            پس از کسر خرید و هزینه اورهال
          </div>
        </div>
      </div>

      {/* Charts + Reminders Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Distribution by Type & Brand */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              توزیع موجودی بر اساس نوع و برند دستگاه
            </h2>
            <button
              type="button"
              onClick={() => setActivePage('machines')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors whitespace-nowrap shrink-0"
            >
              <span>مشاهده همه</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">بر اساس نوع ماشین</div>
              {stats.byType.length === 0 ? (
                <div className="text-xs text-slate-400 py-3">داده‌ای ثبت نشده است</div>
              ) : (
                stats.byType.map(([type, count]) => {
                  const pct = Math.round((count / Math.max(1, stats.total)) * 100);
                  return (
                    <div key={type} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-200">{type}</span>
                        <span className="font-mono-num text-slate-500">
                          {toPersianDigits(count)} ({toPersianDigits(pct)}٪)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--rcg-accent)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">بر اساس برند سازنده</div>
              {stats.byBrand.length === 0 ? (
                <div className="text-xs text-slate-400 py-3">داده‌ای ثبت نشده است</div>
              ) : (
                stats.byBrand.slice(0, 6).map(([brand, count]) => {
                  const pct = Math.round((count / Math.max(1, stats.total)) * 100);
                  return (
                    <div key={brand} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-200">{brand}</span>
                        <span className="font-mono-num text-slate-500">
                          {toPersianDigits(count)} دستگاه
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0B1F4B] dark:bg-blue-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Service Reminders Widget */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#FF7A1A]" />
              <span>یادآورهای سرویس و اورهال</span>
            </h2>
            <button
              type="button"
              onClick={() => setActivePage('calendar')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors whitespace-nowrap shrink-0"
            >
              <span>تقویم کامل</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {pendingReminders.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-6">
              یادآور فعالی ثبت نشده است.
            </div>
          ) : (
            <div className="space-y-2 flex-1">
              {pendingReminders.map((rem) => {
                const m = machines.find((x) => x.id === rem.machineId);
                return (
                  <div
                    key={rem.id}
                    className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                  >
                    <input
                      type="checkbox"
                      checked={rem.completed}
                      onChange={() => toggleReminder(rem.id)}
                      className="mt-1 rounded border-slate-300 text-[var(--rcg-accent)]"
                      aria-label={rem.title}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {rem.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span className="truncate">{m?.model || 'دستگاه'}</span>
                        <span>·</span>
                        <span className="font-mono-num">{formatDate(rem.dueDate, settings.calendar)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Machines + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">آخرین دستگاه‌های ثبت‌شده</h2>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openMachineForm()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] px-3 py-1.5 text-xs font-bold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>ثبت دستگاه جدید</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActivePage('machines')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors whitespace-nowrap shrink-0"
              >
                <span>مدیریت فهرست</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {recentMachines.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                هنوز دستگاهی ثبت نشده است.
              </p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openMachineForm()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] px-3.5 py-2 text-xs font-bold text-white transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>ثبت دستگاه جدید</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recentMachines.map((m) => {
              const cover = m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0];
              const st = statuses.find((s) => s.id === m.statusId);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActivePage('profile', m.id)}
                  className="text-right group rounded-2xl border border-slate-200/90 dark:border-slate-800 p-2 hover:border-[var(--rcg-accent)] hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 bg-white dark:bg-slate-950/50 flex flex-col"
                >
                  <div className="relative h-36 w-full rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <DriveImage
                      src={cover?.url}
                      thumbnailUrl={cover?.thumbnailUrl}
                      driveFileId={cover?.driveFileId}
                      alt={m.model}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/65 via-black/20 to-transparent pointer-events-none" />
                    {st && (
                      <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-white/95 dark:bg-slate-900/90 backdrop-blur-sm px-2 py-0.5 text-[10px] font-bold text-slate-800 dark:text-slate-100 shadow-sm">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: st.color }}
                        />
                        <span>{st.label}</span>
                      </span>
                    )}
                  </div>
                  <div className="px-1 pt-2.5 pb-0.5 flex-1 flex flex-col w-full">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[13.5px] font-extrabold text-slate-900 dark:text-white group-hover:text-[var(--rcg-accent)] transition-colors truncate">
                        {m.model}
                      </span>
                      <span className="text-xs font-extrabold font-mono-num text-[var(--rcg-accent)] shrink-0">
                        {formatPrice(Number(m.specs.salePrice), settings.currency)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
                      <span>{m.brand}</span>
                      <span>·</span>
                      <span className="truncate">{m.machineType}</span>
                    </div>
                    {(m.specs.workingDimensions || m.specs.motorPower || m.specs.originCountry) && (
                      <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {m.specs.workingDimensions && (
                          <span className="inline-flex items-center gap-1 font-mono-num">
                            <Maximize2 className="w-3 h-3 text-slate-400" />
                            <span>{String(m.specs.workingDimensions)}</span>
                          </span>
                        )}
                        {m.specs.motorPower && (
                          <span className="inline-flex items-center gap-1 font-mono-num">
                            <Zap className="w-3 h-3 text-slate-400" />
                            <span>{String(m.specs.motorPower)}</span>
                          </span>
                        )}
                        {m.specs.originCountry && (
                          <span className="inline-flex items-center gap-1">
                            <Globe className="w-3 h-3 text-slate-400" />
                            <span>{String(m.specs.originCountry)}</span>
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 group-hover:bg-slate-800 dark:bg-slate-800 dark:group-hover:bg-[var(--rcg-accent)] text-white py-1.5 text-[11px] font-bold transition-colors">
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>مشاهده پروفایل</span>
                    </div>
                  </div>
                </button>
              );
            })}
            </div>
          )}
        </div>

        {/* Activity Timeline */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3.5">تاریخچه فعالیت‌های اخیر</h2>
          <div className="space-y-3 max-h-96 overflow-y-auto pl-1">
            {activityLog.slice(0, 10).map((act) => (
              <div key={act.id} className="border-b border-slate-100 dark:border-slate-800 pb-2.5 last:border-none">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-100">{act.action}</span>
                  <span className="text-xs font-mono-num text-slate-400">
                    {formatDate(act.timestamp, settings.calendar, true)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{act.details}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
