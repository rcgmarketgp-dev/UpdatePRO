import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { AdminUserRecord } from '../types';
import {
  createAdminUser,
  createOrResetTestViewerUser,
  deleteAdminUser,
  listAdminUsers,
  resetAdminUserPassword,
  updateAdminUser,
} from '../services/authService';
import {
  AccessLevel,
  detectRolePreset,
  PERMISSION_RESOURCES,
  PermissionMatrix,
  ROLE_PRESET_LABELS,
  ROLE_PRESETS,
  RolePresetKey,
  summarizePermissions,
} from '../utils/permissions';
import { formatDate, toPersianDigits } from '../utils/jalali';

function generateClientRandomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#$';
  const buf = new Uint32Array(length);
  window.crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

interface GeneratedCredentialsBanner {
  title: string;
  displayName: string;
  username: string;
  password: string;
}

export const UserManagementPage: React.FC = () => {
  const { authUser, settings, addToast, openConfirm } = useAppStore();

  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | RolePresetKey>('all');

  // Create / Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserRecord | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [rolePreset, setRolePreset] = useState<RolePresetKey>('viewer');
  const [permissions, setPermissions] = useState<PermissionMatrix>({
    ...ROLE_PRESETS.viewer.permissions,
  });
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<AdminUserRecord | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetForceChange, setResetForceChange] = useState(false);
  const [resetSaving, setResetSaving] = useState(false);

  // One-time Generated Credentials Banner
  const [credentialsBanner, setCredentialsBanner] = useState<GeneratedCredentialsBanner | null>(null);
  const [copiedBanner, setCopiedBanner] = useState(false);
  const [busyTestBtn, setBusyTestBtn] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listAdminUsers();
      setUsers(list);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در دریافت لیست کاربران', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (authUser?.isAdmin) {
      void loadUsers();
    }
  }, [authUser?.isAdmin, loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (roleFilter !== 'all' && u.rolePreset !== roleFilter) return false;
      if (q) {
        const matchName = u.displayName.toLowerCase().includes(q);
        const matchUser = u.username.toLowerCase().includes(q);
        if (!matchName && !matchUser) return false;
      }
      return true;
    });
  }, [users, searchQuery, statusFilter, roleFilter]);

  if (!authUser?.isAdmin) {
    return (
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h1 className="text-base font-extrabold text-slate-900 dark:text-white">
          عدم دسترسی به بخش مدیریت کاربران
        </h1>
        <p className="text-xs text-slate-500">
          این صفحه فقط برای مدیر اصلی سامانه در دسترس است.
        </p>
      </div>
    );
  }

  const openCreateModal = () => {
    setEditingUser(null);
    setDisplayName('');
    setUsername('');
    setPassword('');
    setShowPassword(false);
    setIsActive(true);
    setMustChangePassword(false);
    setRolePreset('viewer');
    setPermissions({ ...ROLE_PRESETS.viewer.permissions });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (u: AdminUserRecord) => {
    setEditingUser(u);
    setDisplayName(u.displayName);
    setUsername(u.username);
    setPassword('');
    setShowPassword(false);
    setIsActive(u.isActive);
    setMustChangePassword(u.mustChangePassword);
    const detected = u.rolePreset === 'admin' ? 'operator' : u.rolePreset;
    setRolePreset(detected);
    setPermissions({ ...u.permissions });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSelectPreset = (preset: Exclude<RolePresetKey, 'custom'>) => {
    setRolePreset(preset);
    setPermissions({ ...ROLE_PRESETS[preset].permissions });
  };

  const handlePermissionChange = (resourceKey: keyof PermissionMatrix, level: AccessLevel) => {
    const next = { ...permissions, [resourceKey]: level };
    setPermissions(next);
    setRolePreset(detectRolePreset(next));
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!displayName.trim()) {
      setFormError('نام نمایشی کاربر الزامی است.');
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username.trim())) {
      setFormError('نام کاربری باید بین ۳ تا ۳۲ کاراکتر انگلیسی، عدد یا . _ - باشد.');
      return;
    }
    if (!editingUser && password.length < 6) {
      setFormError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
      return;
    }

    setFormSaving(true);
    try {
      if (editingUser) {
        const updated = await updateAdminUser(editingUser.id, {
          displayName: displayName.trim(),
          username: username.trim(),
          ...(editingUser.isAdmin
            ? {}
            : {
                isActive,
                rolePreset,
                mustChangePassword,
                permissions,
              }),
        });
        setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        addToast(`اطلاعات کاربر «${updated.displayName}» ذخیره شد.`, 'success');
        setFormOpen(false);
      } else {
        const created = await createAdminUser({
          displayName: displayName.trim(),
          username: username.trim(),
          password,
          isActive,
          rolePreset,
          mustChangePassword,
          permissions,
        });
        setUsers((prev) => [created, ...prev]);
        setCredentialsBanner({
          title: 'حساب کاربری جدید ایجاد شد',
          displayName: created.displayName,
          username: created.username,
          password,
        });
        addToast(`کاربر «${created.displayName}» ساخته شد.`, 'success');
        setFormOpen(false);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطا در ثبت اطلاعات کاربر');
    } finally {
      setFormSaving(false);
    }
  };

  const handleToggleActive = async (u: AdminUserRecord) => {
    if (u.isAdmin) return;
    try {
      const updated = await updateAdminUser(u.id, { isActive: !u.isActive });
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      addToast(
        updated.isActive
          ? `حساب «${updated.displayName}» فعال شد.`
          : `حساب «${updated.displayName}» غیرفعال شد و نشست‌های فعال آن بلافاصله باطل شدند.`,
        updated.isActive ? 'success' : 'warning'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در تغییر وضعیت کاربر', 'error');
    }
  };

  const handleDeleteUser = (u: AdminUserRecord) => {
    if (u.isAdmin) return;
    openConfirm({
      title: `حذف کاربر «${u.displayName}»`,
      message: `آیا مطمئن هستید که می‌خواهید حساب کاربری «${u.username}» را حذف کنید؟ تمامی نشست‌های فعال این کاربر فوراً لغو خواهند شد.`,
      confirmLabel: 'حذف دائمی کاربر',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deleteAdminUser(u.id);
          setUsers((prev) => prev.filter((item) => item.id !== u.id));
          addToast(`کاربر «${u.displayName}» حذف شد.`, 'success');
        } catch (err) {
          addToast(err instanceof Error ? err.message : 'خطا در حذف کاربر', 'error');
        }
      },
    });
  };

  const openResetPasswordModal = (u: AdminUserRecord) => {
    setResetTarget(u);
    setResetPasswordVal('');
    setShowResetPassword(false);
    setResetForceChange(false);
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPasswordVal.length < 6) {
      addToast('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.', 'error');
      return;
    }

    setResetSaving(true);
    try {
      const updated = await resetAdminUserPassword(
        resetTarget.id,
        resetPasswordVal,
        resetForceChange
      );
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setCredentialsBanner({
        title: 'رمز عبور کاربر بازنشانی شد',
        displayName: updated.displayName,
        username: updated.username,
        password: resetPasswordVal,
      });
      addToast(
        `رمز عبور «${updated.displayName}» تغییر یافت و نشست‌های قبلی باطل شدند.`,
        'success'
      );
      setResetTarget(null);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور', 'error');
    } finally {
      setResetSaving(false);
    }
  };

  const handleCreateOrResetTestUser = async () => {
    setBusyTestBtn(true);
    try {
      const res = await createOrResetTestViewerUser();
      setUsers((prev) => {
        const exists = prev.some((item) => item.id === res.user.id);
        return exists
          ? prev.map((item) => (item.id === res.user.id ? res.user : item))
          : [res.user, ...prev];
      });
      setCredentialsBanner({
        title: 'کاربر آزمایشی محدود آماده استفاده است',
        displayName: res.user.displayName,
        username: res.credentials.username,
        password: res.credentials.password,
      });
      addToast('کاربر آزمایشی محدود با رمز جدید آماده شد.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در ساخت کاربر آزمایشی', 'error');
    } finally {
      setBusyTestBtn(false);
    }
  };

  const copyCredentials = async (banner: GeneratedCredentialsBanner) => {
    await navigator.clipboard?.writeText(
      `نام کاربری: ${banner.username}\nرمز عبور: ${banner.password}`
    );
    setCopiedBanner(true);
    addToast('نام کاربری و رمز عبور کپی شد.', 'success');
    setTimeout(() => setCopiedBanner(false), 2500);
  };

  const activeUsersCount = users.filter((u) => u.isActive).length;
  const inactiveUsersCount = users.filter((u) => !u.isActive).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#0B1F4B] text-white flex items-center justify-center shrink-0 shadow-sm">
            <UserCog className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              مدیریت کاربران و سطح دسترسی
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              ایجاد نام کاربری و رمز عبور برای همکاران و تعیین دقیق دسترسی هر بخش (کنترل کامل سمت سرور).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busyTestBtn}
            onClick={handleCreateOrResetTestUser}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-2 text-xs font-bold whitespace-nowrap disabled:opacity-60"
          >
            <FlaskConical className="w-4 h-4 text-[var(--rcg-accent)]" />
            <span>{busyTestBtn ? 'در حال ساخت...' : 'ساخت / بازنشانی کاربر آزمایشی'}</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-4 py-2 text-xs font-bold shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن کاربر جدید</span>
          </button>
        </div>
      </div>

      {/* Generated Credentials Banner */}
      <AnimatePresence>
        {credentialsBanner && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 p-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B1F4B] dark:text-blue-200">
                <Shield className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
                <span>
                  {credentialsBanner.title} — {credentialsBanner.displayName}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                <span>
                  نام کاربری:{' '}
                  <strong dir="ltr" className="font-mono-num select-all text-slate-900 dark:text-white">
                    {credentialsBanner.username}
                  </strong>
                </span>
                <span>
                  رمز عبور:{' '}
                  <strong dir="ltr" className="font-mono-num select-all text-[var(--rcg-accent)]">
                    {credentialsBanner.password}
                  </strong>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                این رمز عبور به‌صورت هش‌شده ذخیره می‌شود و پس از بستن این پیام دوباره قابل مشاهده نیست.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void copyCredentials(credentialsBanner)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-700 px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-100/50 whitespace-nowrap"
              >
                {copiedBanner ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedBanner ? 'کپی شد' : 'کپی مشخصات ورود'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCredentialsBanner(null)}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-800"
                aria-label="بستن"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">کل حساب‌های کاربری</div>
            <div className="text-2xl font-extrabold font-mono-num mt-1 text-slate-900 dark:text-white">
              {toPersianDigits(users.length)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
            <UserCog className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">حساب‌های فعال</div>
            <div className="text-2xl font-extrabold font-mono-num mt-1 text-emerald-600 dark:text-emerald-400">
              {toPersianDigits(activeUsersCount)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">حساب‌های غیرفعال</div>
            <div className="text-2xl font-extrabold font-mono-num mt-1 text-rose-600 dark:text-rose-400">
              {toPersianDigits(inactiveUsersCount)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <UserX className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجوی نام نمایشی یا نام کاربری..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
            {(
              [
                { key: 'all', label: 'همه' },
                { key: 'active', label: 'فعال' },
                { key: 'inactive', label: 'غیرفعال' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  statusFilter === opt.key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | 'admin' | RolePresetKey)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
          >
            <option value="all">همه نقش‌ها</option>
            <option value="admin">{ROLE_PRESET_LABELS.admin}</option>
            <option value="viewer">{ROLE_PRESET_LABELS.viewer}</option>
            <option value="sales">{ROLE_PRESET_LABELS.sales}</option>
            <option value="technician">{ROLE_PRESET_LABELS.technician}</option>
            <option value="operator">{ROLE_PRESET_LABELS.operator}</option>
            <option value="custom">{ROLE_PRESET_LABELS.custom}</option>
          </select>

          <button
            type="button"
            onClick={() => void loadUsers()}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            title="بروزرسانی لیست"
            aria-label="بروزرسانی لیست"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Users Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading && users.length === 0 ? (
          <div className="p-8 space-y-3">
            <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            <div className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            <div className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            کاربری با فیلتر انتخاب‌شده یافت نشد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <th className="py-3.5 px-4 whitespace-nowrap">نام نمایشی</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">نام کاربری</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">وضعیت</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">سطح دسترسی</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">آخرین ورود</th>
                  <th className="py-3.5 px-4 whitespace-nowrap text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredUsers.map((u) => {
                  const presetTitle = u.isAdmin
                    ? ROLE_PRESET_LABELS.admin
                    : ROLE_PRESET_LABELS[u.rolePreset] || ROLE_PRESET_LABELS.custom;
                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                              u.isAdmin
                                ? 'bg-[#0B1F4B] text-white'
                                : u.isActive
                                ? 'bg-blue-50 dark:bg-blue-950/50 text-[var(--rcg-accent)]'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                            }`}
                          >
                            {u.displayName.slice(0, 1)}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span className="truncate">{u.displayName}</span>
                              {u.isAdmin && (
                                <span className="text-[10px] font-extrabold text-[#0B1F4B] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md px-1.5 py-0.5">
                                  مدیر اصلی
                                </span>
                              )}
                            </div>
                            {u.mustChangePassword && (
                              <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                                نیازمند تغییر رمز در ورود بعدی
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          dir="ltr"
                          className="inline-block font-mono-num font-semibold text-slate-700 dark:text-slate-200"
                        >
                          {u.username}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        {u.isAdmin ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            <span>فعال</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(u)}
                            role="switch"
                            aria-checked={u.isActive}
                            className="inline-flex items-center gap-2 group focus:outline-none"
                            title={u.isActive ? 'کلیک برای غیرفعال کردن' : 'کلیک برای فعال کردن'}
                          >
                            <span
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                u.isActive ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                  u.isActive ? '-translate-x-4.5' : '-translate-x-1'
                                }`}
                              />
                            </span>
                            <span
                              className={`font-semibold ${
                                u.isActive
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {u.isActive ? 'فعال' : 'غیرفعال'}
                            </span>
                          </button>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {presetTitle}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {summarizePermissions(u)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap font-mono-num text-slate-600 dark:text-slate-300">
                        {u.lastLoginAt ? formatDate(u.lastLoginAt, settings.calendar, true) : 'هنوز وارد نشده'}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold whitespace-nowrap"
                            title="ویرایش کاربر و سطح دسترسی"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span className="hidden xl:inline">ویرایش</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openResetPasswordModal(u)}
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold whitespace-nowrap"
                            title="تغییر رمز عبور"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
                            <span className="hidden xl:inline">رمز</span>
                          </button>

                          {!u.isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="min-h-[34px] inline-flex items-center justify-center p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              title="حذف کاربر"
                              aria-label="حذف کاربر"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit User Modal */}
      <AnimatePresence>
        {formOpen && (
          <div
            className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-xs overflow-y-auto"
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-2xl my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            >
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[var(--rcg-accent)] flex items-center justify-center">
                    <UserCog className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {editingUser ? `ویرایش کاربر: ${editingUser.displayName}` : 'ایجاد کاربر جدید'}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      مشخصات ورود و سطح دسترسی بخش‌های مختلف سامانه را تعیین کنید.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="بستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleFormSubmit} className="p-5 space-y-5 overflow-y-auto">
                {formError && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      نام نمایشی
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                      placeholder="مثلاً: علی رضایی (فروش)"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      نام کاربری (یکتا، حروف انگلیسی و عدد)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      placeholder="e.g. ali_sales"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                    />
                  </div>
                </div>

                {!editingUser && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        رمز عبور اولیه (حداقل ۶ کاراکتر)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setPassword(generateClientRandomPassword(10));
                          setShowPassword(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--rcg-accent)] hover:underline"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>تولید رمز تصادفی</span>
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        dir="ltr"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        minLength={6}
                        required
                        autoComplete="new-password"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-10 py-2.5 text-xs text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {(!editingUser || !editingUser.isAdmin) && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                      <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                        <input
                          type="checkbox"
                          checked={isActive}
                          onChange={(e) => setIsActive(e.target.checked)}
                          className="rounded border-slate-300 text-[var(--rcg-accent)] focus:ring-[var(--rcg-accent)]"
                        />
                        <span>حساب کاربری فعال باشد (امکان ورود به سامانه)</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                        <input
                          type="checkbox"
                          checked={mustChangePassword}
                          onChange={(e) => setMustChangePassword(e.target.checked)}
                          className="rounded border-slate-300 text-[var(--rcg-accent)] focus:ring-[var(--rcg-accent)]"
                        />
                        <span>اجبار به تغییر رمز در ورود بعدی</span>
                      </label>
                    </div>

                    {editingUser && !isActive && (
                      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        با غیرفعال کردن حساب، تمام نشست‌های فعال فعلی این کاربر بلافاصله لغو می‌شوند.
                      </div>
                    )}

                    {/* Role Presets */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                          الگوی آماده سطح دسترسی
                        </span>
                        <span className="text-[11px] text-slate-500">
                          بخش «پنل مدیریت» و «مدیریت کاربران» مختص مدیر سیستم است
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(
                          ['viewer', 'sales', 'technician', 'operator'] as Array<
                            Exclude<RolePresetKey, 'custom'>
                          >
                        ).map((key) => {
                          const active = rolePreset === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => handleSelectPreset(key)}
                              className={`rounded-xl border px-3 py-2 text-right transition-colors ${
                                active
                                  ? 'border-[var(--rcg-accent)] bg-blue-50 dark:bg-blue-950/40 text-[var(--rcg-accent)]'
                                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="text-xs font-bold">{ROLE_PRESETS[key].label}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Permission Matrix */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                      <div className="bg-slate-50 dark:bg-slate-950 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                        <span>ماتریس دسترسی بخش‌های سامانه</span>
                        <span className="text-[11px] text-[var(--rcg-accent)]">
                          {ROLE_PRESET_LABELS[rolePreset]}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {PERMISSION_RESOURCES.map((res) => {
                          const level = permissions[res.key];
                          return (
                            <div
                              key={res.key}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-white">
                                  {res.label}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {res.description}
                                </div>
                              </div>

                              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 shrink-0 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handlePermissionChange(res.key, 'none')}
                                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                                    level === 'none'
                                      ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                                      : 'text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  بدون دسترسی
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePermissionChange(res.key, 'view')}
                                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                                    level === 'view'
                                      ? 'bg-white dark:bg-slate-900 text-[var(--rcg-accent)] shadow-xs'
                                      : 'text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  فقط مشاهده
                                </button>
                                {res.allowEdit && (
                                  <button
                                    type="button"
                                    onClick={() => handlePermissionChange(res.key, 'edit')}
                                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                                      level === 'edit'
                                        ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400'
                                    }`}
                                  >
                                    مشاهده و ویرایش
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={formSaving}
                    className="px-5 py-2.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold shadow-sm disabled:opacity-60"
                  >
                    {formSaving
                      ? 'در حال ذخیره...'
                      : editingUser
                      ? 'ذخیره تغییرات کاربر'
                      : 'ایجاد حساب کاربری'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reset Password Modal */}
      <AnimatePresence>
        {resetTarget && (
          <div
            className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[var(--rcg-accent)] flex items-center justify-center">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      تغییر رمز عبور کاربر
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {resetTarget.displayName} ({resetTarget.username})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="بستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleResetPasswordSubmit} className="p-5 space-y-4">
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 p-3 text-xs text-amber-800 dark:text-amber-300">
                  پس از تغییر رمز عبور، تمام نشست‌های فعال این کاربر بلافاصله منقضی خواهند شد.
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      رمز عبور جدید (حداقل ۶ کاراکتر)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetPasswordVal(generateClientRandomPassword(10));
                        setShowResetPassword(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--rcg-accent)] hover:underline"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>تولید رمز تصادفی</span>
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      dir="ltr"
                      value={resetPasswordVal}
                      onChange={(e) => setResetPasswordVal(e.target.value)}
                      minLength={6}
                      required
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-10 py-2.5 text-xs text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((v) => !v)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      aria-label={showResetPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                    >
                      {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetForceChange}
                    onChange={(e) => setResetForceChange(e.target.checked)}
                    className="rounded border-slate-300 text-[var(--rcg-accent)] focus:ring-[var(--rcg-accent)]"
                  />
                  <span>کاربر ملزم به تغییر رمز در اولین ورود شود</span>
                </label>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={resetSaving}
                    className="px-5 py-2.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold shadow-sm disabled:opacity-60"
                  >
                    {resetSaving ? 'در حال ثبت...' : 'تغییر رمز عبور'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
