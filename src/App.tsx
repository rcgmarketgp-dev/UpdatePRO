/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { useAppStore } from './store/useAppStore';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { MachinesListPage } from './pages/MachinesListPage';
import { MachineProfilePage } from './pages/MachineProfilePage';
import { FieldManagerPage } from './pages/FieldManagerPage';
import { CRMPage } from './pages/CRMPage';
import { CalendarRemindersPage } from './pages/CalendarRemindersPage';
import { TrashPage } from './pages/TrashPage';
import { SettingsPage } from './pages/SettingsPage';
import { BaleSettingsPage } from './pages/BaleSettingsPage';
import { SendHistoryPage } from './pages/SendHistoryPage';
import { DriveGalleryConnectorPage } from './pages/DriveGalleryConnectorPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { LoginPage } from './pages/LoginPage';
import { MachineFormModal } from './components/machines/MachineFormModal';
import { ExcelImportModal } from './components/import/ExcelImportModal';
import { ShareWizardModal } from './components/share/ShareWizardModal';
import { BaleQuickSendModal } from './components/bale/BaleQuickSendModal';
import { PublicShareView } from './components/share/PublicShareView';
import { QRLabelModal } from './components/machines/QRLabelModal';
import { ConfirmModal } from './components/common/ConfirmModal';
import { ConflictModal } from './components/common/ConflictModal';
import { ChangePasswordModal } from './components/common/ChangePasswordModal';
import { ToastContainer } from './components/common/ToastContainer';
import { canAccessPage, firstAllowedPage } from './utils/permissions';

export default function App() {
  const {
    hydrated,
    authChecked,
    authUser,
    activePage,
    settings,
    hydrate,
    initGoogleAuthListener,
    setActivePage,
    syncNow,
    syncQueue,
  } = useAppStore();

  const [publicToken, setPublicToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });

  const [qrMachineId, setQrMachineId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('qr');
  });

  useEffect(() => {
    hydrate().then(() => {
      const params = new URLSearchParams(window.location.search);
      const machineParam = params.get('machine');
      if (machineParam) {
        setActivePage('profile', machineParam);
      } else if (window.location.pathname === '/bale-settings') {
        setActivePage('bale-settings');
      }
    });
  }, [hydrate, setActivePage]);

  // Only Admin accounts optionally initialize Firebase/Google Workspace sync listeners
  useEffect(() => {
    if (!authUser?.isAdmin) return;
    const unsubscribe = initGoogleAuthListener();
    return () => unsubscribe();
  }, [authUser?.isAdmin, initGoogleAuthListener]);

  // Keep activePage restricted to the authenticated user's permitted routes
  useEffect(() => {
    if (!authUser) return;
    if (!canAccessPage(authUser, activePage)) {
      setActivePage(firstAllowedPage(authUser));
    }
  }, [authUser, activePage, setActivePage]);

  // Sync /bale-settings URL path with activePage and handle browser back/forward
  useEffect(() => {
    if (publicToken || qrMachineId || !authUser) return;
    const currentPath = window.location.pathname;
    if (activePage === 'bale-settings' && currentPath !== '/bale-settings') {
      window.history.pushState({ page: 'bale-settings' }, '', '/bale-settings');
    } else if (activePage !== 'bale-settings' && currentPath === '/bale-settings') {
      window.history.pushState({ page: activePage }, '', '/');
    }
  }, [activePage, publicToken, qrMachineId, authUser]);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('share') || params.get('qr')) return;
      if (window.location.pathname === '/bale-settings') {
        setActivePage('bale-settings');
      } else if (useAppStore.getState().activePage === 'bale-settings') {
        setActivePage('dashboard');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setActivePage]);

  // Auto-flush offline sync queue when Admin returns online
  useEffect(() => {
    const onOnline = () => {
      if (authUser?.isAdmin && syncQueue.length > 0) {
        syncNow();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [authUser?.isAdmin, syncQueue.length, syncNow]);

  // Apply themeMode, colorTheme, fontSize, density to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.colorTheme);
    root.setAttribute('data-font-size', settings.fontSize);
    root.setAttribute('data-density', settings.density);

    const applyDark = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        settings.themeMode === 'dark' || (settings.themeMode === 'auto' && prefersDark);
      root.classList.toggle('dark', isDark);
    };

    applyDark();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyDark);
    return () => mq.removeEventListener('change', applyDark);
  }, [settings.themeMode, settings.colorTheme, settings.fontSize, settings.density]);

  if (publicToken || qrMachineId) {
    return (
      <>
        <PublicShareView
          token={publicToken}
          qrMachineId={qrMachineId}
          onExit={() => {
            setPublicToken(null);
            setQrMachineId(null);
            window.history.replaceState({}, '', '/');
          }}
        />
        <ToastContainer />
      </>
    );
  }

  if (!hydrated || !authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-10 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-32 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <LoginPage />
        <ToastContainer />
      </>
    );
  }

  const effectivePage = canAccessPage(authUser, activePage)
    ? activePage
    : firstAllowedPage(authUser);

  const renderPage = () => {
    switch (effectivePage) {
      case 'dashboard':
        return <DashboardPage />;
      case 'machines':
        return <MachinesListPage />;
      case 'drive-gallery':
        return <DriveGalleryConnectorPage />;
      case 'profile':
        return <MachineProfilePage />;
      case 'fields':
        return <FieldManagerPage />;
      case 'crm':
        return <CRMPage />;
      case 'calendar':
        return <CalendarRemindersPage />;
      case 'bale-settings':
        return <BaleSettingsPage />;
      case 'history':
        return <SendHistoryPage />;
      case 'trash':
        return <TrashPage />;
      case 'settings':
        return authUser.isAdmin ? <SettingsPage /> : <DashboardPage />;
      case 'users':
        return authUser.isAdmin ? <UserManagementPage /> : <DashboardPage />;
      default:
        return <DashboardPage />;
    }
  };

  return (
    <>
      <AppShell>{renderPage()}</AppShell>

      <MachineFormModal />
      <ExcelImportModal />
      <ShareWizardModal onOpenPublicPreview={(token) => setPublicToken(token)} />
      <BaleQuickSendModal />
      <QRLabelModal onOpenQrShowcase={(id) => setQrMachineId(id)} />
      <ConfirmModal />
      <ConflictModal />
      <ChangePasswordModal
        open={Boolean(authUser.mustChangePassword)}
        forced
        onClose={() => undefined}
      />
      <ToastContainer />
    </>
  );
}
