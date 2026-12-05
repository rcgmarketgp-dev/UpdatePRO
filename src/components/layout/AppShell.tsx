import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  LayoutDashboard,
  Cpu,
  SlidersHorizontal,
  Users,
  CalendarClock,
  Trash2,
  Settings,
  Search,
  Plus,
  RefreshCw,
  WifiOff,
  Menu,
  LogOut,
  Sun,
  Moon,
  FolderOpen,
  Send,
  History,
  ChevronDown,
  LogIn,
  CloudUpload,
  CheckCircle2,
  AlertCircle,
  User as UserIcon,
  UserCog,
  KeyRound,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { NavPage } from '../../types';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { ChangePasswordModal } from '../common/ChangePasswordModal';
import { Sidebar, SidebarNavGroup, SidebarNavItem } from './Sidebar';
import { formatDate, toPersianDigits } from '../../utils/jalali';
import {
  canAccessPage,
  hasResourceAccess,
  ROLE_PRESET_LABELS,
} from '../../utils/permissions';

const NAV_GROUPS: SidebarNavGroup[] = [
  {
    id: 'operations',
    title: 'عملیات و کاتالوگ',
    items: [
      { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
      { id: 'machines', label: 'فهرست دستگاه‌ها', icon: Cpu },
      { id: 'crm', label: 'مشتریان و پیگیری', icon: Users },
      { id: 'calendar', label: 'تقویم سرویس', icon: CalendarClock },
    ],
  },
  {
    id: 'messaging',
    title: 'رسانه و پیام‌رسان بله',
    items: [
      { id: 'drive-gallery', label: 'گالری پوشه درایو', icon: FolderOpen },
      { id: 'bale-settings', label: 'ربات و ارسال بله', icon: Send },
      { id: 'history', label: 'تاریخچه ارسال‌ها', icon: History },
    ],
  },
  {
    id: 'admin',
    title: 'پنل مدیریت و سامانه',
    items: [
      { id: 'users', label: 'مدیریت کاربران', icon: UserCog },
      { id: 'settings', label: 'پنل مدیریت', icon: Settings },
      { id: 'fields', label: 'ستون‌ها و فیلدهای فنی', icon: SlidersHorizontal },
      { id: 'trash', label: 'سطل بازیافت', icon: Trash2 },
    ],
  },
];

const TOPBAR_PRIMARY_ITEMS: SidebarNavItem[] = [
  { id: 'dashboard', label: 'داشبورد', icon: LayoutDashboard },
  { id: 'machines', label: 'دستگاه‌ها', icon: Cpu },
  { id: 'crm', label: 'مشتریان', icon: Users },
  { id: 'bale-settings', label: 'ربات بله', icon: Send },
  { id: 'settings', label: 'پنل مدیریت', icon: Settings },
];

const TOPBAR_SECONDARY_ITEMS: SidebarNavItem[] = [
  { id: 'users', label: 'مدیریت کاربران', icon: UserCog },
  { id: 'drive-gallery', label: 'گالری پوشه درایو', icon: FolderOpen },
  { id: 'history', label: 'تاریخچه ارسال‌ها', icon: History },
  { id: 'calendar', label: 'تقویم سرویس', icon: CalendarClock },
  { id: 'fields', label: 'ستون‌ها و فیلدهای فنی', icon: SlidersHorizontal },
  { id: 'trash', label: 'سطل بازیافت', icon: Trash2 },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    authUser,
    logoutAuth,
    user,
    firestoreReady,
    hasWorkspaceToken,
    isSigningIn,
    isSyncing,
    lastSyncedAt,
    syncError,
    syncQueue,
    activePage,
    setActivePage,
    globalSearch,
    setGlobalSearch,
    settings,
    updateSettings,
    signInWithGoogle,
    signOutGoogle,
    saveAllToAccount,
    syncNow,
    openMachineForm,
    setExcelImportOpen,
    machines,
    customers,
    baleSendHistory,
    openConfirm,
  } = useAppStore();

  const isOnline = useOnlineStatus();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const isAdmin = Boolean(authUser?.isAdmin);
  const canEditMachines = hasResourceAccess(authUser, 'machines', 'edit');
  const canViewMachines = hasResourceAccess(authUser, 'machines', 'view');

  const filteredNavGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => canAccessPage(authUser, item.id)),
      })).filter((group) => group.items.length > 0),
    [authUser]
  );

  const filteredTopbarPrimary = useMemo(
    () => TOPBAR_PRIMARY_ITEMS.filter((item) => canAccessPage(authUser, item.id)),
    [authUser]
  );

  const filteredTopbarSecondary = useMemo(
    () => TOPBAR_SECONDARY_ITEMS.filter((item) => canAccessPage(authUser, item.id)),
    [authUser]
  );

  const trashCount = machines.filter((m) => m.isDeleted).length;
  const activeCount = machines.filter((m) => !m.isDeleted).length;

  // Keyboard shortcuts: / focuses search, n opens quick-add
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
        setAccountMenuOpen(false);
        setMobileMenuOpen(false);
        return;
      }
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable;
      if (isInput) return;

      if (e.key === '/' && canViewMachines) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.key === 'n' || e.key === 'N') && canEditMachines) {
        e.preventDefault();
        openMachineForm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canEditMachines, canViewMachines, openMachineForm]);

  useEffect(() => {
    if (!moreMenuOpen && !accountMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [moreMenuOpen, accountMenuOpen]);

  const toggleThemeMode = () => {
    const next = settings.themeMode === 'dark' ? 'light' : 'dark';
    updateSettings({ themeMode: next });
  };

  const handleNavClick = (id: NavPage) => {
    setActivePage(id);
    setMobileMenuOpen(false);
    setMoreMenuOpen(false);
  };

  const handleAppLogoutClick = () => {
    openConfirm({
      title: 'خروج از حساب کاربری',
      message: 'آیا مطمئن هستید که می‌خواهید از حساب کاربری خود خارج شوید؟',
      confirmLabel: 'خروج از حساب',
      tone: 'warning',
      onConfirm: () => logoutAuth(),
    });
  };

  const getItemBadgeCount = (id: NavPage): number | null => {
    if (id === 'machines') return activeCount;
    if (id === 'crm') return customers.length > 0 ? customers.length : null;
    if (id === 'history') return baleSendHistory.length > 0 ? baleSendHistory.length : null;
    if (id === 'trash') return trashCount > 0 ? trashCount : null;
    return null;
  };

  const isNavActive = (id: NavPage) =>
    activePage === id || (activePage === 'profile' && id === 'machines');

  const BrandLogo = ({ onDark = false }: { onDark?: boolean }) => (
    <button
      type="button"
      onClick={() => handleNavClick(canAccessPage(authUser, 'dashboard') ? 'dashboard' : 'machines')}
      className="flex items-center gap-2.5 text-right min-w-0 shrink-0 focus:outline-none"
    >
      {settings.customLogoDataUrl?.trim() ? (
        <img
          src={settings.customLogoDataUrl.trim()}
          alt={settings.companyName}
          referrerPolicy="no-referrer"
          className={`w-8 h-8 rounded-xl object-contain bg-white p-0.5 shrink-0 ${
            onDark ? 'border border-white/20 shadow-sm' : 'border border-slate-200 dark:border-slate-700'
          }`}
        />
      ) : (
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-xs tracking-tight shrink-0 bg-[var(--rcg-primary)] text-white shadow-sm"
        >
          RCG
        </div>
      )}
      <span
        className={`font-extrabold text-sm sm:text-base whitespace-nowrap truncate max-w-[125px] sm:max-w-[175px] ${
          onDark ? 'text-white' : 'text-slate-900 dark:text-white'
        }`}
      >
        {settings.companyName || 'مدیریت دستگاه‌های RCG'}
      </span>
    </button>
  );

  const roleLabel = authUser
    ? ROLE_PRESET_LABELS[authUser.rolePreset] || ROLE_PRESET_LABELS.custom
    : 'کاربر';

  const AccountControls = () => (
    <div className="flex items-center gap-2 shrink-0">
      {!isOnline && (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5 whitespace-nowrap">
          <WifiOff className="w-3.5 h-3.5" />
          آفلاین {syncQueue.length > 0 ? `(${toPersianDigits(syncQueue.length)})` : ''}
        </span>
      )}

      {isAdmin && user && (
        <button
          type="button"
          onClick={() => syncNow()}
          disabled={isSyncing || !isOnline}
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          title={
            isSyncing
              ? 'در حال همگام‌سازی...'
              : lastSyncedAt
              ? `همگام‌سازی (آخرین: ${formatDate(lastSyncedAt, settings.calendar, true)})`
              : 'همگام‌سازی با حساب و گوگل شیت'
          }
          aria-label="همگام‌سازی با حساب و گوگل شیت"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[var(--rcg-accent)]' : ''}`} />
          <span className="hidden 2xl:inline">{isSyncing ? 'همگام‌سازی...' : 'همگام‌سازی'}</span>
        </button>
      )}

      {authUser && (
        <div className="relative" ref={accountMenuRef}>
          <button
            type="button"
            onClick={() => setAccountMenuOpen((v) => !v)}
            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
            title={`${authUser.displayName} (@${authUser.username})`}
          >
            <span
              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-[11px] font-bold ${
                isAdmin
                  ? 'bg-[#0B1F4B] text-white'
                  : 'bg-blue-50 dark:bg-blue-950/60 text-[var(--rcg-accent)]'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5" />
            </span>
            <span className="hidden md:inline text-xs font-semibold max-w-[110px] truncate">
              {authUser.displayName}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          <AnimatePresence>
            {accountMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                role="menu"
                className="absolute left-0 mt-2 w-68 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-50"
              >
                <div className="px-3 py-2.5 border-b border-slate-100 dark:border-slate-800 mb-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {authUser.displayName}
                  </div>
                  <div dir="ltr" className="text-[11px] text-slate-500 truncate mt-0.5 text-right font-mono-num">
                    @{authUser.username}
                  </div>
                  <div className="text-[11px] text-[var(--rcg-accent)] font-semibold mt-1">
                    {roleLabel}
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setChangePasswordOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
                  <span>تغییر رمز عبور</span>
                </button>

                {isAdmin && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        handleNavClick('users');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <UserCog className="w-3.5 h-3.5" />
                      <span>مدیریت کاربران</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        handleNavClick('settings');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>پنل مدیریت و اتصالات</span>
                    </button>

                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                    {user ? (
                      <>
                        <div className="px-3 py-1.5 text-[11px]">
                          {syncError ? (
                            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{syncError}</span>
                            </span>
                          ) : firestoreReady ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>همگام‌سازی ابری گوگل فعال</span>
                            </span>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              در حال اتصال به فضای ابری...
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={isSyncing || !isOnline}
                          onClick={() => {
                            setAccountMenuOpen(false);
                            saveAllToAccount();
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50"
                        >
                          <CloudUpload className="w-3.5 h-3.5 shrink-0" />
                          <span>ذخیره در فضای ابری گوگل</span>
                        </button>
                        {!hasWorkspaceToken && (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={isSigningIn || !isOnline}
                            onClick={() => {
                              setAccountMenuOpen(false);
                              signInWithGoogle();
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50"
                          >
                            <LogIn className="w-3.5 h-3.5 shrink-0" />
                            <span>اتصال مجدد گوگل شیت/درایو</span>
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            void signOutGoogle();
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>قطع اتصال گوگل درایو/شیت</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isSigningIn || !isOnline}
                        onClick={() => {
                          setAccountMenuOpen(false);
                          void signInWithGoogle();
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <LogIn className="w-3.5 h-3.5 shrink-0" />
                        <span>اتصال گوگل شیت و درایو (اختیاری)</span>
                      </button>
                    )}
                  </>
                )}

                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    handleAppLogoutClick();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>خروج از حساب کاربری</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );

  const layout = settings.layoutStyle;
  const secondaryActive = filteredTopbarSecondary.some((i) => i.id === activePage);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        <div className="flex-1 flex min-w-0">
          {/* Collapsible Desktop Sidebar + Mobile Drawer + Mobile Bottom Tab Bar */}
          <Sidebar
            navGroups={filteredNavGroups}
            activePage={activePage}
            isNavActive={isNavActive}
            getItemBadgeCount={getItemBadgeCount}
            onNavigate={handleNavClick}
            layoutStyle={layout}
            companyName={settings.companyName}
            customLogoDataUrl={settings.customLogoDataUrl}
            canEdit={canEditMachines}
            onOpenExcelImport={() => setExcelImportOpen(true)}
            userName={authUser?.displayName}
            roleLabel={roleLabel}
            calendar={settings.calendar}
            mobileDrawerOpen={mobileMenuOpen}
            onCloseMobileDrawer={() => setMobileMenuOpen(false)}
          />

          {/* Main Column */}
          <div className="flex-1 flex flex-col min-w-0">
            {/* Top Bar */}
            <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 lg:px-5 flex items-center justify-between gap-2 sm:gap-3 no-print">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rcg-accent)]"
                  aria-label="باز کردن منو"
                >
                  <Menu className="w-5 h-5" />
                </button>

                <div className={layout === 'sidebar' ? 'md:hidden shrink-0' : 'shrink-0'}>
                  <BrandLogo />
                </div>

                {(layout === 'topbar-grid' || layout === 'compact-table') && (
                  <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 mr-1 min-w-0" aria-label="ناوبری سریع">
                    {filteredTopbarPrimary.map((item) => {
                      const Icon = item.icon;
                      const active = isNavActive(item.id);
                      const badgeCount = getItemBadgeCount(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavClick(item.id)}
                          className={`inline-flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl text-[11px] xl:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[var(--rcg-primary)] text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                          {badgeCount !== null && (
                            <span
                              className={`hidden xl:inline text-[11px] font-mono-num ${
                                active ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              ({toPersianDigits(badgeCount)})
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {filteredTopbarSecondary.length > 0 && (
                      <div className="relative" ref={moreMenuRef}>
                        <button
                          type="button"
                          onClick={() => setMoreMenuOpen((v) => !v)}
                          aria-expanded={moreMenuOpen}
                          aria-haspopup="menu"
                          className={`inline-flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl text-[11px] xl:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            secondaryActive || moreMenuOpen
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span>بیشتر</span>
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        </button>

                        <AnimatePresence>
                          {moreMenuOpen && (
                            <motion.div
                              initial={{ opacity: 0, y: 6, scale: 0.97 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 4, scale: 0.97 }}
                              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                              role="menu"
                              className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-50"
                            >
                              {filteredTopbarSecondary.map((item) => {
                                const Icon = item.icon;
                                const active = isNavActive(item.id);
                                const count = getItemBadgeCount(item.id);
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => handleNavClick(item.id)}
                                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                                      active
                                        ? 'bg-[var(--rcg-primary)] text-white'
                                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2">
                                      <Icon className="w-3.5 h-3.5 shrink-0" />
                                      <span>{item.label}</span>
                                    </span>
                                    {count !== null && (
                                      <span className="font-mono-num text-[11px] opacity-80">
                                        {toPersianDigits(count)}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
                  </nav>
                )}
              </div>

              {/* Global Search */}
              {canViewMachines && (
                <div className="hidden md:flex flex-1 min-w-0 max-w-[200px] lg:max-w-[240px] xl:max-w-xs relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={globalSearch}
                    onChange={(e) => {
                      setGlobalSearch(e.target.value);
                      if (activePage !== 'machines' && e.target.value.trim()) {
                        setActivePage('machines');
                      }
                    }}
                    placeholder="جستجو... (کلید /)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                  />
                </div>
              )}

              {/* Right Actions */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <PWAInstallButton compact />

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={toggleThemeMode}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rcg-accent)]"
                  title={settings.themeMode === 'dark' ? 'حالت روشن' : 'حالت تیره'}
                  aria-label="تغییر تم روشن و تیره"
                >
                  {settings.themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </motion.button>

                <AccountControls />

                {canEditMachines && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => openMachineForm()}
                    className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--rcg-accent)]"
                    title="ثبت دستگاه جدید (کلید N)"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span className="hidden md:inline">ثبت دستگاه</span>
                  </motion.button>
                )}
              </div>
            </header>

            {/* Main Content Viewport */}
            <main
              className={`flex-1 w-full min-w-0 mx-auto ${
                layout === 'compact-table'
                  ? 'max-w-full px-3 sm:px-4 py-3.5'
                  : 'max-w-[1440px] px-3 sm:px-5 lg:px-6 py-4 sm:py-5'
              } ${layout === 'mobile-tabs' ? 'pb-24' : 'pb-24 md:pb-8'}`}
            >
              {children}
            </main>
          </div>
        </div>

        {/* Quick-Add Floating Action Button on Mobile */}
        {canEditMachines && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.92 }}
            onClick={() => openMachineForm()}
            className="fixed bottom-20 lg:bottom-6 left-5 z-20 sm:hidden w-12 h-12 rounded-2xl bg-[var(--rcg-accent)] text-white shadow-lg flex items-center justify-center no-print focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--rcg-accent)]"
            title="ثبت سریع دستگاه (کلید N)"
            aria-label="ثبت سریع دستگاه"
          >
            <Plus className="w-6 h-6" />
          </motion.button>
        )}

        <ChangePasswordModal
          open={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
        />
      </div>
    </MotionConfig>
  );
};
