import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarClock, Plus, Trash2, ChevronRight, ChevronLeft } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  JALALI_MONTHS,
  JALALI_WEEKDAYS,
  formatDate,
  getTodayJalali,
  gregorianToJalali,
  jalaliMonthLength,
  jalaliToGregorian,
  toPersianDigits,
} from '../utils/jalali';

const REMINDER_TITLE_PRESETS = [
  'سرویس دوره‌ای اسپیندل',
  'تعویض روغن پمپ وکیوم',
  'کالیبراسیون خطکش و دقت',
  'تست نهایی پیش از تحویل',
];

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const CalendarRemindersPage: React.FC = () => {
  const { machines, reminders, settings, addReminder, toggleReminder, deleteReminder, openConfirm, addToast } = useAppStore();
  const activeMachines = machines.filter((m) => !m.isDeleted);
  const canEdit = settings.userRole !== 'viewer';

  const todayJ = getTodayJalali();
  const [jy, setJy] = useState(todayJ.jy);
  const [jm, setJm] = useState(todayJ.jm);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');

  const [title, setTitle] = useState('');
  const [machineId, setMachineId] = useState(activeMachines[0]?.id || '');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!machineId && activeMachines.length > 0) {
      setMachineId(activeMachines[0].id);
    }
  }, [machineId, activeMachines]);

  const daysInMonth = jalaliMonthLength(jy, jm);
  const firstGreg = jalaliToGregorian(jy, jm, 1);
  const firstWeekday = (new Date(firstGreg.gy, firstGreg.gm - 1, firstGreg.gd).getDay() + 1) % 7;

  const remindersByDay = useMemo(() => {
    const map = new Map<number, typeof reminders>();
    reminders.forEach((r) => {
      const d = new Date(r.dueDate);
      if (Number.isNaN(d.getTime())) return;
      const j = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
      if (j.jy === jy && j.jm === jm) {
        const list = map.get(j.jd) || [];
        list.push(r);
        map.set(j.jd, list);
      }
    });
    return map;
  }, [reminders, jy, jm]);

  const filteredReminders = useMemo(() => {
    const base = selectedDay !== null ? remindersByDay.get(selectedDay) || [] : reminders;
    if (statusFilter === 'pending') return base.filter((r) => !r.completed);
    if (statusFilter === 'completed') return base.filter((r) => r.completed);
    return base;
  }, [reminders, remindersByDay, selectedDay, statusFilter]);

  const handleSelectDay = (day: number) => {
    if (selectedDay === day) {
      setSelectedDay(null);
      return;
    }
    setSelectedDay(day);
    const g = jalaliToGregorian(jy, jm, day);
    const iso = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`;
    setDueDate(iso);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !machineId) return;
    addReminder({
      title: title.trim(),
      machineId,
      dueDate,
      priority,
      notes: notes.trim() || undefined,
      completed: false,
    });
    setTitle('');
    setNotes('');
  };

  const changeMonth = (delta: number) => {
    let nextM = jm + delta;
    let nextY = jy;
    if (nextM < 1) {
      nextM = 12;
      nextY--;
    } else if (nextM > 12) {
      nextM = 1;
      nextY++;
    }
    setJm(nextM);
    setJy(nextY);
    setSelectedDay(null);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
          تقویم سرویس و یادآورهای نگهداری
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          زمان‌بندی سرویس‌های دوره‌ای، کالیبراسیون اسپیندل و تست نهایی پیش از تحویل به مشتری
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Jalali Month Calendar */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {JALALI_MONTHS[jm - 1]} {toPersianDigits(jy)}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => changeMonth(-1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                title="ماه قبل"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setJy(todayJ.jy);
                  setJm(todayJ.jm);
                  setSelectedDay(null);
                  setDueDate(new Date().toISOString().slice(0, 10));
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <CalendarCheck className="w-3.5 h-3.5 shrink-0" />
                <span>امروز</span>
              </button>
              <button
                type="button"
                onClick={() => changeMonth(1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                title="ماه بعد"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-bold text-slate-400 mb-2">
            {JALALI_WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty_${i}`} className="h-14 rounded-xl" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const dayItems = remindersByDay.get(day) || [];
              const isToday = jy === todayJ.jy && jm === todayJ.jm && day === todayJ.jd;
              const isSelected = selectedDay === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`h-14 rounded-xl border p-1.5 flex flex-col justify-between text-right text-xs transition-colors ${
                    isSelected
                      ? 'border-[var(--rcg-primary)] bg-[var(--rcg-primary)]/10 dark:bg-blue-900/40 ring-1 ring-[var(--rcg-primary)]'
                      : isToday
                      ? 'border-[var(--rcg-accent)] bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span className="font-mono-num font-bold text-xs">{toPersianDigits(day)}</span>
                  {dayItems.length > 0 && (
                    <span className="text-[11px] font-semibold text-[#FF7A1A] truncate w-full">
                      {toPersianDigits(dayItems.length)} سرویس
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Add Reminder & List */}
        <div className="lg:col-span-5 space-y-4">
          {canEdit && (
            <form
              onSubmit={handleAdd}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
            >
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <Plus className="w-4 h-4 text-[var(--rcg-accent)]" />
                  <span>ثبت یادآور سرویس جدید</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  عملیات فنی مورد نظر و تاریخ سررسید را انتخاب کنید تا در تقویم و داشبورد نمایش داده شود.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  عنوان سرویس یا بازرسی *
                </label>
                <div className="flex flex-wrap gap-1 mb-1.5">
                  {REMINDER_TITLE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTitle(preset)}
                      className={`px-2 py-0.5 rounded-md border text-xs transition-colors ${
                        title === preset
                          ? 'border-[var(--rcg-accent)] bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)] font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[var(--rcg-accent)]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: تعویض روغن پمپ وکیوم"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  دستگاه مرتبط *
                </label>
                <select
                  required
                  value={machineId}
                  onChange={(e) => setMachineId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {activeMachines.length === 0 ? (
                    <option value="">ابتدا یک دستگاه ثبت کنید</option>
                  ) : (
                    activeMachines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.model}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      تاریخ سررسید
                    </label>
                    <div className="flex items-center gap-1">
                      {[
                        { label: 'امروز', days: 0 },
                        { label: '۳ روز', days: 3 },
                        { label: 'هفته', days: 7 },
                      ].map((d) => (
                        <button
                          key={d.days}
                          type="button"
                          onClick={() => setDueDate(addDaysIso(d.days))}
                          className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-500 hover:border-[var(--rcg-accent)]"
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    اولویت اجرا
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="high">اولویت بالا (فوری)</option>
                    <option value="medium">اولویت متوسط</option>
                    <option value="low">اولویت عادی</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  توضیحات فنی یا قطعات مورد نیاز (اختیاری)
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="مثال: نیاز به فیلتر روغن و بلبرینگ 6204"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={activeMachines.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-primary)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>ثبت یادآور سرویس</span>
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                <CalendarClock className="w-4 h-4 text-[#FF7A1A]" />
                <span>
                  {selectedDay !== null
                    ? `یادآورهای ${toPersianDigits(selectedDay)} ${JALALI_MONTHS[jm - 1]} (${toPersianDigits(filteredReminders.length)})`
                    : `لیست یادآورها (${toPersianDigits(filteredReminders.length)})`}
                </span>
              </h2>
              {selectedDay !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="text-xs font-semibold text-[var(--rcg-accent)] hover:underline"
                >
                  نمایش همه روزها
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {[
                { id: 'all', label: 'همه' },
                { id: 'pending', label: 'در انتظار' },
                { id: 'completed', label: 'انجام‌شده' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
                  className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-[var(--rcg-primary)] text-white border-[var(--rcg-primary)]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredReminders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-400">
                {selectedDay !== null
                  ? 'در این تاریخ یادآوری ثبت نشده است.'
                  : 'یادآوری مطابق فیلتر انتخابی یافت نشد.'}
              </div>
            ) : (
              filteredReminders.map((r) => {
                const m = machines.find((x) => x.id === r.machineId);
                return (
                  <div
                    key={r.id}
                    className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-100 dark:border-slate-800"
                  >
                    <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={r.completed}
                        onChange={() => toggleReminder(r.id)}
                        className="mt-1 accent-[var(--rcg-accent)]"
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-bold ${
                            r.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {r.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {m?.model || '—'} · <span className="font-mono-num">{formatDate(r.dueDate, settings.calendar)}</span>
                        </div>
                        {r.notes && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{r.notes}</div>
                        )}
                      </div>
                    </label>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          openConfirm({
                            title: 'حذف یادآور سرویس',
                            message: `آیا یادآور «${r.title}» حذف شود؟`,
                            confirmLabel: 'حذف',
                            tone: 'danger',
                            onConfirm: () => {
                              deleteReminder(r.id);
                              addToast('یادآور سرویس حذف شد.', 'info');
                            },
                          })
                        }
                        title="حذف یادآور"
                        aria-label="حذف یادآور"
                        className="text-slate-400 hover:text-rose-500 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
