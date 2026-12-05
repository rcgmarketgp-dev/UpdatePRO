import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  FileSpreadsheet,
  PanelRightClose,
  PanelRightOpen,
  X,
  User as UserIcon,
  Calendar,
} from 'lucide-react';
import { LayoutStyle, NavPage } from '../../types';
import { toPersianDigits } from '../../utils/jalali';

export interface SidebarNavItem {
  id: NavPage;
  label: string;
  subtitle?: string;
  icon: React.FC<{ className?: string }>;
}

export interface SidebarNavGroup {
  id: string;
  title: string;
  items: SidebarNavItem[];
}

export interface SidebarProps {
  navGroups: SidebarNavGroup[];
  activePage: NavPage;
  isNavActive: (id: NavPage) => boolean;
  getItemBadgeCount: (id: NavPage) => number | null;
  onNavigate: (id: NavPage) => void;
  layoutStyle: LayoutStyle;
  companyName: string;
  customLogoDataUrl?: string;
  canEdit: boolean;
  onOpenExcelImport: () => void;
  userName?: string;
  roleLabel: string;
  calendar: 'jalali' | 'gregorian';
  mobileDrawerOpen: boolean;
  onCloseMobileDrawer: () => void;
}

const SIDEBAR_STORAGE_KEY = 'rcg_sidebar_collapsed';

const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

const SPRING_SIDEBAR_WIDTH = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 32,
  mass: 0.9,
};

export const Sidebar: React.FC<SidebarProps> = ({
  navGroups,
  activePage,
  isNavActive,
  getItemBadgeCount,
  onNavigate,
  layoutStyle,
  companyName,
  customLogoDataUrl,
  canEdit,
  onOpenExcelImport,
  userName,
  roleLabel,
  calendar,
  mobileDrawerOpen,
  onCloseMobileDrawer,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [hoveredItemId, setHoveredItemId] = useState<NavPage | null>(null);
  const mobileTabRefs = useRef<Partial<Record<NavPage, HTMLButtonElement | null>>>({});

  const flatNavItems = useMemo(
    () => navGroups.flatMap((group) => group.items),
    [navGroups]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [collapsed]);

  useEffect(() => {
    const activeTabEl =
      mobileTabRefs.current[activePage] ||
      (activePage === 'profile' ? mobileTabRefs.current.machines : null);
    if (activeTabEl) {
      activeTabEl.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [activePage, flatNavItems.length]);

  const showDesktopSidebar = layoutStyle === 'sidebar';
  const mobileBarVisibilityClass =
    layoutStyle === 'mobile-tabs' ? 'flex' : 'flex md:hidden';

  const BrandMark = ({ compact = false }: { compact?: boolean }) => (
    <button
      type="button"
      onClick={() => onNavigate('dashboard')}
      className={`flex items-center gap-2.5 text-right min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rcg-accent)] rounded-xl p-1 transition-opacity ${
        compact ? 'justify-center' : 'flex-1'
      }`}
      title={companyName || 'مدیریت دستگاه‌های RCG'}
    >
      {customLogoDataUrl?.trim() ? (
        <img
          src={customLogoDataUrl.trim()}
          alt={companyName}
          referrerPolicy="no-referrer"
          className="w-8 h-8 rounded-xl object-contain bg-white p-0.5 shrink-0 border border-white/20 shadow-sm"
        />
      ) : (
        <div className="w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-xs tracking-tight shrink-0 bg-[var(--rcg-accent)] text-white shadow-[0_6px_16px_-4px_rgba(30,91,255,0.6)]">
          RCG
        </div>
      )}
      <AnimatePresence initial={false}>
        {!compact && (
          <motion.span
            key="brand-title"
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: 'auto' }}
            exit={{ opacity: 0, width: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="font-extrabold text-sm text-white whitespace-nowrap truncate overflow-hidden"
          >
            {companyName || 'مدیریت دستگاه‌های RCG'}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );

  const renderDesktopNav = () => (
    <LayoutGroup id="desktop-sidebar-nav">
      <nav
        className="flex-1 px-3 py-4 space-y-4 overflow-y-auto overflow-x-hidden"
        aria-label="منوی اصلی"
      >
        {navGroups.map((group, groupIndex) => (
          <div key={group.id} className="space-y-1">
            {!collapsed ? (
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-blue-200/60 whitespace-nowrap truncate">
                {group.title}
              </div>
            ) : (
              groupIndex > 0 && (
                <div
                  className="mx-2 my-2 border-t border-white/10"
                  aria-hidden="true"
                />
              )
            )}

            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.id);
              const badgeCount = getItemBadgeCount(item.id);
              const isHovered = hoveredItemId === item.id;

              return (
                <div
                  key={item.id}
                  className="relative"
                  onMouseEnter={() => setHoveredItemId(item.id)}
                  onMouseLeave={() => setHoveredItemId((prev) => (prev === item.id ? null : prev))}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    aria-current={active ? 'page' : undefined}
                    aria-label={item.label}
                    className={`relative w-full flex items-center ${
                      collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
                    } min-h-[42px] py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                      active
                        ? 'text-white'
                        : 'text-blue-100/80 hover:text-white hover:bg-white/[0.07]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="desktop-sidebar-active-bg"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl bg-[var(--rcg-accent)] shadow-[0_8px_20px_-6px_rgba(30,91,255,0.65)]"
                        aria-hidden="true"
                      />
                    )}

                    <span
                      className={`relative z-10 flex items-center ${
                        collapsed ? 'justify-center' : 'gap-2.5 min-w-0'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-white/[0.08] text-blue-200'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                      </span>

                      <AnimatePresence initial={false}>
                        {!collapsed && (
                          <motion.span
                            key={`label-${item.id}`}
                            initial={{ opacity: 0, x: 6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: 6 }}
                            transition={{ duration: 0.14 }}
                            className="truncate whitespace-nowrap"
                          >
                            {item.label}
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>

                    {!collapsed && badgeCount !== null && (
                      <span
                        className={`relative z-10 text-[11px] font-mono-num tabular-nums shrink-0 pl-1 ${
                          active ? 'text-white/95 font-bold' : 'text-blue-200/70'
                        }`}
                      >
                        {toPersianDigits(badgeCount)}
                      </span>
                    )}
                  </button>

                  {/* Tooltip when sidebar is collapsed */}
                  <AnimatePresence>
                    {collapsed && isHovered && (
                      <motion.div
                        initial={{ opacity: 0, x: 6, scale: 0.96 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: 6, scale: 0.96 }}
                        transition={{ duration: 0.14 }}
                        role="tooltip"
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-full mr-3 z-50 flex items-center gap-2 rounded-xl bg-slate-900/95 text-white border border-white/15 px-3 py-2 text-xs font-semibold shadow-xl whitespace-nowrap backdrop-blur-md"
                      >
                        <span>{item.label}</span>
                        {badgeCount !== null && (
                          <span className="font-mono-num tabular-nums text-[11px] text-blue-300">
                            {toPersianDigits(badgeCount)}
                          </span>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        ))}
      </nav>
    </LayoutGroup>
  );

  const renderDrawerNav = () => (
    <LayoutGroup id="mobile-drawer-nav">
      <nav className="flex-1 px-3 py-4 space-y-4 overflow-y-auto" aria-label="منوی موبایل">
        {navGroups.map((group) => (
          <div key={group.id} className="space-y-1">
            <div className="px-2.5 pb-1 text-[11px] font-semibold text-blue-200/60 whitespace-nowrap">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.id);
              const badgeCount = getItemBadgeCount(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative w-full flex items-center justify-between gap-2.5 px-3 min-h-[44px] py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                    active
                      ? 'text-white'
                      : 'text-blue-100/85 hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-drawer-active-bg"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-xl bg-[var(--rcg-accent)] shadow-sm"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        active ? 'bg-white/20 text-white' : 'bg-white/[0.08] text-blue-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {badgeCount !== null && (
                    <span
                      className={`relative z-10 text-[11px] font-mono-num tabular-nums shrink-0 ${
                        active ? 'text-white font-bold' : 'text-blue-200/75'
                      }`}
                    >
                      {toPersianDigits(badgeCount)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </LayoutGroup>
  );

  const renderSidebarFooter = (compact: boolean, fromMobileDrawer = false) => (
    <div className="p-3 border-t border-white/10 space-y-2.5 shrink-0">
      {canEdit && (
        <button
          type="button"
          onClick={() => {
            if (fromMobileDrawer) onCloseMobileDrawer();
            onOpenExcelImport();
          }}
          title="ورود از اکسل / CSV"
          aria-label="ورود از اکسل / CSV"
          className={`w-full flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 min-h-[42px] ${
            compact ? 'px-0' : 'px-3'
          } py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70`}
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
          {!compact && <span>ورود از اکسل / CSV</span>}
        </button>
      )}

      <div
        className={`rounded-xl bg-white/[0.07] border border-white/10 px-2.5 py-2 flex items-center ${
          compact ? 'justify-center' : 'justify-between gap-2'
        } text-[11px] text-blue-100/85`}
        title={`${userName ? userName.split(' ')[0] : roleLabel} · ${
          calendar === 'jalali' ? 'تقویم شمسی' : 'تقویم میلادی'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-[var(--rcg-accent)]/30 text-blue-200 flex items-center justify-center shrink-0">
            <UserIcon className="w-3.5 h-3.5" />
          </span>
          {!compact && (
            <span className="truncate font-semibold">
              {userName ? userName.split(' ')[0] : roleLabel}
            </span>
          )}
        </div>
        {!compact && (
          <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-blue-200/75 shrink-0">
            <Calendar className="w-3 h-3 opacity-75" />
            <span>{calendar === 'jalali' ? 'شمسی' : 'میلادی'}</span>
          </span>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar (768px and wider) */}
      {showDesktopSidebar && (
        <motion.aside
          initial={false}
          animate={{ width: collapsed ? 80 : 260 }}
          transition={SPRING_SIDEBAR_WIDTH}
          className="hidden md:flex md:flex-col shrink-0 md:sticky md:top-0 md:h-screen border-l border-white/10 bg-gradient-to-b from-[#0B1F4B] via-[#091A40] to-[#06122E] text-white select-none z-30 no-print"
          aria-label="نوار کناری ناوبری"
        >
          {/* Sidebar Header with Brand & Collapse Button */}
          <div
            className={`h-16 px-3 flex items-center border-b border-white/10 shrink-0 ${
              collapsed ? 'justify-center gap-1' : 'justify-between gap-2'
            }`}
          >
            {!collapsed && <BrandMark />}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setCollapsed((prev) => !prev)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'باز کردن منوی کناری' : 'جمع کردن منوی کناری'}
              title={collapsed ? 'باز کردن منو' : 'جمع کردن منو'}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-blue-100/80 hover:text-white hover:bg-white/10 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              {collapsed ? (
                <PanelRightOpen className="w-4 h-4" />
              ) : (
                <PanelRightClose className="w-4 h-4" />
              )}
            </motion.button>
          </div>

          {collapsed && (
            <div className="pt-3 pb-1 flex justify-center border-b border-white/5 shrink-0">
              <BrandMark compact />
            </div>
          )}

          {renderDesktopNav()}
          {renderSidebarFooter(collapsed, false)}
        </motion.aside>
      )}

      {/* Mobile Slide-In Navigation Drawer (< 768px) */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
              onClick={onCloseMobileDrawer}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
              className="relative w-72 max-w-[82vw] bg-gradient-to-b from-[#0B1F4B] via-[#091A40] to-[#06122E] text-white h-full shadow-2xl flex flex-col z-10"
              aria-label="منوی کشویی موبایل"
            >
              <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
                <BrandMark />
                <button
                  type="button"
                  onClick={onCloseMobileDrawer}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-blue-100 hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  aria-label="بستن منو"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderDrawerNav()}
              {renderSidebarFooter(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Fixed Bottom Navigation Bar with Horizontal Scrolling Tab Container (< 768px) */}
      <LayoutGroup id="mobile-bottom-tabbar">
        <nav
          className={`${mobileBarVisibilityClass} fixed bottom-0 inset-x-0 z-30 h-16 pb-[env(safe-area-inset-bottom)] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 items-stretch no-print`}
          aria-label="ناوبری پایین صفحه"
        >
          {/* Subtle edge fades hinting horizontal scrollability */}
          <div
            className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-white dark:from-slate-900 to-transparent z-20"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-white dark:from-slate-900 to-transparent z-20"
            aria-hidden="true"
          />

          <div
            role="tablist"
            aria-orientation="horizontal"
            className="w-full h-full flex items-center gap-1 overflow-x-auto overflow-y-hidden no-scrollbar px-2.5 snap-x snap-proximity scroll-smooth"
          >
            {flatNavItems.map((tab) => {
              const Icon = tab.icon;
              const active = isNavActive(tab.id);
              const badgeCount = getItemBadgeCount(tab.id);
              return (
                <motion.button
                  key={tab.id}
                  ref={(el) => {
                    mobileTabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-current={active ? 'page' : undefined}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onNavigate(tab.id)}
                  className={`relative shrink-0 snap-start min-w-[74px] min-h-[44px] flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rcg-accent)] ${
                    active
                      ? 'text-[var(--rcg-accent)] font-bold'
                      : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-active-line"
                      transition={SPRING_SNAPPY}
                      className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-[var(--rcg-accent)]"
                      aria-hidden="true"
                    />
                  )}
                  <motion.span
                    animate={{ y: active ? -1 : 0 }}
                    transition={SPRING_SNAPPY}
                    className={`relative w-8 h-6 rounded-lg flex items-center justify-center transition-colors ${
                      active ? 'bg-blue-50 dark:bg-blue-950/60 text-[var(--rcg-accent)]' : ''
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                  </motion.span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] leading-none whitespace-nowrap">
                    <span>{tab.label}</span>
                    {badgeCount !== null && (
                      <span className="font-mono-num tabular-nums text-[9.5px] opacity-75">
                        ({toPersianDigits(badgeCount)})
                      </span>
                    )}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </nav>
      </LayoutGroup>
    </>
  );
};
