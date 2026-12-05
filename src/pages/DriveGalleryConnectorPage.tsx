import React, { useMemo, useState } from 'react';
import {
  FolderOpen,
  Search,
  Layers,
  Eye,
  LayoutGrid,
  User,
  Cpu,
  Settings,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { DirectoryGalleryBrowser } from '../components/machines/DirectoryGalleryBrowser';
import { DriveImage } from '../components/common/DriveImage';
import { toPersianDigits } from '../utils/jalali';

export const DriveGalleryConnectorPage: React.FC = () => {
  const {
    machines,
    customers,
    statuses,
    settings,
    selectedMachineId,
    setActivePage,
    openSettingsTab,
  } = useAppStore();

  const canEdit = settings.userRole !== 'viewer';
  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);

  const [pickedId, setPickedId] = useState<string | null>(() => {
    if (selectedMachineId && activeMachines.some((m) => m.id === selectedMachineId)) {
      return selectedMachineId;
    }
    return activeMachines[0]?.id || null;
  });
  const [search, setSearch] = useState('');

  const getCustomerLabel = (machineId: string, soldBuyer?: string, specCustomer?: unknown): string => {
    if (soldBuyer?.trim()) return soldBuyer.trim();
    const linked = customers.filter((c) => c.interestedMachineIds.includes(machineId));
    if (linked.length > 0) {
      return linked.map((c) => (c.company ? `${c.name} (${c.company})` : c.name)).join('، ');
    }
    if (typeof specCustomer === 'string' && specCustomer.trim()) return specCustomer.trim();
    return '';
  };

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeMachines;
    return activeMachines.filter((m) => {
      const customerLabel = getCustomerLabel(m.id, m.soldInfo?.buyer, m.specs.customerName);
      return [m.model, m.brand, m.machineType, m.photoDirectoryPath || '', customerLabel]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [activeMachines, search, customers]);

  const activeMachine =
    activeMachines.find((m) => m.id === pickedId) || filteredList[0] || activeMachines[0] || null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-[var(--rcg-accent)]" />
            <span>اتصال پروفایل دستگاه به گالری و پوشه‌های درایو</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            پروفایل هر دستگاه را به پوشه تصاویر در گوگل درایو یا سیستم متصل کنید و چند تصویر را برای نمایش خودکار و متحرک روی کارت کاتالوگ انتخاب نمایید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
          <button
            type="button"
            onClick={() => openSettingsTab('catalog')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Settings className="w-4 h-4 text-slate-500 shrink-0" />
            <span>تنظیمات کارت و اسلایدشو</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePage('machines')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <LayoutGrid className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
            <span>فهرست دستگاه‌ها</span>
          </button>
        </div>
      </div>

      {activeMachines.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-xs text-slate-500">
          هنوز دستگاه فعالی ثبت نشده است. ابتدا در بخش دستگاه‌ها یک دستگاه ایجاد کنید.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Machine selector panel */}
          <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">
                انتخاب دستگاه ({toPersianDigits(filteredList.length)})
              </h2>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجوی مدل، برند، مشتری یا پوشه..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-8 pl-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
              />
            </div>

            <div className="space-y-2 max-h-[600px] overflow-y-auto pl-0.5">
              {filteredList.map((m) => {
                const isSelected = activeMachine?.id === m.id;
                const cover = m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0];
                const previewCount = (m.previewPhotoIds || []).length;
                const customerLabel = getCustomerLabel(m.id, m.soldInfo?.buyer, m.specs.customerName);

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPickedId(m.id)}
                    className={`w-full text-right rounded-xl border p-2.5 flex items-center gap-3 transition-colors ${
                      isSelected
                        ? 'border-[var(--rcg-accent)] bg-blue-50/60 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="w-14 h-11 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                      <DriveImage
                        src={cover?.url}
                        thumbnailUrl={cover?.thumbnailUrl}
                        driveFileId={cover?.driveFileId}
                        alt={m.model}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {m.model}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {m.machineType} · {m.brand}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-mono-num text-[var(--rcg-accent)] font-semibold">
                          <Layers className="w-3 h-3" />
                          {toPersianDigits(previewCount)} اسلاید کارت
                        </span>
                        {customerLabel && (
                          <span className="inline-flex items-center gap-1 truncate max-w-[140px]">
                            <User className="w-3 h-3 shrink-0" />
                            <span className="truncate">{customerLabel}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Workspace for Directory & Gallery Picker */}
          <section className="lg:col-span-8 space-y-4">
            {activeMachine && (
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#0B1F4B] text-white flex items-center justify-center shrink-0">
                      <Cpu className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {activeMachine.model}
                      </h2>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                        <span>{activeMachine.machineType}</span>
                        <span>·</span>
                        <span>{activeMachine.brand}</span>
                        <span>·</span>
                        <span>
                          {statuses.find((s) => s.id === activeMachine.statusId)?.label || '—'}
                        </span>
                        {getCustomerLabel(
                          activeMachine.id,
                          activeMachine.soldInfo?.buyer,
                          activeMachine.specs.customerName
                        ) && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              مشتری:{' '}
                              {getCustomerLabel(
                                activeMachine.id,
                                activeMachine.soldInfo?.buyer,
                                activeMachine.specs.customerName
                              )}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActivePage('profile', activeMachine.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Eye className="w-4 h-4 shrink-0" />
                    <span>مشاهده پروفایل کامل</span>
                  </button>
                </div>

                <DirectoryGalleryBrowser
                  key={activeMachine.id}
                  machine={activeMachine}
                  canEdit={canEdit}
                />
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
